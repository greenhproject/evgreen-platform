import { describe, it, expect } from "vitest";
import { createMerchantRewardsService } from "./service";
import { createLoyaltyService } from "../loyalty/loyalty-service";
import { StrictMemoryRewardStore } from "./service-memory.test-support";
import { loyaltyBalances, payloadHash } from "./ledger";
import type { MerchantActor } from "./access";
const owner: MerchantActor = { kind: "user", userId: 1, platformRole: "user" };
const customer: MerchantActor = { kind: "user", userId: 2, platformRole: "user" };
const cashier: MerchantActor = { kind: "user", userId: 3, platformRole: "staff" };
const admin: MerchantActor = { kind: "user", userId: 4, platformRole: "admin" };
function fixture({ stock = 3, points = 100, limit = 10, balance = 500, funding = "MERCHANT" as "MERCHANT" | "EVGREEN" } = {}) {
  const store = new StrictMemoryRewardStore(); let now = 1800000000000;
  store.seed("users", ...[1, 2, 3, 4, 5].map(id => ({ id, name: `Private ${id}`, email: `private${id}@example.com`, isActive: 1, role: id === 4 ? "admin" : "user" })));
  store.seed("merchants", { id: 1, name: "Café", type: "PHYSICAL", status: "ACTIVE", taxId: "secret-tax", contactEmail: "business@example.com", phone: "3000000000", city: "Bogotá", address: "Calle 1", website: "", wizardStep: 6, reviewNote: null, fundingApproved: false, createdAt: now, updatedAt: now, reviewedBy: 4 });
  store.seed("merchantMemberships", { id: 1, merchantId: 1, userId: 1, role: "OWNER", branchId: null, active: true, createdAt: now }, { id: 2, merchantId: 1, userId: 3, role: "CASHIER", branchId: 1, active: true, createdAt: now });
  store.seed("merchantBranches", { id: 1, merchantId: 1, name: "Sede", city: "Bogotá", address: "Calle 1", stationId: null, active: true });
  store.seed("merchantBenefits", { id: 1, merchantId: 1, branchId: 1, title: "Café gratis", description: "Uno", type: "PRODUCT", points, valueCop: 10000, minPurchaseCop: 20000, stock, perUserLimit: limit, startsAt: null, endsAt: null, active: true, funding });
  store.seed("loyaltyPoints", { id: 1, userId: 2, points: String(balance), balanceAfter: String(balance), source: "charge_session", transactionId: 8 });
  store.seed("loyaltyConfig", { id: 1, enabled: 1, pointsPerKwh: "1.75", pointValueCop: "75.00", minRedemptionPoints: 100 });
  store.seed("wallets", { id: 1, userId: 2, balance: "1000.00" });
  const service = createMerchantRewardsService(store, () => now), loyalty = createLoyaltyService(store, () => now);
  const request = async (order = "order-one", key = "request-one") => { const card = await service.memberCard(customer); return service.requestRedemption(owner, { merchantId: 1, benefitId: 1, branchId: 1, customerCode: card.customerCode, purchaseCop: 20000, orderReference: order, idempotencyKey: key }); };
  return { store, service, loyalty, request, advance: (ms: number) => { now += ms; }, balances: () => store.transaction(repo => loyaltyBalances(repo, 2, now)) };
}
describe("merchant core isolated transaction engine", () => {
  it("never receives live database credentials", () => { expect(process.env.DATABASE_URL).toBeUndefined(); expect(process.env.TEST_DATABASE_URL).toBeUndefined(); expect(process.env.DOTENV_CONFIG_PATH).toBe("/dev/null"); });
  it("hashes 5min random codes, rotates them and exposes no customer PII", async () => {
    const f = fixture(); const c = await f.service.memberCard(customer);
    expect(c.customerCode.length).toBeGreaterThanOrEqual(12); expect(c.expiresAt).toBe(1800000300000); expect(f.store.rows.merchantCustomerCodes[0].codeHash).not.toBe(c.customerCode);
    const c2 = await f.service.memberCard(customer); expect(c2.memberCode).toBe(c.memberCode); expect(c2.customerCode).not.toBe(c.customerCode);
    await expect(f.service.requestRedemption(owner, { merchantId: 1, benefitId: 1, branchId: 1, customerCode: c.customerCode, purchaseCop: 20000, orderReference: "a", idempotencyKey: "12345678" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("requires authenticated customer approval; confirms and reverses exactly once with atomic outbox", async () => {
    const f = fixture(); const r = await f.request(); expect(r.status).toBe("REQUESTED"); expect(r).not.toHaveProperty("userId"); expect(JSON.stringify(r)).not.toContain("private2");
    await expect(f.service.confirmRedemption(owner, { merchantId: 1, id: r.id, idempotencyKey: "confirm-one" })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(f.service.approveRedemption(owner, { id: r.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await f.service.approveRedemption(customer, { id: r.id }); expect((await f.balances()).availableBalance).toBe(400);
    const inputs = { merchantId: 1, id: r.id, idempotencyKey: "confirm-one" };
    const confirms = await Promise.all([f.service.confirmRedemption(owner, inputs), f.service.confirmRedemption(owner, inputs)]);
    expect(confirms[0]).toEqual(confirms[1]); expect(confirms[0].status).toBe("APPLIED"); expect((await f.balances()).balance).toBe(400); expect(f.store.rows.merchantBenefits[0].stock).toBe(2); expect(f.store.events).toHaveLength(1);
    expect(f.store.rows.merchantFundingLedger).toHaveLength(1); expect(f.store.rows.wallets[0].balance).toBe("1000.00");
    const reverse = { merchantId: 1, id: r.id, reason: "Compra devuelta", idempotencyKey: "reverse-one" };
    await Promise.all([f.service.reverseRedemption(owner, reverse), f.service.reverseRedemption(owner, reverse)]);
    expect((await f.balances()).balance).toBe(500); expect(f.store.rows.merchantBenefits[0].stock).toBe(3); expect(f.store.events).toHaveLength(2); expect(f.store.rows.merchantFundingLedger).toHaveLength(2);
    await expect(f.service.reverseRedemption(owner, { ...reverse, reason: "changed" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.store.lockHistory.some(l => l.join("|").startsWith("users:2|merchants:1|merchantBenefits:1|merchantRedemptions:"))).toBe(true);
  });
  it("freezes request/benefit snapshot and rejects changed idempotent payload or second active order", async () => {
    const f = fixture(); const c = await f.service.memberCard(customer);
    const input = { merchantId: 1, benefitId: 1, branchId: 1, customerCode: c.customerCode, purchaseCop: 20000, orderReference: "order", idempotencyKey: "same-key-one" };
    const [a, b] = await Promise.all([f.service.requestRedemption(owner, input), f.service.requestRedemption(owner, input)]); expect(a).toEqual(b);
    await expect(f.service.requestRedemption(owner, { ...input, purchaseCop: 30000 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.requestRedemption(owner, { ...input, idempotencyKey: "different-key" })).rejects.toMatchObject({ code: "CONFLICT" });
    await f.service.saveBenefit(owner, { ...f.store.rows.merchantBenefits[0], points: 150, title: "Edited", valueCop: 30000 });
    await f.service.approveRedemption(customer, { id: a.id }); const applied = await f.service.confirmRedemption(owner, { merchantId: 1, id: a.id, idempotencyKey: "confirm-key" }); expect(applied.points).toBe(100); expect(applied.valueCop).toBe(10000); expect(applied.benefitTitle).toBe("Café gratis");
    expect(await f.service.requestRedemption(owner, input)).toEqual(a);
  });
  it("prevents concurrent wallet redemption from consuming reserved merchant points", async () => {
    const f = fixture({ balance: 100 }); const r = await f.request();
    const outcomes = await Promise.allSettled([f.service.approveRedemption(customer, { id: r.id }), f.loyalty.redeemWalletPoints({ userId: 2, points: 100, idempotencyKey: "wallet-key" })]);
    expect(outcomes.filter(o => o.status === "fulfilled")).toHaveLength(1); expect(outcomes.filter(o => o.status === "rejected")).toHaveLength(1);
    expect((await f.balances()).availableBalance).toBe(0);
  });
  it("serializes competing stock reservations and respects per-user limits", async () => {
    const f = fixture({ stock: 1 }); const a = await f.request("a", "aaaaaaaa"), b = await f.request("b", "bbbbbbbb");
    const result = await Promise.allSettled([f.service.approveRedemption(customer, { id: a.id }), f.service.approveRedemption(customer, { id: b.id })]); expect(result.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(f.store.rows.merchantPointHolds).toHaveLength(1);
    const g = fixture({ limit: 1 }); const first = await g.request("a", "aaaaaaaa"), second = await g.request("b", "bbbbbbbb"); await g.service.approveRedemption(customer, { id: first.id }); await expect(g.service.approveRedemption(customer, { id: second.id })).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("expires on access/confirmation even when cron is offline and releases holds exactly once", async () => {
    const f = fixture(); const r = await f.request(); await f.service.approveRedemption(customer, { id: r.id }); f.advance(300001);
    expect((await f.balances()).availableBalance).toBe(500);
    expect((await f.service.confirmRedemption(owner, { merchantId: 1, id: r.id, idempotencyKey: "confirm-expired" })).status).toBe("EXPIRED");
    expect(f.store.rows.merchantPointHolds).toHaveLength(0); expect(f.store.events).toHaveLength(1);
    await f.service.processMerchantRewardsExpiry(); await f.service.myRedemptions(customer); expect(f.store.events).toHaveLength(1); expect((await f.balances()).balance).toBe(500);
  });
  it("cancels reserved canjes without charging or stock debit; applied needs reverse", async () => {
    const f = fixture(); const r = await f.request(); await f.service.approveRedemption(customer, { id: r.id });
    const input = { id: r.id, reason: "Cliente cancela", idempotencyKey: "cancel-key" }; const c = await f.service.cancelRedemption(customer, input); expect(c.status).toBe("CANCELLED"); expect(await f.service.cancelRedemption(customer, input)).toEqual(c);
    await expect(f.service.cancelRedemption(customer, { ...input, reason: "Cambio" })).rejects.toMatchObject({ code: "CONFLICT" }); expect((await f.balances()).availableBalance).toBe(500); expect(f.store.rows.merchantBenefits[0].stock).toBe(3);
    const a = await f.request("b", "bbbbbbbb"); await f.service.approveRedemption(customer, { id: a.id }); await f.service.confirmRedemption(owner, { merchantId: 1, id: a.id, idempotencyKey: "confirm-b" }); await expect(f.service.cancelRedemption(owner, { merchantId: 1, id: a.id, reason: "Cancel" })).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("rolls back debit, stock, receipt, funding and hold changes if outbox ledger fails", async () => {
    const f = fixture(); const r = await f.request(); await f.service.approveRedemption(customer, { id: r.id }); f.store.failTable = "merchantFundingLedger";
    await expect(f.service.confirmRedemption(owner, { merchantId: 1, id: r.id, idempotencyKey: "confirm-key" })).rejects.toThrow("Injected"); expect((await f.balances()).balance).toBe(500); expect(f.store.rows.merchantPointHolds).toHaveLength(1); expect(f.store.rows.merchantBenefits[0].stock).toBe(3); expect(f.store.events).toHaveLength(0); expect(f.store.rows.merchantRedemptions[0].status).toBe("RESERVED");
  });
  it("enforces tenant, branch, cashier, owner and API scopes without admin wildcard", async () => {
    const f = fixture(); const r = await f.request(); await expect(f.service.getDashboard(admin, { merchantId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.saveProfile(cashier, { merchantId: 1, name: "Cafe", type: "PHYSICAL", taxId: "123", contactEmail: "a@example.com" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const dashboard = await f.service.getDashboard(cashier, { merchantId: 1 }); expect(dashboard.members).toEqual([]); expect(dashboard.merchant.taxId).toBe("");
    await expect(f.service.reverseRedemption(cashier, { merchantId: 1, id: r.id, reason: "No" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const key: MerchantActor = { kind: "service", merchantId: 1, keyId: "key-uuid-test", environment: "LIVE", scopes: ["redemptions:confirm"] };
    await expect(f.service.approveRedemption(key, { id: r.id })).rejects.toMatchObject({ code: "UNAUTHORIZED" }); await expect(f.service.getMerchantRedemption(key, 1, r.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await f.service.approveRedemption(customer, { id: r.id }); expect((await f.service.confirmRedemption(key, { merchantId: 1, id: r.id, idempotencyKey: "key-confirm" })).status).toBe("APPLIED");
    await expect(f.service.confirmRedemption({ ...key, merchantId: 99 }, { merchantId: 1, id: r.id, idempotencyKey: "key-confirm" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("requires EVGREEN funding approval and does not expose unapproved catalog benefits", async () => {
    const f = fixture({ funding: "EVGREEN" }); expect(await f.service.catalog()).toEqual([]); await expect(f.request()).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await f.service.adminReview(admin, { merchantId: 1, status: "ACTIVE", reviewNote: "Financiación aprobada", fundingApproved: true }); expect(await f.service.catalog()).toHaveLength(1);
    const r = await f.request(); await f.service.approveRedemption(customer, { id: r.id }); await f.service.adminReview(admin, { merchantId: 1, status: "SUSPENDED", reviewNote: "Suspensión", fundingApproved: false }); await expect(f.service.confirmRedemption(owner, { merchantId: 1, id: r.id, idempotencyKey: "confirm-key" })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
  it("preserves global roles during onboarding and protects owner from edits", async () => {
    const f = fixture(); const before = structuredClone(f.store.rows.users); const m = await f.service.createMerchant(cashier, { name: "Nueva tienda", type: "VIRTUAL" }); expect(m.status).toBe("DRAFT"); expect(m.role).toBe("OWNER"); expect(f.store.rows.users).toEqual(before);
    await expect(f.service.updateMember(owner, { merchantId: 1, memberId: 1, role: "CASHIER", branchId: null, active: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const member = await f.service.addMember(owner, { merchantId: 1, email: "private5@example.com", role: "MANAGER", branchId: 1 }); expect(member.active).toBe(true); expect(f.store.rows.users).toEqual(before);
    await expect(f.service.addMember(cashier, { merchantId: 1, email: "private4@example.com", role: "MANAGER", branchId: null })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.requestActivation(cashier, { merchantId: m.id })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
  it("virtual activation requires real integration evidence and explicit admin approval", async () => {
    const f = fixture(); f.store.rows.merchants[0].type = "VIRTUAL"; f.store.rows.merchants[0].status = "DRAFT";
    await expect(f.service.requestActivation(owner, { merchantId: 1 })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" }); f.store.ready = true; await f.service.requestActivation(owner, { merchantId: 1 }); expect(f.store.rows.merchants[0].status).toBe("PENDING");
    await expect(f.service.adminReview(owner, { merchantId: 1, status: "ACTIVE", reviewNote: "yes", fundingApproved: true })).rejects.toMatchObject({ code: "FORBIDDEN" }); await f.service.adminReview(admin, { merchantId: 1, status: "ACTIVE", reviewNote: "yes", fundingApproved: false }); expect(f.store.rows.merchants[0].status).toBe("ACTIVE");
  });
  it("does not invent stock when originally unlimited redemption is reversed", async () => {
    const f = fixture(); f.store.rows.merchantBenefits[0].stock = null; const r = await f.request(); await f.service.approveRedemption(customer, { id: r.id }); await f.service.confirmRedemption(owner, { merchantId: 1, id: r.id, idempotencyKey: "confirm-key" }); f.store.rows.merchantBenefits[0].stock = 10; await f.service.reverseRedemption(owner, { merchantId: 1, id: r.id, reason: "Return" }); expect(f.store.rows.merchantBenefits[0].stock).toBe(10);
  });
  it("payload hashing is independent of field insertion order", () => { expect(payloadHash({ a: 1, b: 2 })).toBe(payloadHash({ b: 2, a: 1 })); });
});
describe("existing loyalty atomic regressions", () => {
  it("preserves award floor/config and serializes duplicate charging awards without rewriting historical rows", async () => {
    const f = fixture(); const old = structuredClone(f.store.rows.loyaltyPoints); const input = { userId: 2, transactionId: 9, kwhDelivered: 3.9 };
    const result = await Promise.all([f.loyalty.awardLoyaltyPoints(input), f.loyalty.awardLoyaltyPoints(input)]); expect(result).toEqual([{ pointsAwarded: 6 }, null]); expect(f.store.rows.loyaltyPoints.slice(0, old.length)).toEqual(old); expect((await f.balances()).balance).toBe(506);
    expect(await f.loyalty.awardLegacyLoyaltyPoints({ userId: 2, transactionId: 10, kwhCharged: 3.9, pointsPerKwh: 1.75 })).toBe(6.83);
  });
  it("wallet redemption is atomic and replayable; native legacy callers remain accepted", async () => {
    const f = fixture(); const input = { userId: 2, points: 100, idempotencyKey: "wallet-key" }; const results = await Promise.all([f.loyalty.redeemWalletPoints(input), f.loyalty.redeemWalletPoints(input)]);
    expect(results[0]).toEqual(results[1]); expect(results[0].pointsRedeemed).toBe(100); expect(f.store.rows.wallets[0].balance).toBe("8500"); expect(f.store.rows.walletTransactions).toHaveLength(1); expect(f.store.rows.walletTransactions[0].balanceBefore).toBe("1000"); expect(f.store.rows.walletTransactions[0].balanceAfter).toBe("8500"); expect(f.store.lockHistory.some(l => l.join("|") === "users:2|wallets:1")).toBe(true);
    await expect(f.loyalty.redeemWalletPoints({ ...input, points: 200 })).rejects.toMatchObject({ code: "CONFLICT" }); expect((await f.loyalty.redeemWalletPoints({ userId: 2, points: 100 })).success).toBe(true);
  });
  it("wallet failures rollback debit, wallet and redemption together", async () => {
    const f = fixture(); f.store.failTable = "walletTransactions"; await expect(f.loyalty.redeemWalletPoints({ userId: 2, points: 100 })).rejects.toThrow("Injected"); expect((await f.balances()).balance).toBe(500); expect(f.store.rows.wallets[0].balance).toBe("1000.00"); expect(f.store.rows.loyaltyRedemptions).toHaveLength(0);
  });
  it("admin adjustment respects holds and accepts normal 2-decimal values", async () => {
    const f = fixture({ balance: 100 }); const r = await f.request(); await f.service.approveRedemption(customer, { id: r.id }); await expect(f.loyalty.adjustPoints({ userId: 2, points: -1, reason: "Ajuste" })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect((await f.loyalty.adjustPoints({ userId: 2, points: 4.07, reason: "Ajuste" })).newBalance).toBe(104.07); await expect(f.loyalty.adjustPoints({ userId: 2, points: 1.001, reason: "Ajuste" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
