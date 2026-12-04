import { randomBytes, randomUUID, createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { redemptionRequestInput, type MerchantRedemption, type MerchantBenefit } from "../../shared/merchant-rewards";
import type { RewardRepository, RewardStore, Row } from "./service-repository";
import { merchantAccess, requireUser, checkBranchScope, validBranch, type MerchantActor } from "./access";
import { appendLoyalty, lockLoyaltyUser, loyaltyBalances, payloadHash } from "./ledger";
export const CUSTOMER_CODE_TTL = 5 * 60 * 1000;
const cashRoles = ["OWNER", "MANAGER", "CASHIER"] as const;
const allRoles = ["OWNER", "MANAGER", "CASHIER", "INTEGRATOR"] as const;
type RedemptionRow = Row<"merchantRedemptions">;
export function redemptionDto(r: RedemptionRow): MerchantRedemption {
  return { id: r.id, merchantId: r.merchantId, merchantName: r.merchantName, branchId: r.branchId, benefitId: r.benefitId, benefitTitle: r.snapshot.title, memberCode: r.memberCode, points: r.snapshot.points, valueCop: r.snapshot.valueCop, purchaseCop: r.purchaseCop, orderReference: r.orderReference, status: r.status, expiresAt: r.expiresAt, createdAt: r.createdAt, appliedAt: r.appliedAt, reason: r.reason };
}
export function benefitDto(b: Row<"merchantBenefits">, m: Row<"merchants">): MerchantBenefit { return { ...b, merchantName: m.name, fundingApproved: b.funding === "MERCHANT" || m.fundingApproved }; }
function activeMerchant(m: Row<"merchants">) { if (m.status !== "ACTIVE") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "El comercio no está activo" }); }
function fundingCheck(m: Row<"merchants">, funding: "MERCHANT" | "EVGREEN") { if (funding === "EVGREEN" && !m.fundingApproved) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Este beneficio requiere aprobación de financiación EVGreen" }); }
async function audit(repo: RewardRepository, actor: MerchantActor | "expiry", row: RedemptionRow, action: string, reason: string | null, now: number) {
  await repo.insert("merchantRewardAudit", { id: randomUUID(), merchantId: row.merchantId, redemptionId: row.id, action, actor: actor === "expiry" ? "system:expiry" : actor.kind === "user" ? `user:${actor.userId}` : `key:${actor.keyId}`, reason, createdAt: now });
}
async function emit(repo: RewardRepository, r: RedemptionRow, type: "redemption.applied" | "redemption.reversed" | "redemption.cancelled", now: number) {
  await repo.event({ merchantId: r.merchantId, type, redemptionId: r.id, orderReference: r.orderReference, occurredAt: now, payload: { id: r.id, status: r.status, points: r.snapshot.points, valueCop: r.snapshot.valueCop, benefitId: r.benefitId, branchId: r.branchId } });
}
export async function expireRedemption(repo: RewardRepository, r: RedemptionRow, now: number): Promise<RedemptionRow> {
  if ((r.status !== "REQUESTED" && r.status !== "RESERVED") || r.expiresAt > now) return r;
  await repo.delete("merchantPointHolds", { redemptionId: r.id });
  const expired = { ...r, status: "EXPIRED" as const, reason: "Reserva vencida", activeOrderReference: null };
  await repo.update("merchantRedemptions", { id: r.id }, { status: expired.status, reason: expired.reason, activeOrderReference: null });
  await audit(repo, "expiry", expired, "EXPIRED", expired.reason, now);
  await emit(repo, expired, "redemption.cancelled", now);
  return expired;
}
async function card(repo: RewardRepository, userId: number, now: number) {
  const [existing] = await repo.select("merchantMemberCards", { userId });
  if (existing) return existing;
  const value = { userId, memberCode: `EVG-${randomBytes(12).toString("hex").toUpperCase()}`, createdAt: now };
  await repo.insert("merchantMemberCards", value);
  return value;
}
async function loadLocked(repo: RewardRepository, id: string) {
  const [pre] = await repo.select("merchantRedemptions", { id });
  if (!pre) throw new TRPCError({ code: "NOT_FOUND", message: "Canje no encontrado" });
  // Every mutation uses this exact ordering; no merchant -> user lock inversion.
  await lockLoyaltyUser(repo, pre.userId);
  await repo.lock("merchants", pre.merchantId);
  await repo.lock("merchantBenefits", pre.benefitId);
  await repo.lock("merchantRedemptions", id);
  const [row] = await repo.select("merchantRedemptions", { id });
  return row;
}
async function validateAvailability(repo: RewardRepository, r: RedemptionRow, m: Row<"merchants">, now: number, approving: boolean) {
  activeMerchant(m); fundingCheck(m, r.snapshot.funding);
  const [b] = await repo.select("merchantBenefits", { id: r.benefitId, merchantId: r.merchantId });
  if (!b || !b.active || (b.startsAt !== null && b.startsAt > now) || (b.endsAt !== null && b.endsAt <= now)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Beneficio no disponible" });
  await validBranch(repo, r.merchantId, r.branchId);
  if (r.purchaseCop < r.snapshot.minPurchaseCop) throw new TRPCError({ code: "BAD_REQUEST", message: "La compra no alcanza el mínimo del beneficio" });
  const holds = await repo.select("merchantPointHolds", { benefitId: b.id, expiresAt: { op: "gt", value: now } });
  const otherHolds = holds.filter(h => h.redemptionId !== r.id);
  if (b.stock !== null && b.stock <= otherHolds.length) throw new TRPCError({ code: "CONFLICT", message: "No hay existencias disponibles" });
  const others = await repo.select("merchantRedemptions", { benefitId: b.id, userId: r.userId, status: { op: "in", value: ["APPLIED", "RESERVED"] } });
  const used = others.filter(o => o.id !== r.id && (o.status === "APPLIED" || o.expiresAt > now)).length;
  if (used >= Math.min(b.perUserLimit, r.snapshot.perUserLimit)) throw new TRPCError({ code: "CONFLICT", message: "Límite de canjes por usuario alcanzado" });
  const balances = await loyaltyBalances(repo, r.userId, now);
  if (approving && balances.availableBalance < r.snapshot.points) throw new TRPCError({ code: "BAD_REQUEST", message: "Puntos disponibles insuficientes" });
  return { benefit: b, balances };
}
async function replay(repo: RewardRepository, merchantId: number, operation: string, key: string, hash: string) {
  const [entry] = await repo.select("merchantOperationKeys", { merchantId, operation, key });
  if (!entry) return;
  if (entry.payloadHash !== hash) throw new TRPCError({ code: "CONFLICT", message: "La clave de idempotencia ya se usó con otro contenido" });
  return entry.response;
}
async function remember(repo: RewardRepository, row: RedemptionRow, operation: string, key: string, hash: string, now: number) {
  const response = redemptionDto(row);
  await repo.insert("merchantOperationKeys", { id: randomUUID(), merchantId: row.merchantId, operation, key, payloadHash: hash, redemptionId: row.id, response, createdAt: now });
  return response;
}
export function createRedemptionService(store: RewardStore, clock: () => number = Date.now) {
  return {
    async memberCard(actor: MerchantActor) {
      const userId = requireUser(actor);
      return store.transaction(async repo => {
        await lockLoyaltyUser(repo, userId);
        const now = clock(); const c = await card(repo, userId, now);
        const customerCode = randomBytes(10).toString("hex").toUpperCase();
        // Rotation invalidates earlier QR codes; plaintext never persisted.
        await repo.delete("merchantCustomerCodes", { userId });
        await repo.insert("merchantCustomerCodes", { id: randomUUID(), userId, codeHash: createHash("sha256").update(customerCode).digest("hex"), expiresAt: now + CUSTOMER_CODE_TTL });
        return { memberCode: c.memberCode, customerCode, expiresAt: now + CUSTOMER_CODE_TTL, ...await loyaltyBalances(repo, userId, now) };
      });
    },
    async catalog(city?: string) {
      return store.transaction(async repo => {
        const now = clock();
        const merchants = await repo.select("merchants", { status: "ACTIVE" });
        const result: MerchantBenefit[] = [];
        for (const m of merchants) {
          const branches = await repo.select("merchantBranches", { merchantId: m.id, active: true });
          if (city && m.city.toLocaleLowerCase() !== city.toLocaleLowerCase() && !branches.some(b => b.city.toLocaleLowerCase() === city.toLocaleLowerCase())) continue;
          for (const b of await repo.select("merchantBenefits", { merchantId: m.id, active: true })) {
            if ((b.funding === "EVGREEN" && !m.fundingApproved) || (b.startsAt !== null && b.startsAt > now) || (b.endsAt !== null && b.endsAt <= now) || b.stock === 0 || (b.branchId !== null && !branches.some(br => br.id === b.branchId && (!city || br.city.toLocaleLowerCase() === city.toLocaleLowerCase())))) continue;
            result.push(benefitDto(b, m));
          }
        }
        return result;
      });
    },
    async listMerchantBenefits(actor: MerchantActor, merchantId: number) {
      return store.transaction(async repo => {
        const access = await merchantAccess(repo, actor, merchantId, allRoles, "benefits:read");
        const branches = await repo.select("merchantBranches", { merchantId, active: true });
        return (await repo.select("merchantBenefits", { merchantId })).filter(b => access.branchId === null || b.branchId === access.branchId).filter(b => actor.kind !== "service" || (b.active && (b.funding === "MERCHANT" || access.merchant.fundingApproved) && (b.startsAt === null || b.startsAt <= clock()) && (b.endsAt === null || b.endsAt > clock()) && b.stock !== 0 && (b.branchId === null || branches.some(br => br.id === b.branchId)))).map(b => benefitDto(b, access.merchant));
      });
    },
    async myRedemptions(actor: MerchantActor) {
      const userId = requireUser(actor);
      // Per-row ordered locks also used by cron; expired holds never count in availability.
      const ids = await store.transaction(repo => repo.select("merchantRedemptions", { userId }, { orderBy: "createdAt", descending: true, limit: 100 }));
      const result: MerchantRedemption[] = [];
      for (const row of ids) result.push(await store.transaction(async repo => redemptionDto(await expireRedemption(repo, await loadLocked(repo, row.id), clock()))));
      return result;
    },
    async getMerchantRedemption(actor: MerchantActor, merchantId: number, id: string) {
      return store.transaction(async repo => {
        const a = await merchantAccess(repo, actor, merchantId, cashRoles, "redemptions:read");
        const [pre] = await repo.select("merchantRedemptions", { id, merchantId });
        if (!pre) throw new TRPCError({ code: "NOT_FOUND", message: "Canje no encontrado" });
        checkBranchScope(a.branchId, pre.branchId);
        return redemptionDto(await expireRedemption(repo, await loadLocked(repo, id), clock()));
      });
    },
    async requestRedemption(actor: MerchantActor, raw: unknown) {
      const input = redemptionRequestInput.parse(raw);
      const normalized = { ...input, customerCode: input.customerCode.toUpperCase() };
      const hash = payloadHash(normalized);
      return store.transaction(async repo => {
        const access = await merchantAccess(repo, actor, input.merchantId, cashRoles, "redemptions:request");
        checkBranchScope(access.branchId, input.branchId);
        // Serialize idempotency and order references with merchant row; user must be locked first.
        const [old] = await repo.select("merchantOperationKeys", { merchantId: input.merchantId, operation: "request", key: input.idempotencyKey });
        if (old) {
          checkBranchScope(access.branchId, old.response.branchId);
          return (await replay(repo, input.merchantId, "request", input.idempotencyKey, hash))!;
        }
        const [code] = await repo.select("merchantCustomerCodes", { codeHash: createHash("sha256").update(normalized.customerCode).digest("hex") });
        if (!code) throw new TRPCError({ code: "BAD_REQUEST", message: "Código de cliente inválido o vencido" });
        await lockLoyaltyUser(repo, code.userId); await repo.lock("merchants", input.merchantId); await repo.lock("merchantBenefits", input.benefitId);
        const now = clock();
        const again = await replay(repo, input.merchantId, "request", input.idempotencyKey, hash);
        if (again) return again;
        const [validCode] = await repo.select("merchantCustomerCodes", { id: code.id });
        if (!validCode || validCode.expiresAt <= now) throw new TRPCError({ code: "BAD_REQUEST", message: "Código de cliente inválido o vencido" });
        const { merchant } = await merchantAccess(repo, actor, input.merchantId, cashRoles, "redemptions:request");
        checkBranchScope((await merchantAccess(repo, actor, input.merchantId, cashRoles, "redemptions:request")).branchId, input.branchId);
        const [benefit] = await repo.select("merchantBenefits", { id: input.benefitId, merchantId: input.merchantId });
        if (!benefit) throw new TRPCError({ code: "NOT_FOUND", message: "Beneficio no encontrado en este comercio" });
        if (benefit.branchId !== null && benefit.branchId !== input.branchId) throw new TRPCError({ code: "BAD_REQUEST", message: "Beneficio de otra sucursal" });
        const existingOrders = await repo.select("merchantRedemptions", { merchantId: input.merchantId, activeOrderReference: input.orderReference });
        for (const existing of existingOrders) {
          // Only expire an order owned by this user under the common user lock.
          if (existing.userId === code.userId) await expireRedemption(repo, existing, now);
          if (existing.status === "APPLIED" || existing.expiresAt > now || existing.userId !== code.userId) throw new TRPCError({ code: "CONFLICT", message: "Este pedido ya tiene un canje activo" });
        }
        const c = await card(repo, code.userId, now);
        const r: RedemptionRow = { id: randomUUID(), merchantId: merchant.id, merchantName: merchant.name, userId: code.userId, memberCode: c.memberCode, benefitId: benefit.id, branchId: input.branchId, snapshot: { title: benefit.title, points: benefit.points, valueCop: benefit.valueCop, minPurchaseCop: benefit.minPurchaseCop, perUserLimit: benefit.perUserLimit, funding: benefit.funding, type: benefit.type }, purchaseCop: input.purchaseCop, orderReference: input.orderReference, activeOrderReference: input.orderReference, status: "REQUESTED", expiresAt: now + CUSTOMER_CODE_TTL, createdAt: now, appliedAt: null, reason: null, receiptId: null, stockDebited: false };
        await validateAvailability(repo, r, merchant, now, false);
        await repo.insert("merchantRedemptions", r); await audit(repo, actor, r, "REQUESTED", null, now);
        return remember(repo, r, "request", input.idempotencyKey, hash, now);
      });
    },
    async approveRedemption(actor: MerchantActor, input: { id: string }) {
      const userId = requireUser(actor);
      return store.transaction(async repo => {
        const [pre] = await repo.select("merchantRedemptions", { id: input.id, userId });
        if (!pre) throw new TRPCError({ code: "NOT_FOUND", message: "Canje no encontrado" });
        let r = await loadLocked(repo, input.id); const now = clock(); r = await expireRedemption(repo, r, now);
        if (r.status === "RESERVED" || r.status === "EXPIRED") return redemptionDto(r);
        if (r.status !== "REQUESTED") throw new TRPCError({ code: "CONFLICT", message: "Este canje no espera autorización" });
        const [m] = await repo.select("merchants", { id: r.merchantId });
        await validateAvailability(repo, r, m, now, true);
        await repo.insert("merchantPointHolds", { redemptionId: r.id, merchantId: r.merchantId, benefitId: r.benefitId, userId, points: r.snapshot.points, expiresAt: r.expiresAt });
        r = { ...r, status: "RESERVED" };
        await repo.update("merchantRedemptions", { id: r.id }, { status: r.status }); await audit(repo, actor, r, "RESERVED", null, now);
        return redemptionDto(r);
      });
    },
    async confirmRedemption(actor: MerchantActor, input: { merchantId: number; id: string; idempotencyKey: string }) {
      const hash = payloadHash(input);
      return store.transaction(async repo => {
        const initialAccess = await merchantAccess(repo, actor, input.merchantId, cashRoles, "redemptions:confirm");
        const [pre] = await repo.select("merchantRedemptions", { id: input.id, merchantId: input.merchantId });
        if (!pre) throw new TRPCError({ code: "NOT_FOUND", message: "Canje no encontrado" });
        checkBranchScope(initialAccess.branchId, pre.branchId);
        let r = await loadLocked(repo, input.id); const now = clock();
        const access = await merchantAccess(repo, actor, input.merchantId, cashRoles, "redemptions:confirm"); checkBranchScope(access.branchId, r.branchId);
        const previous = await replay(repo, input.merchantId, "confirm", input.idempotencyKey, hash); if (previous) return previous;
        r = await expireRedemption(repo, r, now);
        if (r.status === "EXPIRED") return redemptionDto(r);
        if (r.status === "APPLIED") return remember(repo, r, "confirm", input.idempotencyKey, hash, now);
        if (r.status !== "RESERVED") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "El cliente debe autorizar primero el canje en EVGreen" });
        const { benefit, balances } = await validateAvailability(repo, r, access.merchant, now, false);
        const [hold] = await repo.select("merchantPointHolds", { redemptionId: r.id, userId: r.userId });
        if (!hold || hold.expiresAt <= now || hold.points !== r.snapshot.points || balances.balance < balances.heldPoints) throw new TRPCError({ code: "CONFLICT", message: "La reserva de puntos no está disponible" });
        await appendLoyalty(repo, r.userId, -r.snapshot.points, `Canje comercio ${r.merchantId}; comprobante ${r.id}`, "redemption");
        await repo.delete("merchantPointHolds", { redemptionId: r.id });
        if (benefit.stock !== null) await repo.update("merchantBenefits", { id: benefit.id }, { stock: benefit.stock - 1 });
        r = { ...r, status: "APPLIED", appliedAt: now, receiptId: randomUUID(), stockDebited: benefit.stock !== null };
        await repo.update("merchantRedemptions", { id: r.id }, { status: r.status, appliedAt: now, receiptId: r.receiptId, stockDebited: r.stockDebited });
        await repo.insert("merchantFundingLedger", { id: randomUUID(), merchantId: r.merchantId, redemptionId: r.id, operation: "APPLIED", funding: r.snapshot.funding, valueCop: r.snapshot.valueCop, createdAt: now });
        await audit(repo, actor, r, "APPLIED", null, now); await emit(repo, r, "redemption.applied", now);
        return remember(repo, r, "confirm", input.idempotencyKey, hash, now);
      });
    },
    async cancelRedemption(actor: MerchantActor, input: { merchantId?: number; id: string; reason: string; idempotencyKey?: string }) {
      const hash = payloadHash(input);
      return store.transaction(async repo => {
        const [pre] = await repo.select("merchantRedemptions", { id: input.id });
        if (!pre) throw new TRPCError({ code: "NOT_FOUND", message: "Canje no encontrado" });
        const isCustomer = actor.kind === "user" && actor.userId === pre.userId && input.merchantId === undefined;
        if (!isCustomer) {
          if (input.merchantId !== pre.merchantId) throw new TRPCError({ code: "FORBIDDEN", message: "Canje de otro comercio" });
          const a = await merchantAccess(repo, actor, pre.merchantId, cashRoles, "redemptions:cancel"); checkBranchScope(a.branchId, pre.branchId);
        }
        let r = await loadLocked(repo, input.id); const now = clock();
        if (!isCustomer) { const a = await merchantAccess(repo, actor, pre.merchantId, cashRoles, "redemptions:cancel"); checkBranchScope(a.branchId, r.branchId); }
        if (input.idempotencyKey) { const old = await replay(repo, r.merchantId, "cancel", input.idempotencyKey, hash); if (old) return old; }
        r = await expireRedemption(repo, r, now);
        if (r.status === "CANCELLED" || r.status === "EXPIRED") return input.idempotencyKey ? remember(repo, r, "cancel", input.idempotencyKey, hash, now) : redemptionDto(r);
        if (r.status !== "REQUESTED" && r.status !== "RESERVED") throw new TRPCError({ code: "CONFLICT", message: "Un canje aplicado requiere reversión" });
        await repo.delete("merchantPointHolds", { redemptionId: r.id });
        r = { ...r, status: "CANCELLED", reason: input.reason, activeOrderReference: null };
        await repo.update("merchantRedemptions", { id: r.id }, { status: r.status, reason: r.reason, activeOrderReference: null });
        await audit(repo, actor, r, "CANCELLED", input.reason, now); await emit(repo, r, "redemption.cancelled", now);
        return input.idempotencyKey ? remember(repo, r, "cancel", input.idempotencyKey, hash, now) : redemptionDto(r);
      });
    },
    async reverseRedemption(actor: MerchantActor, input: { merchantId: number; id: string; reason: string; idempotencyKey?: string }) {
      const hash = payloadHash(input);
      return store.transaction(async repo => {
        const a = await merchantAccess(repo, actor, input.merchantId, ["OWNER", "MANAGER"], "redemptions:reverse");
        const [pre] = await repo.select("merchantRedemptions", { id: input.id, merchantId: input.merchantId });
        if (!pre) throw new TRPCError({ code: "NOT_FOUND", message: "Canje no encontrado" }); checkBranchScope(a.branchId, pre.branchId);
        let r = await loadLocked(repo, input.id); const now = clock();
        const access = await merchantAccess(repo, actor, input.merchantId, ["OWNER", "MANAGER"], "redemptions:reverse"); checkBranchScope(access.branchId, r.branchId);
        if (input.idempotencyKey) { const old = await replay(repo, r.merchantId, "reverse", input.idempotencyKey, hash); if (old) return old; }
        if (r.status === "REVERSED") return input.idempotencyKey ? remember(repo, r, "reverse", input.idempotencyKey, hash, now) : redemptionDto(r);
        if (r.status !== "APPLIED") throw new TRPCError({ code: "CONFLICT", message: "Sólo se puede reversar un canje aplicado" });
        await appendLoyalty(repo, r.userId, r.snapshot.points, `Reversión canje ${r.id}: ${input.reason}`, "adjustment");
        const [b] = await repo.select("merchantBenefits", { id: r.benefitId });
        if (r.stockDebited && b.stock !== null) await repo.update("merchantBenefits", { id: b.id }, { stock: b.stock + 1 });
        r = { ...r, status: "REVERSED", reason: input.reason, activeOrderReference: null };
        await repo.update("merchantRedemptions", { id: r.id }, { status: r.status, reason: r.reason, activeOrderReference: null });
        await repo.insert("merchantFundingLedger", { id: randomUUID(), merchantId: r.merchantId, redemptionId: r.id, operation: "REVERSED", funding: r.snapshot.funding, valueCop: -r.snapshot.valueCop, createdAt: now });
        await audit(repo, actor, r, "REVERSED", input.reason, now); await emit(repo, r, "redemption.reversed", now);
        return input.idempotencyKey ? remember(repo, r, "reverse", input.idempotencyKey, hash, now) : redemptionDto(r);
      });
    },
    async processMerchantRewardsExpiry(options: { limit?: number } = {}) {
      const limit = Math.min(500, Math.max(1, options.limit ?? 100)); const now = clock();
      const expired = await store.transaction(repo => repo.select("merchantRedemptions", { status: { op: "in", value: ["REQUESTED", "RESERVED"] }, expiresAt: { op: "lte", value: now } }, { limit, orderBy: "expiresAt" }));
      let processed = 0;
      for (const row of expired) await store.transaction(async repo => { const r = await loadLocked(repo, row.id); const result = await expireRedemption(repo, r, clock()); if (r.status !== result.status) processed++; });
      await store.transaction(repo => repo.delete("merchantCustomerCodes", { expiresAt: { op: "lte", value: now } }));
      return { processed };
    },
  };
}
