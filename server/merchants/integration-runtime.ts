import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { redemptionRequestInput } from "../../shared/merchant-rewards";
import { authenticateMerchantKey, integrationDB, type IntegrationPrincipal, type IntegrationScope } from "./integration-service";
import { runSandboxOperation, sandboxBenefit } from "./integration-sandbox";
import { merchants } from "../../drizzle/merchant-rewards-schema";
import { eq } from "drizzle-orm";
import { listMerchantBenefits, getMerchantRedemption, requestRedemption, confirmRedemption, cancelRedemption, reverseRedemption, type MerchantActor } from "./service";

export const restRequestInput = redemptionRequestInput.omit({ merchantId: true, idempotencyKey: true }).extend({ customerCode: z.union([z.literal("DEMO"), redemptionRequestInput.shape.customerCode]) }).strict();
const reasonInput = z.object({ reason: z.string().trim().min(3).max(300) }).strict();
const approvalInput = z.object({ id: z.string().uuid(), customerCode: z.literal("DEMO") }).strict();
const emptyInput = z.object({}).strict();
export const idempotencyInput = z.string().trim().min(8).max(100);
export type IntegrationAction = "me" | "benefits" | "request" | "get" | "authorize" | "confirm" | "cancel" | "reverse";
const scopeForAction: Record<IntegrationAction, IntegrationScope | undefined> = { me: undefined, benefits: "benefits:read", request: "redemptions:request", get: "redemptions:read", authorize: "redemptions:request", confirm: "redemptions:confirm", cancel: "redemptions:cancel", reverse: "redemptions:reverse" };
export async function executeMerchantAPI(authorization: string | undefined, action: IntegrationAction, body: unknown = {}, id?: string, idempotencyKey?: string): Promise<unknown> {
  const principal = await authenticateMerchantKey(authorization, scopeForAction[action]);
  return executeAuthenticatedMerchantAPI(principal, action, body, id, idempotencyKey);
}
export async function executeAuthenticatedMerchantAPI(principal: IntegrationPrincipal, action: IntegrationAction, body: unknown = {}, id?: string, idempotencyKey?: string): Promise<unknown> {
  const merchantId = principal.merchantId;
  if (action === "me") {
    const db = await integrationDB(); const [merchant] = await db.select({ id: merchants.id, name: merchants.name, status: merchants.status }).from(merchants).where(eq(merchants.id, merchantId)).limit(1);
    return { merchant, environment: principal.environment, scopes: principal.scopes };
  }
  if (action === "authorize" && principal.environment !== "TEST") throw new TRPCError({ code: "FORBIDDEN", message: "USER_APPROVAL_ONLY_IN_EVGreen_APP" });
  if (principal.environment === "TEST") {
    if (action === "benefits") return [{ ...sandboxBenefit, merchantId, environment: "TEST" }];
    if (action === "request") return runSandboxOperation(merchantId, principal.keyId, { operation: "request", input: restRequestInput.parse(body) }, idempotencyInput.parse(idempotencyKey));
    if (action === "authorize") return runSandboxOperation(merchantId, principal.keyId, { operation: "authorize", input: approvalInput.parse(body) }, idempotencyInput.parse(idempotencyKey));
    const redemptionId = z.string().uuid().parse(id);
    const input = action === "cancel" || action === "reverse" ? reasonInput.parse(body) : (emptyInput.parse(body), {});
    return runSandboxOperation(merchantId, principal.keyId, { operation: action, input: { id: redemptionId, ...input } }, action === "get" ? "readonly" : idempotencyInput.parse(idempotencyKey));
  }
  const actor: MerchantActor = { kind: "service", merchantId, keyId: principal.keyId, environment: "LIVE", scopes: principal.scopes };
  if (action === "benefits") return listMerchantBenefits(actor, merchantId);
  if (action === "request") return requestRedemption(actor, redemptionRequestInput.parse({ merchantId, ...restRequestInput.parse(body), idempotencyKey: idempotencyInput.parse(idempotencyKey) }));
  const redemptionId = z.string().uuid().parse(id);
  if (action === "get") return getMerchantRedemption(actor, merchantId, redemptionId);
  if (action === "confirm") { emptyInput.parse(body); return confirmRedemption(actor, { merchantId, id: redemptionId, idempotencyKey: idempotencyInput.parse(idempotencyKey) }); }
  const input = reasonInput.parse(body), key = idempotencyInput.parse(idempotencyKey);
  if (action === "cancel") return cancelRedemption(actor, { merchantId, id: redemptionId, ...input, idempotencyKey: key });
  if (action === "reverse") return reverseRedemption(actor, { merchantId, id: redemptionId, ...input, idempotencyKey: key });
  throw new TRPCError({ code: "BAD_REQUEST", message: "Operación inválida" });
}
