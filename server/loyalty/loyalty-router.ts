/** Existing loyalty endpoints; mutations delegate to the atomic shared user-lock service. */
import { z } from "zod";
import { router as typedRouter, publicProcedure as typedPublic, protectedProcedure as typedProtected, adminProcedure as typedAdmin } from "../_core/trpc";
import { getDb } from "../db";
import { loyaltyConfig, loyaltyPoints, loyaltyRedemptions } from "../../drizzle/schema";
import { eq, desc, sum, sql } from "drizzle-orm";
import { awardLegacyLoyaltyPoints, redeemWalletPoints, adjustPoints, getUserLoyaltyAvailableBalance } from "./loyalty-service";
export async function getLoyaltyConfig() {
  const db = (await getDb())!;
  const [cfg] = await db.select().from(loyaltyConfig).where(eq(loyaltyConfig.id, 1)).limit(1);
  return cfg ?? null;
}
export async function getUserLoyaltyBalance(userId: number): Promise<number> {
  const db = (await getDb())!;
  const result = await db.select({ total: sum(loyaltyPoints.points) }).from(loyaltyPoints).where(eq(loyaltyPoints.userId, userId));
  return parseFloat((result[0]?.total as string) ?? "0") || 0;
}
export const awardLoyaltyPoints = awardLegacyLoyaltyPoints;
export function buildLoyaltyRouter(router: typeof typedRouter, publicProcedure: typeof typedPublic, protectedProcedure: typeof typedProtected, adminProcedure: typeof typedAdmin) {
  return router({
    getConfig: publicProcedure.query(async () => {
      const cfg = await getLoyaltyConfig();
      if (!cfg) return null;
      return { pointsPerKwh: parseFloat(cfg.pointsPerKwh), pointValueCop: parseFloat(cfg.pointValueCop), minRedemptionPoints: cfg.minRedemptionPoints, maxRedemptionPercent: parseFloat(cfg.maxRedemptionPercent), marketplaceUrl: cfg.marketplaceUrl, marketplaceName: cfg.marketplaceName, marketplaceDescription: cfg.marketplaceDescription, enabled: cfg.enabled, termsUrl: cfg.termsUrl };
    }),
    getBalance: protectedProcedure.query(async ({ ctx }: { ctx: { user: { id: number } } }) => {
      const db = (await getDb())!;
      const balance = await getUserLoyaltyBalance(ctx.user.id);
      const availableBalance = await getUserLoyaltyAvailableBalance(ctx.user.id);
      const cfg = await getLoyaltyConfig();
      const pointValueCop = cfg ? parseFloat(cfg.pointValueCop) : 75;
      const minPoints = cfg?.minRedemptionPoints ?? 100;
      const [totals] = await db.select({ totalEarned: sql<string>`COALESCE(SUM(CASE WHEN ${loyaltyPoints.points} > 0 THEN ${loyaltyPoints.points} ELSE 0 END), 0)`, totalRedeemed: sql<string>`COALESCE(SUM(CASE WHEN ${loyaltyPoints.points} < 0 THEN -${loyaltyPoints.points} ELSE 0 END), 0)` }).from(loyaltyPoints).where(eq(loyaltyPoints.userId, ctx.user.id));
      return { balance, availableBalance, estimatedValueCop: parseFloat((balance * pointValueCop).toFixed(0)), canRedeem: availableBalance >= minPoints, minRedemptionPoints: minPoints, totalEarned: parseFloat(totals?.totalEarned ?? "0"), totalRedeemed: parseFloat(totals?.totalRedeemed ?? "0") };
    }),
    getHistory: protectedProcedure.input(z.object({ limit: z.number().min(1).max(100).default(30) })).query(async ({ ctx, input }: { ctx: { user: { id: number } }; input: { limit: number } }) => {
      const db = (await getDb())!;
      const rows = await db.select().from(loyaltyPoints).where(eq(loyaltyPoints.userId, ctx.user.id)).orderBy(desc(loyaltyPoints.createdAt)).limit(input.limit);
      return rows.map((r: any) => ({ ...r, points: parseFloat(r.points), balanceAfter: parseFloat(r.balanceAfter), kwhCharged: r.kwhCharged ? parseFloat(r.kwhCharged) : null }));
    }),
    redeem: protectedProcedure.input(z.object({ points: z.number().int().min(1, "Mínimo 1 punto").max(1000000), idempotencyKey: z.string().trim().min(8).max(100).optional() })).mutation(({ ctx, input }: { ctx: { user: { id: number } }; input: { points: number; idempotencyKey?: string } }) => redeemWalletPoints({ userId: ctx.user.id, ...input })),
    getRedemptions: protectedProcedure.input(z.object({ limit: z.number().min(1).max(50).default(20) })).query(async ({ ctx, input }: { ctx: { user: { id: number } }; input: { limit: number } }) => {
      const db = (await getDb())!;
      const rows = await db.select().from(loyaltyRedemptions).where(eq(loyaltyRedemptions.userId, ctx.user.id)).orderBy(desc(loyaltyRedemptions.createdAt)).limit(input.limit);
      return rows.map((r: any) => ({ ...r, pointsUsed: parseFloat(r.pointsUsed), discountAmountCop: parseFloat(r.discountAmountCop) }));
    }),
    adminUpdateConfig: adminProcedure.input(z.object({ pointsPerKwh: z.number().min(0.1).max(100).optional(), pointValueCop: z.number().min(1).max(10000).optional(), minRedemptionPoints: z.number().min(1).max(10000).optional(), maxRedemptionPercent: z.number().min(1).max(100).optional(), marketplaceUrl: z.string().url().nullable().optional(), marketplaceName: z.string().max(100).optional(), marketplaceDescription: z.string().max(300).nullable().optional(), enabled: z.boolean().optional(), termsUrl: z.string().url().nullable().optional() })).mutation(async ({ ctx, input }: { ctx: { user: { id: number } }; input: any }) => {
      const db = (await getDb())!;
      const existing = await getLoyaltyConfig();
      const updateData: Record<string, any> = { updatedBy: ctx.user.id };
      if (input.pointsPerKwh !== undefined) updateData.pointsPerKwh = input.pointsPerKwh.toString();
      if (input.pointValueCop !== undefined) updateData.pointValueCop = input.pointValueCop.toString();
      if (input.minRedemptionPoints !== undefined) updateData.minRedemptionPoints = input.minRedemptionPoints;
      if (input.maxRedemptionPercent !== undefined) updateData.maxRedemptionPercent = input.maxRedemptionPercent.toString();
      if (input.marketplaceUrl !== undefined) updateData.marketplaceUrl = input.marketplaceUrl;
      if (input.marketplaceName !== undefined) updateData.marketplaceName = input.marketplaceName;
      if (input.marketplaceDescription !== undefined) updateData.marketplaceDescription = input.marketplaceDescription;
      if (input.enabled !== undefined) updateData.enabled = input.enabled;
      if (input.termsUrl !== undefined) updateData.termsUrl = input.termsUrl;
      if (existing) await db.update(loyaltyConfig).set(updateData).where(eq(loyaltyConfig.id, 1));
      else await db.insert(loyaltyConfig).values({ id: 1, ...updateData });
      return { success: true, message: "Configuración de puntos actualizada" };
    }),
    adminGetUserBalance: adminProcedure.input(z.object({ userId: z.number() })).query(async ({ input }: { input: { userId: number } }) => {
      const db = (await getDb())!;
      const balance = await getUserLoyaltyBalance(input.userId);
      const history = await db.select().from(loyaltyPoints).where(eq(loyaltyPoints.userId, input.userId)).orderBy(desc(loyaltyPoints.createdAt)).limit(20);
      return { balance, history };
    }),
    adminAdjustPoints: adminProcedure.input(z.object({ userId: z.number().int().positive(), points: z.number(), reason: z.string().trim().min(3).max(200) })).mutation(({ input }: { input: { userId: number; points: number; reason: string } }) => adjustPoints(input)),
  });
}
