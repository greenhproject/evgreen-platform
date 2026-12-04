import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { MemoryIntegrationDB } from "./integration-memory.test-support";
const mocks = vi.hoisted(() => ({ db: null as any, live: vi.fn(), transport: vi.fn() }));
vi.mock("../db", () => ({ getDb: async () => mocks.db }));
vi.mock("../_core/env", () => ({ ENV: { cookieSecret: "isolated-test-secret-32-chars-or-more" } }));
vi.mock("./service", () => ({ listMerchantBenefits: mocks.live, getMerchantRedemption: mocks.live, requestRedemption: mocks.live, confirmRedemption: mocks.live, cancelRedemption: mocks.live, reverseRedemption: mocks.live }));
vi.mock("node:https", () => ({ request: () => { throw new Error("NETWORK_FORBIDDEN_IN_TEST"); } }));
vi.mock("node:dns/promises", () => ({ Resolver: class { resolve4() { throw new Error("DNS_FORBIDDEN_IN_TEST"); } resolve6() { throw new Error("DNS_FORBIDDEN_IN_TEST"); } } }));
import { merchants, merchantMemberships } from "../../drizzle/merchant-rewards-schema";
import { merchantIntegrationKeys as keys, merchantIntegrationSettings as settings, merchantIntegrationSandbox as sandbox, merchantIntegrationOutbox as outbox, merchantIntegrationTests as tests } from "../../drizzle/merchant-integration-schema";
import { assertIntegrationAccess, authenticateMerchantKey, consumeIntegrationRate, createIntegrationKey, getIntegrationSettings, merchantApiScopes, revokeIntegrationKey, saveIntegrationWebhook, integrationReady } from "./integration-service";
import { executeMerchantAPI } from "./integration-runtime";
import { applySandboxOperation, initialSandboxState } from "./integration-sandbox";
import { canonicalJSON, decryptWebhookSecret, encryptWebhookSecret, sha256 } from "./integration-security";
import { enqueueMerchantEvent, processMerchantIntegrationJobs } from "./integration-events";
import { runIntegrationTest } from "./integration-tests";
import { merchantIntegrationRouter } from "./integration-router";
import { merchantAPIError, merchantRewardsApi } from "./api";
import { merchantOpenAPI, merchantPostman, merchantQuickstart } from "./docs";

let db: MemoryIntegrationDB;
const raw = `evgr_TEST_${"A".repeat(43)}`, uuid = "00000000-0000-4000-8000-000000000001";
const request = { benefitId: 1, customerCode: "DEMO", purchaseCop: 10000, orderReference: "ORDER-001" };
const bearer = `Bearer ${raw}`;
function callREST(method: string, path: string, body: unknown = {}, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: any; headers: Record<string, string> }>((resolve, reject) => {
    const responseHeaders: Record<string, string> = {};
    const res: any = { statusCode: 200, setHeader(k: string, v: string) { responseHeaders[k] = v; }, status(n: number) { res.statusCode = n; return res; }, json(result: unknown) { resolve({ status: res.statusCode, body: result, headers: responseHeaders }); return res; }, type() { return res; }, send(result: unknown) { return res.json(result); } };
    const req = { method, url: path, originalUrl: path, headers, body, _body: true, get(name: string) { return headers[name.toLowerCase()]; } };
    (merchantRewardsApi as any).handle(req, res, (error: unknown) => reject(error || new Error("Route not found")));
  });
}
beforeEach(() => {
  db = new MemoryIntegrationDB(); mocks.db = db; mocks.live.mockReset(); mocks.transport.mockReset();
  db.seed(merchants, { id: 1, name: "Tienda DEMO", type: "VIRTUAL", status: "DRAFT", reviewedBy: null });
  db.seed(merchantMemberships, { id: 1, merchantId: 1, userId: 10, role: "OWNER", active: true }, { id: 2, merchantId: 1, userId: 11, role: "MANAGER", active: true }, { id: 3, merchantId: 1, userId: 12, role: "CASHIER", active: true });
  db.seed(keys, { id: uuid, merchantId: 1, name: "TEST", environment: "TEST", prefix: raw.slice(0, 20), keyHash: sha256(raw), scopes: [...merchantApiScopes], active: true, diagnostic: false, expiresAt: Date.now() + 86400000, createdAt: Date.now() });
});

