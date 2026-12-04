/** EVGreen loyalty: atomic ledger writes serialized with merchant point holds. */
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import { loyaltyPoints, loyaltyConfig } from "../../drizzle/schema";
import { eq, sql } from "drizzle-orm";
import { productionRewardStore, type RewardStore, type RewardRepository } from "../merchants/service-repository";
import { appendLoyalty, lockLoyaltyUser, loyaltyBalances, loyaltyReplay, loyaltyRemember, payloadHash } from "../merchants/ledger";
export interface AwardPointsInput { userId: number; transactionId: number; kwhDelivered: number }
export interface RedeemPointsInput { userId: number; pointsToRedeem: number; transactionId?: number; redemptionType?: "charge_discount" | "marketplace"; idempotencyKey?: string }
const fallbackConfig = () => ({ id: 0, pointsPerKwh: "1.00", pointValueCop: "50.00", minRedemptionPoints: 100, maxRedemptionPercent: "20.00", marketplaceUrl: null as string | null, marketplaceName: "Marketplace EVGreen", marketplaceDescription: null as string | null, enabled: true, termsUrl: null as string | null, updatedBy: null as number | null, createdAt: new Date(), updatedAt: new Date() });
export async function getLoyaltyConfig() {
  const db = await getDb(); if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Programa de puntos no disponible" });
  const [cfg] = await db.select().from(loyaltyConfig).limit(1); return cfg ?? fallbackConfig();
}
export async function getUserLoyaltyBalance(userId: number): Promise<number> {
  return productionRewardStore.transaction(async repo => Math.max(0, (await loyaltyBalances(repo, userId)).balance));
}
export async function getUserLoyaltyAvailableBalance(userId: number): Promise<number> {
  return productionRewardStore.transaction(async repo => (await loyaltyBalances(repo, userId)).availableBalance);
}
export function createLoyaltyService(store: RewardStore, clock: () => number = Date.now) {
  async function award(repo: RewardRepository, userId: number, transactionId: number, kwh: number, points: number) {
    const [old] = await repo.select("loyaltyPoints", { userId, transactionId, source: "charge_session" });
    if (old || points <= 0) return null;
    await appendLoyalty(repo, userId, points, `${kwh.toFixed(2)} kWh cargados`, "charge_session", { transactionId, kwhCharged: kwh.toFixed(4) });
    return { pointsAwarded: points };
  }
  return {
    async awardLoyaltyPoints(input: AwardPointsInput) {
      if (!Number.isFinite(input.kwhDelivered) || input.kwhDelivered < 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Energía inválida" });
      return store.transaction(async repo => {
        await lockLoyaltyUser(repo, input.userId);
        const [cfg] = await repo.select("loyaltyConfig", {}, { limit: 1 }); const config = cfg ?? fallbackConfig();
        if (!config.enabled) return null;
        // Preserve the production charging award floor and exact configured multiplier.
        return award(repo, input.userId, input.transactionId, input.kwhDelivered, Math.floor(input.kwhDelivered * Number(config.pointsPerKwh)));
      });
    },
    async awardLegacyLoyaltyPoints(input: { userId: number; transactionId: number; kwhCharged: number; pointsPerKwh: number }) {
      if (!Number.isFinite(input.kwhCharged) || !Number.isFinite(input.pointsPerKwh) || input.kwhCharged < 0 || input.pointsPerKwh < 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Energía inválida" });
      return store.transaction(async repo => {
        await lockLoyaltyUser(repo, input.userId);
        // Preserve the legacy helper's two-decimal award; historical rows remain untouched.
        return (await award(repo, input.userId, input.transactionId, input.kwhCharged, Number((input.kwhCharged * input.pointsPerKwh).toFixed(2))))?.pointsAwarded ?? 0;
      });
    },
    async redeemWalletPoints(input: { userId: number; points: number; idempotencyKey?: string }) {
      if (!Number.isSafeInteger(input.points) || input.points <= 0 || input.points > 1000000) throw new TRPCError({ code: "BAD_REQUEST", message: "El canje requiere puntos enteros positivos" });
      const hash = payloadHash({ points: input.points });
      return store.transaction(async repo => {
        await lockLoyaltyUser(repo, input.userId);
        const old = await loyaltyReplay(repo, input.userId, "wallet", input.idempotencyKey, hash);
        if (old) return old as { success: boolean; pointsRedeemed: number; discountCop: number; newBalance: number; message: string };
        const [cfg] = await repo.select("loyaltyConfig", { id: 1 });
        if (!cfg || !cfg.enabled) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "El programa de puntos no está activo" });
        const balances = await loyaltyBalances(repo, input.userId, clock());
        if (input.points > balances.availableBalance) throw new TRPCError({ code: "BAD_REQUEST", message: `Saldo disponible insuficiente. Tienes ${Math.floor(balances.availableBalance)} puntos` });
        if (input.points < cfg.minRedemptionPoints) throw new TRPCError({ code: "BAD_REQUEST", message: `Mínimo ${cfg.minRedemptionPoints} puntos para redimir` });
        const discountCop = Number((input.points * Number(cfg.pointValueCop)).toFixed(0));
        const [wallet] = await repo.select("wallets", { userId: input.userId }, { orderBy: "id", limit: 2 });
        const allWallets = await repo.select("wallets", { userId: input.userId });
        if (!wallet || allWallets.length !== 1) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Se requiere una billetera válida para redimir" });
        await repo.lock("wallets", wallet.id);
        const [lockedWallet] = await repo.select("wallets", { id: wallet.id });
        const balanceBefore = Number(lockedWallet.balance); const balanceAfter = Number((balanceBefore + discountCop).toFixed(2));
        if (!Number.isFinite(balanceAfter) || balanceAfter > 9999999999.99) throw new TRPCError({ code: "BAD_REQUEST", message: "Saldo de billetera fuera de rango" });
        const redemptionId = await repo.insert("loyaltyRedemptions", { userId: input.userId, pointsUsed: String(input.points), discountAmountCop: String(discountCop), redemptionType: "charge_discount", status: "applied", appliedAt: new Date(clock()).toISOString().slice(0, 19).replace("T", " ") });
        const newBalance = await appendLoyalty(repo, input.userId, -input.points, `Redención de ${input.points} pts → $${discountCop.toLocaleString("es-CO")} COP`, "redemption");
        await repo.incrementWallet(wallet.id, discountCop);
        await repo.insert("walletTransactions", { walletId: wallet.id, userId: input.userId, type: "loyalty_redemption", amount: String(discountCop), balanceBefore: String(balanceBefore), balanceAfter: String(balanceAfter), referenceId: redemptionId, referenceType: "loyalty_redemption", paymentStatus: "COMPLETED", description: `Canje de ${input.points} puntos`, idempotencyKey: input.idempotencyKey ? `loyalty:${input.userId}:${input.idempotencyKey}` : null });
        const response = { success: true, pointsRedeemed: input.points, discountCop, newBalance, message: `¡Redimiste ${input.points} puntos! Se acreditaron $${discountCop.toLocaleString("es-CO")} COP a tu billetera.` };
        await loyaltyRemember(repo, input.userId, "wallet", input.idempotencyKey, hash, response);
        return response;
      });
    },
    async redeemLoyaltyPoints(input: RedeemPointsInput) {
      if (!Number.isSafeInteger(input.pointsToRedeem) || input.pointsToRedeem <= 0) return { success: false, discountCop: 0, pointsRedeemed: 0, error: "Puntos inválidos" };
      const key = input.idempotencyKey ?? (input.transactionId ? `transaction:${input.transactionId}:${input.redemptionType ?? "charge_discount"}` : undefined);
      const hash = payloadHash({ points: input.pointsToRedeem, transactionId: input.transactionId ?? null, type: input.redemptionType ?? "charge_discount" });
      return store.transaction(async repo => {
        await lockLoyaltyUser(repo, input.userId);
        const old = await loyaltyReplay(repo, input.userId, "discount", key, hash); if (old) return old as { success: boolean; discountCop: number; pointsRedeemed: number; error?: string };
        const [cfg] = await repo.select("loyaltyConfig", {}, { limit: 1 }); const config = cfg ?? fallbackConfig();
        const fail = (error: string) => ({ success: false, discountCop: 0, pointsRedeemed: 0, error });
        if (!config.enabled) return fail("Programa de puntos no activo");
        if (input.pointsToRedeem < config.minRedemptionPoints) return fail(`Mínimo ${config.minRedemptionPoints} puntos para redimir`);
        const balance = await loyaltyBalances(repo, input.userId, clock());
        if (balance.availableBalance < input.pointsToRedeem) return fail(`Saldo insuficiente. Tienes ${Math.floor(balance.availableBalance)} puntos.`);
        const discountCop = input.pointsToRedeem * Number(config.pointValueCop);
        await appendLoyalty(repo, input.userId, -input.pointsToRedeem, `Redención: $${discountCop.toLocaleString("es-CO")} COP`, "redemption", { transactionId: input.transactionId });
        await repo.insert("loyaltyRedemptions", { userId: input.userId, pointsUsed: String(input.pointsToRedeem), discountAmountCop: String(discountCop), redemptionType: input.redemptionType ?? "charge_discount", transactionId: input.transactionId ?? null, status: "applied", appliedAt: new Date(clock()).toISOString().slice(0, 19).replace("T", " ") });
        const response = { success: true, discountCop, pointsRedeemed: input.pointsToRedeem };
        await loyaltyRemember(repo, input.userId, "discount", key, hash, response); return response;
      });
    },
    async adjustPoints(input: { userId: number; points: number; reason: string }) {
      if (!Number.isFinite(input.points) || Math.abs(input.points - Number(input.points.toFixed(2))) > 1e-9) throw new TRPCError({ code: "BAD_REQUEST", message: "El ajuste admite máximo dos decimales" });
      return store.transaction(async repo => {
        await lockLoyaltyUser(repo, input.userId); const balances = await loyaltyBalances(repo, input.userId, clock());
        if (balances.balance + input.points < balances.heldPoints) throw new TRPCError({ code: "BAD_REQUEST", message: "El ajuste afectaría puntos reservados o dejaría saldo negativo" });
        const newBalance = await appendLoyalty(repo, input.userId, input.points, `Ajuste manual por admin: ${input.reason}`, "adjustment"); return { success: true, newBalance };
      });
    },
  };
}
const loyaltyService = createLoyaltyService(productionRewardStore);
export const { awardLoyaltyPoints, awardLegacyLoyaltyPoints, redeemLoyaltyPoints, redeemWalletPoints, adjustPoints } = loyaltyService;
export async function getUserLoyaltyHistory(userId: number) { const db = (await getDb())!; return db.select().from(loyaltyPoints).where(eq(loyaltyPoints.userId, userId)).orderBy(sql`${loyaltyPoints.createdAt} DESC`).limit(50); }
export async function getLoyaltyAdminStats() {
  const db = (await getDb())!;
  const [usersWithPointsResult, totalIssuedResult, totalRedeemedResult] = await Promise.all([
    db.select({ count: sql<number>`COUNT(DISTINCT ${loyaltyPoints.userId})` }).from(loyaltyPoints),
    db.select({ total: sql<string>`COALESCE(SUM(${loyaltyPoints.points}), 0)` }).from(loyaltyPoints).where(eq(loyaltyPoints.source, "charge_session")),
    db.select({ total: sql<string>`COALESCE(ABS(SUM(${loyaltyPoints.points})), 0)` }).from(loyaltyPoints).where(eq(loyaltyPoints.source, "redemption")),
  ]);
  const totalIssued = Number(totalIssuedResult[0]?.total ?? 0); const totalRedeemed = Number(totalRedeemedResult[0]?.total ?? 0);
  return { usersWithPoints: Number(usersWithPointsResult[0]?.count ?? 0), totalPointsIssued: Math.floor(totalIssued), totalPointsRedeemed: Math.floor(totalRedeemed), totalPointsActive: Math.max(0, Math.floor(totalIssued - totalRedeemed)) };
}
