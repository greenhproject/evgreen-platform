import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { eq, sql } from "drizzle-orm";
import { chargingStations, evses, financialSettlements, orgUsers, overstayLocks, pendingChargeSessions, stationOwnershipChanges, transactions, users, walletTransactions, wallets } from "../../drizzle/schema";
import type { TrpcContext } from "../_core/context";
import { investorFinancialTransactionSql, investorRecordedShareSql, ownerIdForTransactionSql } from "./ownership-attribution";
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("../db", () => ({ getDb: mocks.getDb }));
import { stationOwnershipRouter } from "./ownership-router";

// Requires a deliberate disposable local database; never accepts the managed DSN.
const isolatedUrl = process.env.STATION_OWNERSHIP_ISOLATED_DATABASE_URL;
const suite = isolatedUrl ? describe : describe.skip;
let pool: mysql.Pool;
let database: ReturnType<typeof drizzle>;
const context = { user: { id: 1, role: "admin", isActive: 1 }, req: { headers: {} }, res: {} } as TrpcContext;
const caller = () => stationOwnershipRouter.createCaller(context);
const input = (overrides: Record<string, unknown> = {}) => ({ stationId: 8, expectedOwnerId: 2, newOwnerId: 3, reason: "Cambio de titular", requestId: crypto.randomUUID(), confirmed: true as const, ...overrides });
const station = (id = 8, organizationId: number | null = null) => ({ id, ownerId: 2, organizationId, name: "Estación sintética efímera", address: "Dirección QA", city: "Bogotá", latitude: "4.60000000", longitude: "-74.10000000", ocppIdentity: `QA-${id}`, investorSharePercent: "60.00", evgreenSharePercent: "40.00", hostSharePercent: "10.00" });
const tx = (id = 100, fields: Record<string, unknown> = {}) => ({ id, stationId: 8, evseId: 88, userId: 10, status: "COMPLETED", transactionStatus: "COMPLETED", legacyTransactionStatus: "COMPLETED", startTime: "2026-12-20 12:00:00", endTime: "2026-12-20 13:00:00", totalCost: "18000.00", investorShare: "6600.00", ...fields } as typeof transactions.$inferInsert);
const owner = async () => (await database.select({ ownerId: chargingStations.ownerId }).from(chargingStations).where(eq(chargingStations.id, 8)))[0].ownerId;
const history = () => database.select().from(stationOwnershipChanges);

