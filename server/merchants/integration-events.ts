import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, isNull, lt, lte, or, sql } from "drizzle-orm";
import { getDb } from "../db";
import { merchants } from "../../drizzle/merchant-rewards-schema";
import { merchantIntegrationOutbox as outbox, merchantIntegrationSettings as settings, merchantIntegrationSandbox as sandbox, merchantIntegrationRates as rates, merchantIntegrationKeys as keys, merchantIntegrationTests as tests } from "../../drizzle/merchant-integration-schema";
import { canonicalJSON, decryptWebhookSecret, sendSignedWebhook, type WebhookTransport } from "./integration-security";

type DB = NonNullable<Awaited<ReturnType<typeof getDb>>>;
export type MerchantIntegrationTransaction = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type MerchantIntegrationEvent = {
  merchantId: number; type: "redemption.applied" | "redemption.reversed" | "redemption.cancelled";
  redemptionId: string; orderReference: string; occurredAt: number;
  payload: { id: string; status: string; points: number; valueCop: number; benefitId: number; branchId: number | null };
};
/** Only called with the core business transaction. No network or separate commit here. */
export async function enqueueMerchantEvent(tx: MerchantIntegrationTransaction, event: MerchantIntegrationEvent): Promise<void> {
  const [config] = await tx.select().from(settings).where(eq(settings.merchantId, event.merchantId)).limit(1);
  if (!config?.webhookUrl || !config.webhookSecretEncrypted || !config.webhookVerifiedAt) return;
  const id = randomUUID(), now = Date.now();
  // Exact whitelist projection: even an accidental caller extra property cannot leak PII.
  const body = canonicalJSON({ id, type: event.type, merchantId: event.merchantId, redemptionId: event.redemptionId, orderReference: event.orderReference, occurredAt: event.occurredAt,
    payload: { id: event.payload.id, status: event.payload.status, points: event.payload.points, valueCop: event.payload.valueCop, benefitId: event.payload.benefitId, branchId: event.payload.branchId }, ackChallenge: randomBytes(24).toString("base64url") });
  await tx.insert(outbox).values({ id, merchantId: event.merchantId, type: event.type, body, webhookUrl: config.webhookUrl, secretEncrypted: config.webhookSecretEncrypted, status: "PENDING", attempts: 0, nextAttemptAt: now, createdAt: now, expiresAt: now + 86400000 });
}
export const merchantRetryDelay = (attempt: number) => Math.min(3600000, 30000 * 2 ** Math.max(0, attempt - 1));
export type IntegrationJobCounts = { claimed: number; delivered: number; retried: number; dead: number; cleaned: number };
/** Finite Heartbeat work. SELECT FOR UPDATE + persisted lease admits one worker.
 * At-least-once delivery: consumers deduplicate stable event ID; retries preserve body & signing key.
 */
export async function processMerchantIntegrationJobs(options: { limit?: number; transport?: WebhookTransport; now?: number } = {}): Promise<IntegrationJobCounts> {
  const db = await getDb(), counts: IntegrationJobCounts = { claimed: 0, delivered: 0, retried: 0, dead: 0, cleaned: 0 };
  if (!db) return counts;
  const limit = Math.max(1, Math.min(10, options.limit || 10)), started = options.now ?? Date.now();
  for (let i = 0; i < limit; i++) {
    if (Date.now() - started > 90000 && options.now === undefined) break;
    const now = options.now ?? Date.now(), leaseId = randomUUID();
    const claimed = await db.transaction(async tx => {
      const [row] = await tx.select().from(outbox).where(and(eq(outbox.status, "PENDING"), lte(outbox.nextAttemptAt, now), or(isNull(outbox.leaseUntil), lte(outbox.leaseUntil, now)))).orderBy(outbox.nextAttemptAt).limit(1).for("update");
      if (!row) return null;
      if (row.expiresAt <= now || row.attempts >= 10) {
        await tx.update(outbox).set({ status: "DEAD", leaseId: null, leaseUntil: null, lastError: "DELIVERY_WINDOW_EXHAUSTED" }).where(eq(outbox.id, row.id));
        return { ...row, exhausted: true };
      }
      await tx.update(outbox).set({ leaseId, leaseUntil: now + 30000, attempts: row.attempts + 1 }).where(eq(outbox.id, row.id));
      return { ...row, attempts: row.attempts + 1, exhausted: false };
    });
    if (!claimed) break;
    if (claimed.exhausted) { counts.dead++; continue; }
    counts.claimed++;
    let accepted = false, error = "ACK_NOT_VERIFIED";
    try {
      const [merchant] = await db.select({ status: merchants.status }).from(merchants).where(eq(merchants.id, claimed.merchantId)).limit(1);
      if (merchant?.status !== "ACTIVE") error = "MERCHANT_NOT_ACTIVE";
      else accepted = await (options.transport || sendSignedWebhook)(claimed.webhookUrl, claimed.body, decryptWebhookSecret(claimed.secretEncrypted, claimed.merchantId), Math.floor(now / 1000));
    } catch { error = "WEBHOOK_DELIVERY_FAILED"; } // no URL, body, token or DB error in logs
    const dead = !accepted && (claimed.attempts >= 10 || now + merchantRetryDelay(claimed.attempts) >= claimed.expiresAt);
    await db.update(outbox).set({ status: accepted ? "DELIVERED" : dead ? "DEAD" : "PENDING", deliveredAt: accepted ? now : null, lastError: accepted ? null : error, nextAttemptAt: now + merchantRetryDelay(claimed.attempts), leaseId: null, leaseUntil: null }).where(and(eq(outbox.id, claimed.id), eq(outbox.leaseId, leaseId)));
    if (accepted) counts.delivered++; else if (dead) counts.dead++; else counts.retried++;
  }
  // Retain summary diagnostics (latest config) and delivery audit 30d. Bounded DB deletes only.
  const cleanupNow = options.now ?? Date.now();
  for (const table of [sandbox, rates]) {
    const result = await db.delete(table).where(lte(table.expiresAt, cleanupNow)).limit(200);
    counts.cleaned += Number(result[0].affectedRows || 0);
  }
  const keyCleanup = await db.delete(keys).where(and(eq(keys.diagnostic, true), lt(keys.expiresAt, cleanupNow - 3600000))).limit(200);
  counts.cleaned += Number(keyCleanup[0].affectedRows || 0);
  const outboxCleanup = await db.delete(outbox).where(and(or(eq(outbox.status, "DELIVERED"), eq(outbox.status, "DEAD")), lt(outbox.expiresAt, cleanupNow - 30 * 86400000))).limit(200);
  counts.cleaned += Number(outboxCleanup[0].affectedRows || 0);
  const testCleanup = await db.delete(tests).where(lt(tests.testedAt, cleanupNow - 30 * 86400000)).limit(200);
  counts.cleaned += Number(testCleanup[0].affectedRows || 0);
  return counts;
}
