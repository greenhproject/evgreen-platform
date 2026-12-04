import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { protectedProcedure, router } from "../_core/trpc";
import { integrationTestKinds } from "../../shared/merchant-rewards";
import { assertIntegrationAccess, createIntegrationKey, getIntegrationSettings, revokeIntegrationKey, saveIntegrationWebhook } from "./integration-service";
import { runIntegrationTest } from "./integration-tests";
const merchant = z.object({ merchantId: z.number().int().positive() });
const safeProcedure = protectedProcedure.use(async ({ next }) => {
  const result = await next();
  if (!result.ok && result.error.code === "INTERNAL_SERVER_ERROR") {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "No fue posible completar la operación de integración; reintenta" });
  }
  return result;
});
export const merchantIntegrationRouter = router({
  getSettings: safeProcedure.input(merchant).query(async ({ ctx, input }) => {
    await assertIntegrationAccess(ctx.user.id, input.merchantId, false);
    return getIntegrationSettings(input.merchantId);
  }),
  createKey: safeProcedure.input(merchant.extend({ name: z.string().trim().min(2).max(80), environment: z.enum(["TEST", "LIVE"]) })).mutation(({ ctx, input }) => createIntegrationKey(ctx.user.id, input)),
  revokeKey: safeProcedure.input(merchant.extend({ keyId: z.string().uuid() })).mutation(({ ctx, input }) => revokeIntegrationKey(ctx.user.id, input.merchantId, input.keyId)),
  saveWebhook: safeProcedure.input(merchant.extend({ url: z.union([z.string().url().max(400), z.literal("")]) })).mutation(({ ctx, input }) => saveIntegrationWebhook(ctx.user.id, input.merchantId, input.url)),
  runTest: safeProcedure.input(merchant.extend({ kind: z.enum(integrationTestKinds) })).mutation(({ ctx, input }) => runIntegrationTest(ctx.user.id, input.merchantId, input.kind)),
});
