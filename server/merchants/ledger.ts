import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { RewardRepository } from "./service-repository";
/** Shared serialization point across merchant approval/confirm/reverse, wallet redemption, award and admin adjustment. */
export async function lockLoyaltyUser(repo: RewardRepository, userId: number) { await repo.lock("users", userId); }
export async function loyaltyBalances(repo: RewardRepository, userId: number, now = Date.now()) {
  const entries = await repo.select("loyaltyPoints", { userId });
  const balance = entries.reduce((sum, row) => sum + Number(row.points), 0);
  const holds = await repo.select("merchantPointHolds", { userId, expiresAt: { op: "gt", value: now } });
  const heldPoints = holds.reduce((sum, row) => sum + row.points, 0);
  return { balance, heldPoints, availableBalance: Math.max(0, balance - heldPoints) };
}
export async function appendLoyalty(repo: RewardRepository, userId: number, points: number, description: string, source: "redemption" | "adjustment" | "charge_session", extra: { transactionId?: number; kwhCharged?: string } = {}) {
  if (!Number.isFinite(points) || Math.abs(points) > 99999999) throw new TRPCError({ code: "BAD_REQUEST", message: "Movimiento de puntos inválido" });
  const { balance } = await loyaltyBalances(repo, userId);
  const balanceAfter = Number((balance + points).toFixed(2));
  if (balanceAfter < 0 || balanceAfter > 99999999.99) throw new TRPCError({ code: "BAD_REQUEST", message: "Saldo de puntos fuera del rango permitido" });
  await repo.insert("loyaltyPoints", { userId, points: String(points), balanceAfter: String(balanceAfter), source, description: description.slice(0, 200), ...extra });
  return balanceAfter;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]));
  return value;
}
export function payloadHash(value: unknown) { return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex"); }
export async function loyaltyReplay(repo: RewardRepository, userId: number, operation: string, key: string | undefined, hash: string) {
  if (!key) return undefined;
  const [old] = await repo.select("loyaltyOperationKeys", { userId, operation, key });
  if (!old) return undefined;
  if (old.payloadHash !== hash) throw new TRPCError({ code: "CONFLICT", message: "La clave de idempotencia ya se usó con otro contenido" });
  return old.response;
}
export async function loyaltyRemember(repo: RewardRepository, userId: number, operation: string, key: string | undefined, hash: string, response: Record<string, unknown>) {
  if (key) await repo.insert("loyaltyOperationKeys", { id: randomUUID(), userId, operation, key, payloadHash: hash, response, createdAt: Date.now() });
}