describe("claves y permisos", () => {
  it("rechaza anónimo, cross-tenant y cashier; manager sólo consulta", async () => {
    await expect(assertIntegrationAccess(10, 2)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertIntegrationAccess(12, 1, false)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertIntegrationAccess(11, 1, false)).resolves.toMatchObject({ role: "MANAGER" });
    await expect(assertIntegrationAccess(11, 1)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(authenticateMerchantKey(undefined)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("almacena hash-only, expira y revoca dentro del comercio", async () => {
    const created = await createIntegrationKey(10, { merchantId: 1, name: "Servidor", environment: "TEST" });
    const row = db.rows(keys).find(r => r.id === created.id)!;
    expect(row.keyHash).toBe(sha256(created.key)); expect(JSON.stringify(row)).not.toContain(created.key);
    expect(row.expiresAt - row.createdAt).toBe(30 * 86400000); expect(row.scopes).not.toContain("*");
    await expect(authenticateMerchantKey(`Bearer ${created.key}`)).resolves.toMatchObject({ merchantId: 1 });
    await expect(revokeIntegrationKey(10, 1, "not-owned")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await revokeIntegrationKey(10, 1, created.id);
    await expect(authenticateMerchantKey(`Bearer ${created.key}`)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    db.rows(keys)[0].expiresAt = Date.now() - 1;
    await expect(authenticateMerchantKey(bearer)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("LIVE exige ACTIVE y revisión admin; scope explícito se revalida", async () => {
    await expect(createIntegrationKey(10, { merchantId: 1, name: "LIVE", environment: "LIVE" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    db.rows(merchants)[0].status = "ACTIVE";
    await expect(createIntegrationKey(10, { merchantId: 1, name: "LIVE", environment: "LIVE" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    db.rows(merchants)[0].reviewedBy = 99;
    const created = await createIntegrationKey(10, { merchantId: 1, name: "LIVE", environment: "LIVE" });
    await expect(authenticateMerchantKey(`Bearer ${created.key}`)).resolves.toMatchObject({ environment: "LIVE" });
    db.rows(merchants)[0].status = "SUSPENDED";
    await expect(authenticateMerchantKey(`Bearer ${created.key}`)).rejects.toMatchObject({ code: "FORBIDDEN" });
    db.rows(keys)[0].scopes = ["benefits:read"];
    await expect(authenticateMerchantKey(bearer, "redemptions:confirm")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("contador atómico admite exactamente el límite concurrente", async () => {
    const result = await Promise.allSettled(Array.from({ length: 12 }, () => consumeIntegrationRate("tenant:1", 5, 60000)));
    expect(result.filter(r => r.status === "fulfilled")).toHaveLength(5);
    expect(result.filter(r => r.status === "rejected")).toHaveLength(7);
  });
});

describe("TEST persistido usa despachador REST sin core LIVE", () => {
  it("flujo completo, aprobación previa, cancelación, rollback y snapshots idempotentes", async () => {
    const r = await executeMerchantAPI(bearer, "request", request, undefined, "request-001") as any;
    expect(r.status).toBe("REQUESTED");
    await expect(executeMerchantAPI(bearer, "confirm", {}, r.id, "premature-001")).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await executeMerchantAPI(bearer, "authorize", { id: r.id, customerCode: "DEMO" }, undefined, "approve-001") as any).status).toBe("RESERVED");
    const confirmed = await executeMerchantAPI(bearer, "confirm", {}, r.id, "confirm-001") as any;
    expect(confirmed.status).toBe("APPLIED"); expect(db.rows(sandbox)[0].state.balance).toBe(900);
    expect(await executeMerchantAPI(bearer, "confirm", {}, r.id, "confirm-001")).toEqual(confirmed);
    expect(db.rows(sandbox)[0].state.balance).toBe(900);
    await expect(executeMerchantAPI(bearer, "request", { ...request, purchaseCop: 15000 }, undefined, "request-001")).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(executeMerchantAPI(bearer, "request", request, undefined, "new-key-001")).rejects.toMatchObject({ code: "CONFLICT" });
    const reversed = await executeMerchantAPI(bearer, "reverse", { reason: "Devolución" }, r.id, "reverse-001") as any;
    expect(reversed.status).toBe("REVERSED"); expect(db.rows(sandbox)[0].state).toMatchObject({ balance: 1000, reserved: 0, stock: 10 });
    await expect(executeMerchantAPI(bearer, "reverse", { reason: "Otra devolución" }, r.id, "reverse-002")).rejects.toMatchObject({ code: "CONFLICT" });
    // Retry original confirmation returns immutable APPLIED snapshot, not latest REVERSED DTO.
    expect(await executeMerchantAPI(bearer, "confirm", {}, r.id, "confirm-001")).toEqual(confirmed);
    const fresh = await executeMerchantAPI(bearer, "request", request, undefined, "request-002") as any;
    await executeMerchantAPI(bearer, "authorize", { id: fresh.id, customerCode: "DEMO" }, undefined, "approve-002");
    expect((await executeMerchantAPI(bearer, "cancel", { reason: "Cancelar pedido" }, fresh.id, "cancel-002") as any).status).toBe("CANCELLED");
    expect(db.rows(sandbox)[0].state).toMatchObject({ balance: 1000, reserved: 0, stock: 10 });
    expect(mocks.live).not.toHaveBeenCalled();
  });
  it("TEST rechaza clientes reales, otro tenant, payload extra y confirma sólo después de aprobar", async () => {
    await expect(executeMerchantAPI(bearer, "request", { ...request, customerCode: "REAL-CUSTOMER" }, undefined, "request-001")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(executeMerchantAPI(bearer, "request", { ...request, merchantId: 2 }, undefined, "request-001")).rejects.toBeDefined();
    const r = await executeMerchantAPI(bearer, "request", request, undefined, "request-001") as any;
    const alternate = await createIntegrationKey(10, { merchantId: 1, name: "Otra", environment: "TEST" });
    await expect(executeMerchantAPI(`Bearer ${alternate.key}`, "get", {}, r.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mocks.live).not.toHaveBeenCalled();
  });
  it("expiry libera reserva aun sin cron; límites acotados y saldo no reutilizable", () => {
    const state = initialSandboxState(), now = 1000;
    const r = applySandboxOperation(state, 1, { operation: "request", input: request }, "request-001", now);
    applySandboxOperation(state, 1, { operation: "authorize", input: { id: r.id, customerCode: "DEMO" } }, "approve-001", now);
    expect(state.reserved).toBe(100);
    expect(() => applySandboxOperation(state, 1, { operation: "confirm", input: { id: r.id } }, "confirm-001", now + 300001)).toThrow();
    expect(state).toMatchObject({ balance: 1000, reserved: 0, stock: 10 }); expect(state.redemptions[0].status).toBe("EXPIRED");
    state.balance = 50;
    const r2 = applySandboxOperation(state, 1, { operation: "request", input: { ...request, orderReference: "ORDER-002" } }, "request-002", now + 400000);
    expect(() => applySandboxOperation(state, 1, { operation: "authorize", input: { id: r2.id, customerCode: "DEMO" } }, "approve-002", now + 400000)).toThrow();
  });
});

describe("diagnósticos/evidencia actual y configuración", () => {
  it.each(["AUTH", "REDEEM", "CANCEL", "DUPLICATE"] as const)("%s pasa sólo flujo real mock-DB y elimina credenciales/sandbox temporales", async kind => {
    const result = await runIntegrationTest(10, 1, kind, mocks.transport);
    expect(result).toMatchObject({ kind, success: true });
    expect(db.rows(sandbox)).toHaveLength(0); expect(db.rows(keys)).toHaveLength(1);
    expect(db.rows(tests)).toHaveLength(1); expect(JSON.stringify(db.rows(tests))).not.toContain("evgr_TEST");
    expect(mocks.live).not.toHaveBeenCalled(); expect(mocks.transport).not.toHaveBeenCalled();
  });
  it("guardar no verifica, cifra secreto, secret una sola vez; URL nueva invalida evidencia", async () => {
    const saved = await saveIntegrationWebhook(10, 1, "https://owned.example/webhook");
    expect(saved.secret).toMatch(/^whsec_/); expect(db.rows(settings)[0].webhookSecretEncrypted).not.toContain(saved.secret);
    expect(decryptWebhookSecret(db.rows(settings)[0].webhookSecretEncrypted, 1)).toBe(saved.secret);
    const current = await getIntegrationSettings(1); expect(current).toMatchObject({ webhookConfigured: true, webhookVerified: false, ready: false });
    expect(JSON.stringify(current)).not.toContain(saved.secret);
    mocks.transport.mockResolvedValue(false);
    expect((await runIntegrationTest(10, 1, "WEBHOOK", mocks.transport)).success).toBe(false);
    expect(db.rows(settings)[0].webhookVerifiedAt).toBeNull();
    const saved2 = await saveIntegrationWebhook(10, 1, "https://owned.example/new-webhook");
    expect(saved2.secret).not.toBe(saved.secret); expect((await getIntegrationSettings(1)).tests).toEqual([]);
  });
  it("signed ACK verificado es único modo de pasar WEBHOOK y core readiness usa tx", async () => {
    await saveIntegrationWebhook(10, 1, "https://owned.example/webhook"); mocks.transport.mockResolvedValue(true);
    const result = await runIntegrationTest(10, 1, "WEBHOOK", mocks.transport); expect(result.success).toBe(true);
    const args = mocks.transport.mock.calls[0]; expect(args[0]).toBe("https://owned.example/webhook");
    const body = JSON.parse(args[1]); expect(body.type).toBe("integration.challenge"); expect(body.ackChallenge.length).toBeGreaterThan(20);
    expect((await getIntegrationSettings(1)).webhookVerified).toBe(true);
    const kinds = ["AUTH", "REDEEM", "CANCEL", "DUPLICATE", "WEBHOOK"] as const;
    const evidence = kinds.map(kind => ({ kind, success: true, detail: "ok", testedAt: Date.now(), runId: randomUUID() }));
    expect(integrationReady("VIRTUAL", "https://owned.example", false, true, evidence)).toBe(false);
    expect(integrationReady("VIRTUAL", "https://owned.example", true, true, evidence)).toBe(true);
    expect(integrationReady("PHYSICAL", "", false, true, evidence.filter(t => t.kind !== "WEBHOOK"))).toBe(true);
    expect(integrationReady("VIRTUAL", "https://owned.example", true, false, evidence)).toBe(false);
  });
  it("tRPC responde contrato y manager no crea secretos", async () => {
    const ctx = { user: { id: 11 }, req: {}, res: {} } as any, caller = merchantIntegrationRouter.createCaller(ctx);
    const result = await caller.getSettings({ merchantId: 1 }); expect(result.apiBase).toBe("https://app.evgreen.lat/api/merchant-rewards/v1");
    await expect(caller.createKey({ merchantId: 1, name: "Backend", environment: "TEST" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(merchantIntegrationRouter.createCaller({ ...ctx, user: null }).getSettings({ merchantId: 1 })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("outbox durable", () => {
  async function queue() {
    db.rows(merchants)[0].status = "ACTIVE";
    db.seed(settings, { merchantId: 1, webhookUrl: "https://owned.example/webhook", webhookSecretEncrypted: encryptWebhookSecret("test-secret", 1), webhookVerifiedAt: Date.now() });
    await db.transaction(tx => enqueueMerchantEvent(tx as any, { merchantId: 1, type: "redemption.applied", redemptionId: uuid, orderReference: "opaque-order", occurredAt: Date.now(), payload: { id: uuid, status: "APPLIED", points: 100, valueCop: 5000, benefitId: 1, branchId: null } }));
  }
  it("mismo tx rollback no deja evento; lease evita dos workers y congela body/secret", async () => {
    await queue(); const first = structuredClone(db.rows(outbox)[0]);
    await expect(db.transaction(async tx => { await enqueueMerchantEvent(tx as any, { merchantId: 1, type: "redemption.cancelled", redemptionId: uuid, orderReference: "opaque", occurredAt: Date.now(), payload: { id: uuid, status: "CANCELLED", points: 100, valueCop: 1, benefitId: 1, branchId: null } }); throw new Error("rollback"); })).rejects.toThrow("rollback");
    expect(db.rows(outbox)).toHaveLength(1);
    mocks.transport.mockImplementation(async () => { await Promise.resolve(); return true; });
    const counts = await Promise.all([processMerchantIntegrationJobs({ transport: mocks.transport }), processMerchantIntegrationJobs({ transport: mocks.transport })]);
    expect(counts.reduce((n, c) => n + c.claimed, 0)).toBe(1); expect(mocks.transport).toHaveBeenCalledTimes(1);
    expect(mocks.transport.mock.calls[0][1]).toBe(first.body); expect(db.rows(outbox)[0].status).toBe("DELIVERED");
    expect(first.body).not.toMatch(/customerCode|memberCode|email|userId/);
  });
  it("retry estable, sin ACK genérico éxito, máx10/24h y leases vencidas recuperables", async () => {
    await queue(); const row = db.rows(outbox)[0], now = Date.now();
    row.leaseUntil = now - 1; row.leaseId = "expired-worker"; mocks.transport.mockResolvedValue(false);
    expect(await processMerchantIntegrationJobs({ now, transport: mocks.transport })).toMatchObject({ claimed: 1, retried: 1, delivered: 0 });
    const body = row.body; expect(row.attempts).toBe(1); expect(row.status).toBe("PENDING");
    row.nextAttemptAt = now; row.attempts = 9;
    expect(await processMerchantIntegrationJobs({ now, transport: mocks.transport })).toMatchObject({ dead: 1 });
    expect(row.status).toBe("DEAD"); expect(row.body).toBe(body); expect(row.attempts).toBe(10);
  });
});

describe("documentos/rutas públicas y errores", () => {
  it("REST HTTP completo desde Router.handle sin socket ni parser global", async () => {
    expect((await callREST("GET", "/health")).status).toBe(200);
    expect((await callREST("GET", "/docs/openapi.json")).body.openapi).toBe("3.1.0");
    expect((await callREST("GET", "/docs/postman.json")).body.info.schema).toContain("v2.1.0");
    expect((await callREST("GET", "/docs/quickstart.md")).body).toContain("/api/scheduled/merchant-rewards-jobs");
    expect((await callREST("GET", "/me")).status).toBe(401);
    const headers = { authorization: bearer, "idempotency-key": "http-request-001" };
    const requested = await callREST("POST", "/redemptions", request, headers);
    expect(requested.status).toBe(201); expect(requested.body.status).toBe("REQUESTED");
    const id = requested.body.id;
    expect((await callREST("POST", `/redemptions/${id}/confirm`, {}, { ...headers, "idempotency-key": "http-confirm-001" })).status).toBe(409);
    expect((await callREST("POST", "/sandbox/authorize", { id, customerCode: "DEMO" }, { ...headers, "idempotency-key": "http-approve-001" })).body.status).toBe("RESERVED");
    expect((await callREST("POST", `/redemptions/${id}/confirm`, {}, { ...headers, "idempotency-key": "http-confirm-001" })).body.status).toBe("APPLIED");
    expect((await callREST("GET", `/redemptions/${id}`, {}, headers)).body.status).toBe("APPLIED");
    expect(mocks.live).not.toHaveBeenCalled();
  });
  it("LIVE usa sólo actor service, exige approval y reporta 412 seguro", async () => {
    db.rows(merchants)[0].status = "ACTIVE"; db.rows(merchants)[0].reviewedBy = 99;
    const key = await createIntegrationKey(10, { merchantId: 1, name: "Backend", environment: "LIVE" });
    mocks.live.mockRejectedValueOnce(new TRPCError({ code: "PRECONDITION_FAILED", message: "El cliente debe autorizar el canje" }));
    const result = await callREST("POST", `/redemptions/${uuid}/confirm`, {}, { authorization: `Bearer ${key.key}`, "idempotency-key": "live-confirm-001" });
    expect(result.status).toBe(412); expect(result.body.error.code).toBe("PRECONDITION_FAILED");
    expect(mocks.live.mock.calls[0][0]).toMatchObject({ kind: "service", merchantId: 1, keyId: key.id, environment: "LIVE" });
    expect(mocks.live.mock.calls[0][0]).not.toHaveProperty("userId"); expect(mocks.live.mock.calls[0][0]).not.toHaveProperty("platformRole");
    expect((await callREST("POST", "/sandbox/authorize", { id: uuid, customerCode: "DEMO" }, { authorization: `Bearer ${key.key}`, "idempotency-key": "live-approve-001" })).status).toBe(403);
  });
  it("OpenAPI y Postman describen todos los endpoints con placeholders", () => {
    expect(merchantOpenAPI.openapi).toBe("3.1.0"); expect(Object.keys(merchantOpenAPI.paths)).toHaveLength(12);
    expect(merchantPostman.item).toHaveLength(9); expect(merchantQuickstart).toContain("HTTP 200"); expect(merchantQuickstart).toContain("ack.");
    const routes = merchantRewardsApi.stack.filter((l: any) => l.route).map((l: any) => l.route.path);
    expect(routes).toContain("/docs/openapi.json"); expect(routes).toContain("/docs/quickstart.md");
    expect(merchantAPIError(new Error("SELECT secret FROM prod"))).toEqual({ status: 500, body: { error: { code: "INTERNAL_ERROR", message: expect.not.stringContaining("SELECT") } } });
  });
});
