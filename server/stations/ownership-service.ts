import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import {
  chargingStations, evses, financialSettlements, orgUsers, overstayLocks,
  pendingChargeSessions, stationOwnershipChanges, transactions, users,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { toIsoDateOrEmpty } from "../transactions/date-serialization";

export type OwnershipDatabase = NonNullable<Awaited<ReturnType<typeof getDb>>>;
export type ReassignmentInput = {
  stationId: number;
  expectedOwnerId: number;
  newOwnerId: number;
  reason: string;
  requestId: string;
  confirmed: true;
};

const ownerProjection = {
  id: users.id, name: users.name, email: users.email,
  companyName: users.companyName, role: users.role,
};
const userName = (value: string | null | undefined) => value?.slice(0, 255) || null;

/** Un propietario de tenant debe conservar permiso admin en la MISMA empresa. */
function eligibleOwnerConditions(organizationId: number | null) {
  const tenantAdmin = organizationId == null ? undefined : sql`EXISTS (
    SELECT 1 FROM ${orgUsers} ou
    WHERE ou.organization_id = ${organizationId}
      AND ou.user_id = ${users.id} AND ou.role = 'admin'
  )`;
  const permittedRole = organizationId == null
    ? inArray(users.role, ["investor", "admin"])
    : or(eq(users.role, "admin"), tenantAdmin);
  return and(eq(users.isActive, 1), permittedRole);
}

/** No inicia ni detiene cargas; sólo comprueba evidencia persistida de operación. */
async function operationalBlock(database: OwnershipDatabase, stationId: number): Promise<string | null> {
  const [active] = await database.select({ id: transactions.id }).from(transactions).where(and(
    eq(transactions.stationId, stationId), isNull(transactions.endTime),
    or(
      eq(transactions.status, "IN_PROGRESS"),
      eq(transactions.transactionStatus, "IN_PROGRESS"),
      eq(transactions.legacyTransactionStatus, "IN_PROGRESS"),
      and(eq(transactions.status, "PENDING"), eq(transactions.transactionStatus, "PENDING")),
    ),
  )).limit(1);
  if (active) return "La estación tiene una carga activa o pendiente. Finalízala antes de cambiar el propietario.";

  const [occupied] = await database.select({ id: evses.id }).from(evses).where(and(
    eq(evses.stationId, stationId),
    inArray(evses.connectorStatus, ["PREPARING", "CHARGING", "SUSPENDED_EV", "SUSPENDED_EVSE", "FINISHING"]),
  )).limit(1);
  if (occupied) return "Hay un conector ocupado o pendiente de desconexión. Libéralo antes de cambiar el propietario.";

  const [pending] = await database.select({ id: pendingChargeSessions.id }).from(pendingChargeSessions).where(and(
    eq(pendingChargeSessions.stationId, stationId), eq(pendingChargeSessions.consumed, 0),
    sql`${pendingChargeSessions.expiresAt} > UTC_TIMESTAMP()`,
  )).limit(1);
  if (pending) return "Hay un inicio de carga pendiente. Espera a que termine o expire antes de reasignar.";

  const [overstay] = await database.select({ id: overstayLocks.id }).from(overstayLocks)
    .innerJoin(evses, eq(overstayLocks.evseId, evses.id))
    .where(and(eq(evses.stationId, stationId), sql`${overstayLocks.lastHeartbeat} > UTC_TIMESTAMP() - INTERVAL 3 MINUTE`)).limit(1);
  if (overstay) return "La estación tiene una sobreestadía en curso. Cierra esa ocupación antes de reasignar.";

  const [settlement] = await database.select({ id: financialSettlements.id }).from(financialSettlements).where(and(
    eq(financialSettlements.stationId, stationId), inArray(financialSettlements.settlementStatus, ["DRAFT", "APPROVED"]),
  )).limit(1);
  if (settlement) return "La estación tiene una liquidación en curso. Ciérrala antes de cambiar el propietario.";
  return null;
}

export function createStationOwnershipService(database: OwnershipDatabase) {
  return {
    async get(stationId: number) {
      const [station] = await database.select({
        id: chargingStations.id, ownerId: chargingStations.ownerId, organizationId: chargingStations.organizationId,
      }).from(chargingStations).where(eq(chargingStations.id, stationId)).limit(1);
      if (!station) throw new TRPCError({ code: "NOT_FOUND", message: "Estación no encontrada." });
      const [owner] = await database.select(ownerProjection).from(users).where(eq(users.id, station.ownerId)).limit(1);
      const history = await database.select().from(stationOwnershipChanges)
        .where(eq(stationOwnershipChanges.stationId, stationId)).orderBy(desc(stationOwnershipChanges.id)).limit(50);
      return {
        stationId, ownerId: station.ownerId, organizationId: station.organizationId,
        owner: owner ?? null,
        history: history.map(event => ({ ...event, effectiveAt: toIsoDateOrEmpty(event.effectiveAt) })),
        blockReason: await operationalBlock(database, stationId),
      };
    },

    async searchOwners(stationId: number, query: string) {
      const [station] = await database.select({ ownerId: chargingStations.ownerId, organizationId: chargingStations.organizationId })
        .from(chargingStations).where(eq(chargingStations.id, stationId)).limit(1);
      if (!station) throw new TRPCError({ code: "NOT_FOUND", message: "Estación no encontrada." });
      // Escape LIKE wildcards: search is by literal text, never a broad user dump.
      const term = `%${query.trim().replace(/[\\%_]/g, character => `\\${character}`)}%`;
      return database.select(ownerProjection).from(users).where(and(
        eligibleOwnerConditions(station.organizationId), sql`${users.id} <> ${station.ownerId}`,
        or(like(users.name, term), like(users.email, term), like(users.companyName, term)),
      )).orderBy(users.id).limit(15);
    },

    async reassign(input: ReassignmentInput, actorId: number) {
      return database.transaction(async transaction => {
        // The three production session creators lock the same station row.
        // A new charging transaction is therefore wholly before or after this cut.
        const [station] = await transaction.select().from(chargingStations)
          .where(eq(chargingStations.id, input.stationId)).limit(1).for("update");
        if (!station) throw new TRPCError({ code: "NOT_FOUND", message: "Estación no encontrada." });

        const [previousRequest] = await transaction.select().from(stationOwnershipChanges)
          .where(eq(stationOwnershipChanges.requestId, input.requestId)).limit(1);
        if (previousRequest) {
          if (previousRequest.stationId !== input.stationId || previousRequest.changedBy !== actorId
            || previousRequest.previousOwnerId !== input.expectedOwnerId || previousRequest.newOwnerId !== input.newOwnerId
            || previousRequest.reason !== input.reason.trim()) {
            throw new TRPCError({ code: "CONFLICT", message: "La referencia del cambio ya se usó. Revisa los datos y vuelve a confirmar." });
          }
          return { changed: false, ownerId: station.ownerId, effectiveAt: toIsoDateOrEmpty(previousRequest.effectiveAt) };
        }
        if (station.ownerId !== input.expectedOwnerId) {
          throw new TRPCError({ code: "CONFLICT", message: "El propietario cambió mientras editabas. Actualiza la estación y vuelve a confirmar." });
        }
        if (input.newOwnerId === station.ownerId) return { changed: false, ownerId: station.ownerId, effectiveAt: null };

        const [newOwner] = await transaction.select(ownerProjection).from(users).where(and(
          eq(users.id, input.newOwnerId), eligibleOwnerConditions(station.organizationId),
        )).limit(1).for("update");
        if (!newOwner) throw new TRPCError({ code: "BAD_REQUEST", message: "El nuevo propietario debe ser un usuario activo con acceso de propietario en esta estación o empresa." });
        const blockReason = await operationalBlock(transaction as unknown as OwnershipDatabase, input.stationId);
        if (blockReason) throw new TRPCError({ code: "CONFLICT", message: blockReason });

        const [cut] = await transaction.select({ id: sql<number>`COALESCE(MAX(${transactions.id}), 0)` })
          .from(transactions).where(eq(transactions.stationId, input.stationId));
        const [oldOwner] = await transaction.select({ name: users.name }).from(users).where(eq(users.id, station.ownerId)).limit(1);
        const [actor] = await transaction.select({ name: users.name }).from(users).where(eq(users.id, actorId)).limit(1);
        const effectiveAt = new Date().toISOString();
        await transaction.insert(stationOwnershipChanges).values({
          stationId: station.id, previousOwnerId: station.ownerId, newOwnerId: newOwner.id,
          changedBy: actorId, reason: input.reason.trim(), requestId: input.requestId,
          previousOwnerName: userName(oldOwner?.name), newOwnerName: userName(newOwner.name), changedByName: userName(actor?.name),
          transactionIdCutoff: Number(cut?.id ?? 0), effectiveAt: effectiveAt.replace("T", " ").replace("Z", ""),
        });
        // Deliberately no tenant, host, configuration, transaction or balance updates.
        await transaction.update(chargingStations).set({ ownerId: newOwner.id })
          .where(and(eq(chargingStations.id, station.id), eq(chargingStations.ownerId, input.expectedOwnerId)));
        return { changed: true, ownerId: newOwner.id, effectiveAt };
      });
    },
  };
}

export async function withStationOwnershipService<T>(operation: (service: ReturnType<typeof createStationOwnershipService>) => Promise<T>): Promise<T> {
  try {
    const database = await getDb();
    if (!database) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "No se pudo consultar la propiedad de la estación. Intenta de nuevo." });
    return await operation(createStationOwnershipService(database));
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    // No SQL, params, names, emails or raw error messages are exposed/logged.
    const code = (error as { code?: unknown })?.code;
    console.error("[StationOwnership] Fallo de persistencia", typeof code === "string" && /^[A-Z_]{2,50}$/.test(code) ? code : "UNKNOWN");
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "No se pudo completar la operación de propietario. Los cambios no se confirmaron; intenta de nuevo." });
  }
}
