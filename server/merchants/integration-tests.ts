import { randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { merchantIntegrationKeys as keys, merchantIntegrationSettings as settings, merchantIntegrationTests as tests } from "../../drizzle/merchant-integration-schema";
import { type IntegrationTestResult } from "../../shared/merchant-rewards";
import { assertIntegrationAccess, authenticateMerchantKey, consumeIntegrationCooldown, consumeIntegrationRate, integrationDB, merchantApiScopes, readIntegrationConfiguration } from "./integration-service";
import { canonicalJSON, decryptWebhookSecret, sendSignedWebhook, sha256, type WebhookTransport } from "./integration-security";
import { executeMerchantAPI } from "./integration-runtime";
import { deleteSandboxForKey, readSandboxEvidence } from "./integration-sandbox";

const testRedemption = z.object({ id: z.string().uuid(), status: z.string(), points: z.number(), environment: z.literal("TEST") });
function evidence(ok: boolean, detail: string): asserts ok { if (!ok) throw new Error(detail); }
async function expectConflict(work: () => Promise<unknown>): Promise<void> {
  try { await work(); } catch (error) { if (error instanceof TRPCError && error.code === "CONFLICT") return; throw error; }
  throw new Error("La operación inválida no fue rechazada");
}
export async function runIntegrationTest(userId: number, merchantId: number, kind: IntegrationTestResult["kind"], transport: WebhookTransport = sendSignedWebhook): Promise<IntegrationTestResult> {
  await assertIntegrationAccess(userId, merchantId);
  await consumeIntegrationRate(`test:${merchantId}`, 20, 3600000);
  await consumeIntegrationCooldown(`test:${merchantId}`, 10000);
  const db = await integrationDB(), before = await readIntegrationConfiguration(merchantId), runId = randomUUID(), now = Date.now();
  if (!before.usable.some(k => k.environment === "TEST")) throw new TRPCError({ code: "BAD_REQUEST", message: "Crea primero una clave TEST; la evidencia corresponde a tu configuración guardada" });
  const diagnosticKey = `evgr_TEST_${randomBytes(32).toString("base64url")}`, keyId = randomUUID();
  let result: IntegrationTestResult = { kind, success: false, detail: "Prueba no completada", testedAt: now, runId };
  try {
    // Ephemeral hash-only credential traverses the identical authorization + DB rate + REST dispatcher.
    await db.insert(keys).values({ id: keyId, merchantId, name: "Diagnóstico interno", environment: "TEST", prefix: diagnosticKey.slice(0, 20), keyHash: sha256(diagnosticKey), scopes: [...merchantApiScopes], active: true, diagnostic: true, expiresAt: now + 600000, createdAt: now });
    const authorization = `Bearer ${diagnosticKey}`, principal = await authenticateMerchantKey(authorization);
    evidence(principal.environment === "TEST" && principal.merchantId === merchantId && principal.keyId === keyId, "Autenticación no verificable");
    try { await authenticateMerchantKey(`Bearer evgr_TEST_${randomBytes(32).toString("base64url")}`); throw new Error("Clave inválida aceptada"); }
    catch (error) { if (!(error instanceof TRPCError && error.code === "UNAUTHORIZED")) throw error; }
    if (kind === "WEBHOOK") {
      const config = before.config;
      if (!config?.webhookUrl || !config.webhookSecretEncrypted) throw new Error("Guarda una URL HTTPS y configura el secreto en tu receptor antes de verificar");
      await consumeIntegrationRate(`webhook-test:${merchantId}`, 3, 3600000);
      const body = canonicalJSON({ id: runId, type: "integration.challenge", merchantId, occurredAt: now, ackChallenge: randomBytes(24).toString("base64url"), payload: { environment: "TEST" } });
      const ack = await transport(config.webhookUrl, body, decryptWebhookSecret(config.webhookSecretEncrypted, merchantId), Math.floor(now / 1000));
      evidence(ack, "El receptor no devolvió el ACK firmado correcto; HTTP 200 no demuestra propiedad");
      await db.update(settings).set({ webhookVerifiedAt: now, lastWebhookTestAt: now }).where(and(eq(settings.merchantId, merchantId), eq(settings.webhookVersion, config.webhookVersion!)));
      result = { ...result, success: true, detail: "Receptor HTTPS público verificado mediante desafío y ACK HMAC firmado" };
    } else if (kind === "AUTH") {
      const me = await executeMerchantAPI(authorization, "me") as { merchant?: { id?: number }; environment?: string };
      evidence(me.merchant?.id === merchantId && me.environment === "TEST", "Tenant o entorno incorrecto");
      await db.update(keys).set({ active: false }).where(eq(keys.id, keyId));
      try { await authenticateMerchantKey(authorization); throw new Error("Clave revocada aceptada"); }
      catch (error) { if (!(error instanceof TRPCError && error.code === "UNAUTHORIZED")) throw error; }
      result = { ...result, success: true, detail: "Bearer válido, tenant TEST correcto, clave inválida y revocación rechazadas" };
    } else {
      const requestBody = { benefitId: 1, customerCode: "DEMO", purchaseCop: 10000, orderReference: `DIAGNOSTIC-${runId}` };
      const requested = testRedemption.parse(await executeMerchantAPI(authorization, "request", requestBody, undefined, `request-${runId}`));
      evidence(requested.status === "REQUESTED", "Estado REQUESTED ausente");
      await expectConflict(() => executeMerchantAPI(authorization, "confirm", {}, requested.id, `premature-${runId}`));
      const reserved = testRedemption.parse(await executeMerchantAPI(authorization, "authorize", { id: requested.id, customerCode: "DEMO" }, undefined, `approve-${runId}`));
      evidence(reserved.status === "RESERVED", "No hubo autorización DEMO y reserva real TEST");
      const heldState = await readSandboxEvidence(merchantId, keyId);
      evidence(heldState.balance === 1000 && heldState.reserved === 100 && heldState.stock === 9, "La autorización no reservó puntos/stock");
      if (kind === "CANCEL") {
        const cancelled = testRedemption.parse(await executeMerchantAPI(authorization, "cancel", { reason: "Cancelación de diagnóstico" }, requested.id, `cancel-${runId}`));
        evidence(cancelled.status === "CANCELLED", "Cancelación no persistida");
        await expectConflict(() => executeMerchantAPI(authorization, "confirm", {}, requested.id, `after-cancel-${runId}`));
        const read = testRedemption.parse(await executeMerchantAPI(authorization, "get", {}, requested.id));
        evidence(read.status === "CANCELLED", "Estado cancelado no observable");
        const state = await readSandboxEvidence(merchantId, keyId);
        evidence(state.balance === 1000 && state.reserved === 0 && state.stock === 10, "La cancelación no liberó saldo/stock");
        result = { ...result, success: true, detail: "REQUESTED → RESERVED → CANCELLED persistidos; confirmación posterior rechazada y reserva liberada" };
      } else {
        const applied = testRedemption.parse(await executeMerchantAPI(authorization, "confirm", {}, requested.id, `confirm-${runId}`));
        evidence(applied.status === "APPLIED", "Confirmación no persistida");
        const appliedState = await readSandboxEvidence(merchantId, keyId);
        evidence(appliedState.balance === 900 && appliedState.reserved === 0 && appliedState.stock === 9, "La confirmación no debitó puntos/stock una sola vez");
        if (kind === "DUPLICATE") {
          const retry = testRedemption.parse(await executeMerchantAPI(authorization, "confirm", {}, requested.id, `confirm-${runId}`));
          evidence(retry.id === applied.id && retry.status === applied.status, "Retry no conserva respuesta");
          await expectConflict(() => executeMerchantAPI(authorization, "request", { ...requestBody, purchaseCop: 15000 }, undefined, `request-${runId}`));
          await expectConflict(() => executeMerchantAPI(authorization, "request", requestBody, undefined, `different-${runId}`));
          const retryState = await readSandboxEvidence(merchantId, keyId);
          evidence(retryState.balance === 900 && retryState.reserved === 0 && retryState.stock === 9, "Retry duplicó débito o stock");
        }
        const reversed = testRedemption.parse(await executeMerchantAPI(authorization, "reverse", { reason: "Rollback de diagnóstico" }, requested.id, `reverse-${runId}`));
        evidence(reversed.status === "REVERSED", "Rollback no aplicado");
        await expectConflict(() => executeMerchantAPI(authorization, "reverse", { reason: "Segundo rollback" }, requested.id, `double-reverse-${runId}`));
        const state = await readSandboxEvidence(merchantId, keyId);
        evidence(state.balance === 1000 && state.reserved === 0 && state.stock === 10, "Rollback no restauró saldo/stock una sola vez");
        result = { ...result, success: true, detail: kind === "DUPLICATE" ? "Retry devuelve la misma respuesta; payload cambiado y pedido duplicado rechazados; rollback una sola vez" : "REQUESTED → autorización DEMO → RESERVED → APPLIED → REVERSED persistidos en TEST; sin puntos reales" };
      }
    }
    const after = await readIntegrationConfiguration(merchantId);
    evidence(after.configVersion === before.configVersion, "La configuración cambió durante la prueba; repítela");
  } catch (error) {
    const safeMessages = ["Guarda una URL HTTPS y configura el secreto en tu receptor antes de verificar", "El receptor no devolvió el ACK firmado correcto; HTTP 200 no demuestra propiedad", "La configuración cambió durante la prueba; repítela"];
    result = { ...result, success: false, detail: error instanceof Error && safeMessages.includes(error.message) ? error.message : "La prueba no completó todas las verificaciones; revisa la configuración y reintenta" };
  } finally {
    await deleteSandboxForKey(merchantId, keyId);
    await db.delete(keys).where(and(eq(keys.id, keyId), eq(keys.merchantId, merchantId), eq(keys.diagnostic, true)));
  }
  await db.insert(tests).values({ id: runId, merchantId, kind, success: result.success, detail: result.detail, testedAt: result.testedAt, configVersion: before.configVersion });
  return result;
}
