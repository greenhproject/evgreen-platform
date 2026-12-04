import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import { merchants, merchantMemberships } from "../../drizzle/merchant-rewards-schema";
import { merchantIntegrationKeys as keys, merchantIntegrationSettings as settings, merchantIntegrationRates as rates, merchantIntegrationTests as tests, integrationTestDTO } from "../../drizzle/merchant-integration-schema";
import { integrationTestKinds, type IntegrationTestResult, type MerchantEnvironment, type MerchantRole } from "../../shared/merchant-rewards";
import { canonicalJSON, encryptWebhookSecret, sha256, validateWebhookURL } from "./integration-security";

type IntegrationDatabase = NonNullable<Awaited<ReturnType<typeof getDb>>> | import("./integration-events").MerchantIntegrationTransaction;
export const MERCHANT_CANONICAL_API = "https://app.evgreen.lat/api/merchant-rewards/v1";
export const merchantApiScopes = ["benefits:read", "redemptions:read", "redemptions:request", "redemptions:confirm", "redemptions:cancel", "redemptions:reverse"] as const;
export type IntegrationScope = typeof merchantApiScopes[number];
export type IntegrationPrincipal = { merchantId: number; keyId: string; environment: MerchantEnvironment; scopes: IntegrationScope[] };
export async function integrationDB() {
  const db = await getDb(); if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Servicio de integración no disponible" }); return db;
}
export async function assertIntegrationAccess(userId: number, merchantId: number, manage = true) {
  const db = await integrationDB();
  const [membership] = await db.select().from(merchantMemberships).where(and(eq(merchantMemberships.merchantId, merchantId), eq(merchantMemberships.userId, userId), eq(merchantMemberships.active, true))).limit(1);
  const allowed: MerchantRole[] = manage ? ["OWNER", "INTEGRATOR"] : ["OWNER", "INTEGRATOR", "MANAGER"];
  if (!membership || !allowed.includes(membership.role)) throw new TRPCError({ code: "FORBIDDEN", message: "No tienes permiso de integración para este comercio" });
  return membership;
}
/** Counter update and admission are in the same database transaction. Never a process-local limiter. */
export async function consumeIntegrationRate(id: string, limit: number, windowMs: number, now = Date.now()): Promise<void> {
  const db = await integrationDB(), bucket = `${id}:${Math.floor(now / windowMs)}`;
  await db.transaction(async tx => {
    await tx.insert(rates).values({ id: bucket, count: 0, expiresAt: now + windowMs * 2 }).onDuplicateKeyUpdate({ set: { id: sql`${rates.id}` } });
    const [row] = await tx.select().from(rates).where(eq(rates.id, bucket)).for("update");
    if (row.count >= limit) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Límite temporal alcanzado; espera antes de reintentar" });
    await tx.update(rates).set({ count: row.count + 1 }).where(eq(rates.id, bucket));
  });
}
export async function authenticateMerchantKey(authorization: string | undefined, scope?: IntegrationScope): Promise<IntegrationPrincipal> {
  const match = /^Bearer (evgr_(TEST|LIVE)_[A-Za-z0-9_-]{43})$/.exec(authorization || "");
  if (!match) throw new TRPCError({ code: "UNAUTHORIZED", message: "API_KEY_INVALID" });
  const db = await integrationDB(), now = Date.now();
  const [key] = await db.select().from(keys).where(and(eq(keys.keyHash, sha256(match[1])), eq(keys.active, true), gt(keys.expiresAt, now))).limit(1);
  if (!key || key.environment !== match[2]) throw new TRPCError({ code: "UNAUTHORIZED", message: "API_KEY_INVALID_OR_EXPIRED" });
  const permitted = key.scopes.filter((s): s is IntegrationScope => merchantApiScopes.includes(s as IntegrationScope));
  if (scope && !permitted.includes(scope)) throw new TRPCError({ code: "FORBIDDEN", message: "API_SCOPE_REQUIRED" });
  const [merchant] = await db.select().from(merchants).where(eq(merchants.id, key.merchantId)).limit(1);
  if (!merchant || key.environment === "LIVE" && (merchant.status !== "ACTIVE" || !merchant.reviewedBy)) throw new TRPCError({ code: "FORBIDDEN", message: "LIVE_REQUIRES_ADMIN_APPROVAL" });
  await consumeIntegrationRate(`key:${key.id}`, 120, 60000, now);
  await consumeIntegrationRate(`merchant:${key.merchantId}`, 600, 60000, now);
  await db.update(keys).set({ lastUsedAt: now }).where(eq(keys.id, key.id));
  return { merchantId: key.merchantId, keyId: key.id, environment: key.environment, scopes: permitted };
}
export async function createIntegrationKey(userId: number, input: { merchantId: number; name: string; environment: MerchantEnvironment }) {
  await assertIntegrationAccess(userId, input.merchantId);
  await consumeIntegrationRate(`create:${input.merchantId}`, 10, 3600000);
  const db = await integrationDB(), now = Date.now();
  return db.transaction(async tx => {
    const [merchant] = await tx.select().from(merchants).where(eq(merchants.id, input.merchantId)).for("update");
    if (!merchant || input.environment === "LIVE" && (merchant.status !== "ACTIVE" || !merchant.reviewedBy)) throw new TRPCError({ code: "FORBIDDEN", message: "LIVE sólo disponible después de aprobación administrativa" });
    const active = await tx.select({ id: keys.id }).from(keys).where(and(eq(keys.merchantId, input.merchantId), eq(keys.active, true), eq(keys.diagnostic, false), gt(keys.expiresAt, now)));
    if (active.length >= 10) throw new TRPCError({ code: "BAD_REQUEST", message: "Máximo 10 claves vigentes por comercio; revoca una anterior" });
    const key = `evgr_${input.environment}_${randomBytes(32).toString("base64url")}`, id = randomUUID(), prefix = key.slice(0, 20);
    await tx.insert(keys).values({ id, merchantId: input.merchantId, name: input.name, environment: input.environment, prefix, keyHash: sha256(key), scopes: [...merchantApiScopes], active: true, expiresAt: now + (input.environment === "TEST" ? 30 : 90) * 86400000, createdAt: now });
    return { id, key, prefix }; // only creation response contains plaintext
  });
}
export async function revokeIntegrationKey(userId: number, merchantId: number, keyId: string) {
  await assertIntegrationAccess(userId, merchantId); const db = await integrationDB();
  const [key] = await db.select().from(keys).where(and(eq(keys.id, keyId), eq(keys.merchantId, merchantId), eq(keys.diagnostic, false))).limit(1);
  if (!key) throw new TRPCError({ code: "NOT_FOUND", message: "Clave no encontrada" });
  await db.update(keys).set({ active: false }).where(and(eq(keys.id, keyId), eq(keys.merchantId, merchantId)));
  return { success: true };
}
export async function saveIntegrationWebhook(userId: number, merchantId: number, url: string) {
  await assertIntegrationAccess(userId, merchantId);
  if (url) {
    try { validateWebhookURL(url); }
    catch { throw new TRPCError({ code: "BAD_REQUEST", message: "Webhook debe ser HTTPS público en puerto 443, sin credenciales ni fragmento" }); }
  } // URL validation only: remote ownership is verified by runTest WEBHOOK.
  await consumeIntegrationRate(`webhook-save:${merchantId}`, 5, 3600000);
  const db = await integrationDB(), now = Date.now();
  return db.transaction(async tx => {
    await tx.select({ id: merchants.id }).from(merchants).where(eq(merchants.id, merchantId)).for("update");
    const secret = url ? `whsec_${randomBytes(32).toString("base64url")}` : undefined;
    const values = { merchantId, webhookUrl: url, webhookSecretEncrypted: secret ? encryptWebhookSecret(secret, merchantId) : null, webhookVersion: randomUUID(), webhookVerifiedAt: null, lastWebhookTestAt: null, updatedAt: now };
    await tx.insert(settings).values(values).onDuplicateKeyUpdate({ set: values });
    return { success: true, ...(secret ? { secret } : {}) }; // Saving rotates; never read a plaintext secret back.
  });
}
export async function readIntegrationConfiguration(merchantId: number, database?: IntegrationDatabase) {
  const db = database || await integrationDB(), now = Date.now();
  const [merchant] = await db.select().from(merchants).where(eq(merchants.id, merchantId)).limit(1);
  if (!merchant) throw new TRPCError({ code: "NOT_FOUND", message: "Comercio no encontrado" });
  const [config] = await db.select().from(settings).where(eq(settings.merchantId, merchantId)).limit(1);
  const merchantKeys = await db.select().from(keys).where(and(eq(keys.merchantId, merchantId), eq(keys.diagnostic, false)));
  const usable = merchantKeys.filter(k => k.active && k.expiresAt > now);
  // LIVE provisioning after activation doesn't invalidate TEST evidence; TEST key revocation/creation does.
  const configVersion = sha256(canonicalJSON({ webhook: config?.webhookVersion || "none", url: config?.webhookUrl || "", testKeys: usable.filter(k => k.environment === "TEST").map(k => ({ id: k.id, scopes: k.scopes, expiresAt: k.expiresAt })).sort((a, b) => a.id.localeCompare(b.id)) }));
  return { merchant, config, merchantKeys, usable, configVersion };
}
export function integrationReady(type: "PHYSICAL" | "VIRTUAL" | "BOTH", webhookURL: string, verified: boolean, usableTestKey: boolean, currentTests: IntegrationTestResult[], now = Date.now()): boolean {
  const required = type === "PHYSICAL" && !webhookURL ? integrationTestKinds.filter(k => k !== "WEBHOOK") : [...integrationTestKinds];
  return usableTestKey && (type === "PHYSICAL" && !webhookURL || Boolean(webhookURL) && verified) && required.every(kind => currentTests.some(t => t.kind === kind && t.success && t.testedAt > now - 7 * 86400000));
}
export async function getIntegrationSettings(merchantId: number, database?: IntegrationDatabase) {
  const db = database || await integrationDB(), { merchant, config, merchantKeys, usable, configVersion } = await readIntegrationConfiguration(merchantId, db);
  const rows = await db.select().from(tests).where(and(eq(tests.merchantId, merchantId), eq(tests.configVersion, configVersion))).orderBy(desc(tests.testedAt)).limit(100);
  const latest = integrationTestKinds.flatMap(kind => { const row = rows.find(r => r.kind === kind); return row ? [integrationTestDTO(row)] : []; });
  return {
    keys: merchantKeys.map(k => ({ id: k.id, name: k.name, environment: k.environment, prefix: k.prefix, active: k.active && k.expiresAt > Date.now(), lastUsedAt: k.lastUsedAt, expiresAt: k.expiresAt })),
    webhookUrl: config?.webhookUrl || "", webhookConfigured: Boolean(config?.webhookSecretEncrypted), webhookVerified: Boolean(config?.webhookVerifiedAt),
    tests: latest, ready: integrationReady(merchant.type, config?.webhookUrl || "", Boolean(config?.webhookVerifiedAt), usable.some(k => k.environment === "TEST"), latest), apiBase: MERCHANT_CANONICAL_API,
  };
}
export async function getMerchantIntegrationReadiness(merchantId: number): Promise<boolean>;
export async function getMerchantIntegrationReadiness(tx: IntegrationDatabase, merchantId: number): Promise<boolean>;
export async function getMerchantIntegrationReadiness(first: number | IntegrationDatabase, second?: number): Promise<boolean> {
  return (await getIntegrationSettings(typeof first === "number" ? first : second!, typeof first === "number" ? undefined : first)).ready;
}

/** Exact elapsed cooldown (not a fixed-window approximation); lock guards concurrent buttons. */
export async function consumeIntegrationCooldown(id: string, durationMs: number, now = Date.now()): Promise<void> {
  const db = await integrationDB(), rateId = `cooldown:${id}`;
  await db.transaction(async tx => {
    await tx.insert(rates).values({ id: rateId, count: 0, expiresAt: 0 }).onDuplicateKeyUpdate({ set: { id: sql`${rates.id}` } });
    const [row] = await tx.select().from(rates).where(eq(rates.id, rateId)).for("update");
    if (row.expiresAt > now) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Espera antes de ejecutar otra prueba" });
    await tx.update(rates).set({ count: 1, expiresAt: now + durationMs }).where(eq(rates.id, rateId));
  });
}