suite("propiedad: MySQL real aislado", () => {
  beforeAll(async () => {
    const url = new URL(isolatedUrl!);
    if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname !== "/station_ownership_isolated") throw new Error("ISOLATED_DATABASE_REQUIRED");
    pool = mysql.createPool({ uri: isolatedUrl!, connectionLimit: 4, timezone: "Z" });
    database = drizzle(pool);
    mocks.getDb.mockResolvedValue(database);
  });
  afterAll(async () => { await pool?.end(); });
  beforeEach(async () => {
    for (const table of ["station_ownership_changes", "transactions", "evses", "overstay_locks", "pending_charge_sessions", "financial_settlements", "org_users", "wallet_transactions", "wallets", "charging_stations", "users"]) await pool.query(`DELETE FROM \`${table}\``);
    await database.insert(users).values([
      { id: 1, openId: "qa-admin", role: "admin", name: "Administrador QA" },
      { id: 2, openId: "qa-owner-a", role: "investor", name: "Propietario anterior", email: "anterior@example.invalid" },
      { id: 3, openId: "qa-owner-b", role: "investor", name: "Nuevo propietario", email: "nuevo@example.invalid", companyName: "Compañía QA" },
      { id: 4, openId: "qa-disabled", role: "investor", name: "Inactivo", isActive: 0 },
      { id: 5, openId: "qa-user", role: "user", name: "Conductor QA" },
      { id: 6, openId: "qa-tenant", role: "user", name: "Administrador empresa" },
    ]);
    await database.insert(chargingStations).values(station());
    await database.insert(transactions).values(tx());
    await database.insert(wallets).values([{ id: 2, userId: 2, balance: "6600.00" }, { id: 3, userId: 3, balance: "0.00" }]);
    await database.insert(walletTransactions).values({ walletId: 2, userId: 2, type: "EARNING", amount: "6600.00", balanceBefore: "0.00", balanceAfter: "6600.00", referenceId: 100, referenceType: "TRANSACTION" });
  });

  it("guarda propietario e historial atómicos y preserva configuración, transacciones y saldos", async () => {
    const [before] = await database.select().from(chargingStations);
    const beforeTransactions = await database.select().from(transactions);
    const beforeWallets = await database.select().from(wallets);
    const beforeMovements = await database.select().from(walletTransactions);
    const request = input();
    const result = await caller().reassign(request as any);
    expect(result).toMatchObject({ changed: true, ownerId: 3 });
    const [after] = await database.select().from(chargingStations);
    expect({ ...after, ownerId: before.ownerId, updatedAt: before.updatedAt }).toEqual(before);
    expect(await database.select().from(transactions)).toEqual(beforeTransactions);
    expect(await database.select().from(wallets)).toEqual(beforeWallets);
    expect(await database.select().from(walletTransactions)).toEqual(beforeMovements);
    expect(await history()).toMatchObject([{ stationId: 8, previousOwnerId: 2, newOwnerId: 3, changedBy: 1, reason: "Cambio de titular", transactionIdCutoff: 100, requestId: request.requestId }]);
    const detail = await caller().get({ stationId: 8 });
    expect(detail.owner?.name).toBe("Nuevo propietario");
    expect(detail.history[0].effectiveAt).toMatch(/Z$/);
    expect(detail.history[0].previousOwnerName).toBe("Propietario anterior");
  });
  it("un replay idéntico no duplica el cambio y una referencia reutilizada se rechaza", async () => {
    const request = input();
    await caller().reassign(request as any);
    expect(await caller().reassign(request as any)).toMatchObject({ changed: false, ownerId: 3 });
    expect(await history()).toHaveLength(1);
    await expect(caller().reassign({ ...request, reason: "Otro motivo distinto" } as any)).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("rechaza propietario esperado obsoleto sin escrituras parciales", async () => {
    await expect(caller().reassign(input({ expectedOwnerId: 99 }) as any)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await owner()).toBe(2); expect(await history()).toHaveLength(0);
  });
  it("no-op no crea historial ni modifica la estación", async () => {
    expect(await caller().reassign(input({ newOwnerId: 2 }) as any)).toEqual({ changed: false, ownerId: 2, effectiveAt: null });
    expect(await history()).toHaveLength(0);
  });
  it.each([4, 5, 999])("rechaza usuario inactivo/no elegible/inexistente %s", async newOwnerId => {
    await expect(caller().reassign(input({ newOwnerId }) as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await owner()).toBe(2); expect(await history()).toHaveLength(0);
  });
  it("busca sólo propietarios activos por nombre/correo/empresa sin revelar datos bancarios", async () => {
    const found = await caller().searchOwners({ stationId: 8, query: "Compañía" });
    expect(found.map(user => user.id)).toEqual([3]);
    expect(Object.keys(found[0]).sort()).toEqual(["companyName", "email", "id", "name", "role"]);
    expect(await caller().searchOwners({ stationId: 8, query: "Inactivo" })).toEqual([]);
    expect(await caller().searchOwners({ stationId: 8, query: "%' OR 1=1 --" })).toEqual([]);
  });
  it.each(["PENDING", "IN_PROGRESS"])("impide reasignar con carga %s", async status => {
    await database.update(transactions).set({ status: status as any, transactionStatus: status as any, legacyTransactionStatus: status as any, endTime: null }).where(eq(transactions.id, 100));
    expect((await caller().get({ stationId: 8 })).blockReason).toMatch(/carga activa o pendiente/);
    await expect(caller().reassign(input() as any)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await owner()).toBe(2);
  });
  it("respeta evidencia terminal aunque la columna legacy conserve IN_PROGRESS", async () => {
    await database.update(transactions).set({ legacyTransactionStatus: "IN_PROGRESS" }).where(eq(transactions.id, 100));
    expect((await caller().get({ stationId: 8 })).blockReason).toBeNull();
    await caller().reassign(input() as any);
    expect(await owner()).toBe(3);
  });
  it.each(["PREPARING", "CHARGING", "SUSPENDED_EV", "SUSPENDED_EVSE", "FINISHING"])("impide cambio con conector %s", async connectorStatus => {
    await database.insert(evses).values({ id: 88, stationId: 8, evseIdLocal: 1, connectorType: "TYPE_2", chargeType: "AC", powerKw: "7.30", connectorStatus: connectorStatus as any });
    await expect(caller().reassign(input() as any)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await owner()).toBe(2);
  });
  it("inicio pendiente vigente bloquea, pero uno consumido o expirado no", async () => {
    await database.insert(pendingChargeSessions).values({ sessionId: "qa-pending", userId: 5, stationId: 8, connectorId: 1, ocppIdentity: "QA-8", expiresAt: sql`UTC_TIMESTAMP() + INTERVAL 5 MINUTE` });
    await expect(caller().reassign(input() as any)).rejects.toMatchObject({ code: "CONFLICT" });
    await database.update(pendingChargeSessions).set({ consumed: 1 });
    expect((await caller().get({ stationId: 8 })).blockReason).toBeNull();
    await database.update(pendingChargeSessions).set({ consumed: 0, expiresAt: "2020-01-01 00:00:00" });
    expect((await caller().get({ stationId: 8 })).blockReason).toBeNull();
  });
  it("sobreestadía en curso bloquea aun con transacción COMPLETED", async () => {
    await database.insert(evses).values({ id: 88, stationId: 8, evseIdLocal: 1, connectorType: "TYPE_2", chargeType: "AC", powerKw: "7.30", connectorStatus: "AVAILABLE" });
    await database.insert(overstayLocks).values({ evseId: 88, transactionId: 100, instanceId: "qa", lastHeartbeat: sql`UTC_TIMESTAMP()`, lastChargeTime: sql`UTC_TIMESTAMP()`, startedAt: sql`UTC_TIMESTAMP()` });
    await expect(caller().reassign(input() as any)).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("rechaza cruzar empresas y permite admin del mismo tenant sin cambiar membresías", async () => {
    await database.update(chargingStations).set({ organizationId: 42 }).where(eq(chargingStations.id, 8));
    await database.insert(orgUsers).values({ organizationId: 99, userId: 3, role: "admin" });
    await database.insert(orgUsers).values({ organizationId: 42, userId: 6, role: "admin" });
    await expect(caller().reassign(input() as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const beforeMemberships = await database.select().from(orgUsers);
    expect((await caller().searchOwners({ stationId: 8, query: "Administrador" })).some(row => row.id === 6)).toBe(true);
    await caller().reassign(input({ newOwnerId: 6 }) as any);
    expect(await database.select().from(orgUsers)).toEqual(beforeMemberships);
    expect((await caller().get({ stationId: 8 })).organizationId).toBe(42);
  });
  it("revierte estación e historial si la persistencia falla, sin exponer SQL", async () => {
    await pool.query("CREATE TRIGGER qa_reject_owner_history BEFORE INSERT ON station_ownership_changes FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PRIVATE_SQL_SENTINEL'");
    try {
      const error = await caller().reassign(input() as any).then(() => null, failure => failure);
      expect(error.code).toBe("INTERNAL_SERVER_ERROR"); expect(error.message).not.toMatch(/PRIVATE_|SQL|INSERT|params:/);
      expect(await owner()).toBe(2); expect(await history()).toHaveLength(0);
    } finally { await pool.query("DROP TRIGGER qa_reject_owner_history"); }
  });
  it("dos administradores con el mismo propietario esperado no se pisan", async () => {
    const results = await Promise.allSettled([caller().reassign(input() as any), caller().reassign(input() as any)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    expect(await owner()).toBe(3); expect(await history()).toHaveLength(1);
  });
  it("el mismo requestId en paralelo mantiene una única reasignación", async () => {
    const request = input();
    const results = await Promise.all([caller().reassign(request as any), caller().reassign(request as any)]);
    expect(results.filter(result => result.changed)).toHaveLength(1);
    expect(await history()).toHaveLength(1);
  });
  it.each(["DRAFT", "APPROVED"])("bloquea liquidación %s y preserva la fila al cerrarla", async settlementStatus => {
    await database.insert(financialSettlements).values({
      stationId: 8, periodStart: "2026-12-01 00:00:00", periodEnd: "2026-12-20 23:59:59", settlementPeriodType: "MONTHLY",
      grossRevenue: 18000, totalFixedExpenses: 0, netRevenue: 6600, totalEnergyCost: 7000,
      revenueFromEnergy: 18000, revenueFromPenalties: 0, revenueFromReservations: 0, revenueFromAdvertising: 0,
      investorTotalAmount: 6600, platformTotalAmount: 4400, hostTotalAmount: 0, maintenanceFundAmount: 0,
      platformNetAmount: 4400, contingencyReserve: 0, createdBy: 1, settlementStatus: settlementStatus as any,
    });
    await expect(caller().reassign(input() as any)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await owner()).toBe(2);
    await database.update(financialSettlements).set({ settlementStatus: "CLOSED" });
    const before = await database.select().from(financialSettlements);
    await caller().reassign(input() as any);
    expect(await database.select().from(financialSettlements)).toEqual(before);
  });
  it("el historial también se revierte si falla la actualización posterior de la estación", async () => {
    await pool.query("CREATE TRIGGER qa_reject_owner_update BEFORE UPDATE ON charging_stations FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PRIVATE_OWNER_SENTINEL'");
    try {
      await expect(caller().reassign(input() as any)).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
      expect(await owner()).toBe(2); expect(await history()).toHaveLength(0);
    } finally { await pool.query("DROP TRIGGER qa_reject_owner_update"); }
  });
  it("A→B→A conserva los beneficiarios por corte de ID aunque las fechas sean iguales", async () => {
    await caller().reassign(input() as any);
    await database.insert(transactions).values(tx(101));
    await caller().reassign(input({ expectedOwnerId: 3, newOwnerId: 2 }) as any);
    await database.insert(transactions).values(tx(102));
    const events = await history();
    expect(events.map(event => ({ before: event.previousOwnerId, after: event.newOwnerId, cutoff: event.transactionIdCutoff }))).toEqual([{ before: 2, after: 3, cutoff: 100 }, { before: 3, after: 2, cutoff: 101 }]);
    expect(database.select({ id: transactions.id, beneficiary: ownerIdForTransactionSql() }).from(transactions).toSQL().sql).toContain("h.transaction_id_cutoff >= `transactions`.`id`");
    const rows = await database.select({ id: transactions.id, beneficiary: ownerIdForTransactionSql() }).from(transactions).orderBy(transactions.id);
    expect(rows.map(row => ({ id: row.id, beneficiary: Number(row.beneficiary) }))).toEqual([{ id: 100, beneficiary: 2 }, { id: 101, beneficiary: 3 }, { id: 102, beneficiary: 2 }]);
    const oldOwnerRows = await database.select({ id: transactions.id }).from(transactions).where(investorFinancialTransactionSql(2)).orderBy(transactions.id);
    const newOwnerRows = await database.select({ id: transactions.id }).from(transactions).where(investorFinancialTransactionSql(3)).orderBy(transactions.id);
    expect(oldOwnerRows.map(row => row.id)).toEqual([100, 102]);
    expect(newOwnerRows.map(row => row.id)).toEqual([101]);
  });
  it("el nuevo propietario no hereda la participación monetaria histórica ni un cero válido", async () => {
    await caller().reassign(input() as any);
    await database.insert(transactions).values(tx(101, { investorShare: "0.00" }));
    const legacy = sql`${transactions.totalCost} * 0.7`;
    const rows = await database.select({ id: transactions.id, oldShare: investorRecordedShareSql(2, legacy), newShare: investorRecordedShareSql(3, legacy) }).from(transactions).orderBy(transactions.id);
    expect(rows.map(row => ({ id: row.id, oldShare: Number(row.oldShare), newShare: Number(row.newShare) }))).toEqual([{ id: 100, oldShare: 6600, newShare: 0 }, { id: 101, oldShare: 0, newShare: 0 }]);
  });
});
