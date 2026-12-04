import { z } from "zod";
import { router, protectedProcedure, adminProcedure, publicProcedure } from "../_core/trpc";
import { benefitInput, merchantProfileInput, merchantTypes, redemptionRequestInput } from "../../shared/merchant-rewards";
import { merchantRewardsService as service } from "./service";
import type { MerchantActor } from "./access";
const id = z.number().int().positive();
const merchant = z.object({ merchantId: id });
const redemptionId = z.string().uuid();
const teamRole = z.enum(["MANAGER", "CASHIER", "INTEGRATOR"]);
const actor = (user: { id: number; role: string }): MerchantActor => ({ kind: "user", userId: user.id, platformRole: user.role });
export const merchantRewardsRouter = router({
  listMine: protectedProcedure.query(({ ctx }) => service.listMine(actor(ctx.user))),
  createMerchant: protectedProcedure.input(z.object({ name: z.string().trim().min(2).max(120), type: z.enum(merchantTypes) })).mutation(({ ctx, input }) => service.createMerchant(actor(ctx.user), input)),
  getDashboard: protectedProcedure.input(merchant).query(({ ctx, input }) => service.getDashboard(actor(ctx.user), input)),
  saveProfile: protectedProcedure.input(merchantProfileInput).mutation(({ ctx, input }) => service.saveProfile(actor(ctx.user), input)),
  saveBranch: protectedProcedure.input(z.object({ merchantId: id, id: id.optional(), name: z.string().trim().min(2).max(120), city: z.string().trim().min(2).max(100), address: z.string().trim().min(3).max(240), stationId: id.nullable(), active: z.boolean() })).mutation(({ ctx, input }) => service.saveBranch(actor(ctx.user), input)),
  saveBenefit: protectedProcedure.input(benefitInput).mutation(({ ctx, input }) => service.saveBenefit(actor(ctx.user), input)),
  addMember: protectedProcedure.input(z.object({ merchantId: id, email: z.string().trim().email().max(254), role: teamRole, branchId: id.nullable() })).mutation(({ ctx, input }) => service.addMember(actor(ctx.user), input)),
  updateMember: protectedProcedure.input(z.object({ merchantId: id, memberId: id, role: teamRole, branchId: id.nullable(), active: z.boolean() })).mutation(({ ctx, input }) => service.updateMember(actor(ctx.user), input)),
  requestActivation: protectedProcedure.input(merchant).mutation(({ ctx, input }) => service.requestActivation(actor(ctx.user), input)),
  adminList: adminProcedure.query(({ ctx }) => service.adminList(actor(ctx.user))),
  adminReview: adminProcedure.input(z.object({ merchantId: id, status: z.enum(["ACTIVE", "SUSPENDED", "DRAFT"]), reviewNote: z.string().trim().min(3).max(1000), fundingApproved: z.boolean() })).mutation(({ ctx, input }) => service.adminReview(actor(ctx.user), input)),
  memberCard: protectedProcedure.input(z.object({})).mutation(({ ctx }) => service.memberCard(actor(ctx.user))),
  catalog: publicProcedure.input(z.object({ city: z.string().trim().max(100).optional() }).optional()).query(({ input }) => service.catalog(input?.city)),
  myRedemptions: protectedProcedure.query(({ ctx }) => service.myRedemptions(actor(ctx.user))),
  requestRedemption: protectedProcedure.input(redemptionRequestInput).mutation(({ ctx, input }) => service.requestRedemption(actor(ctx.user), input)),
  approveRedemption: protectedProcedure.input(z.object({ id: redemptionId })).mutation(({ ctx, input }) => service.approveRedemption(actor(ctx.user), input)),
  confirmRedemption: protectedProcedure.input(z.object({ merchantId: id, id: redemptionId, idempotencyKey: z.string().trim().min(8).max(100) })).mutation(({ ctx, input }) => service.confirmRedemption(actor(ctx.user), input)),
  cancelRedemption: protectedProcedure.input(z.object({ merchantId: id.optional(), id: redemptionId, reason: z.string().trim().min(3).max(300) })).mutation(({ ctx, input }) => service.cancelRedemption(actor(ctx.user), input)),
  reverseRedemption: protectedProcedure.input(z.object({ merchantId: id, id: redemptionId, reason: z.string().trim().min(3).max(300) })).mutation(({ ctx, input }) => service.reverseRedemption(actor(ctx.user), input)),
});
