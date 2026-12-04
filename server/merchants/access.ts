import { TRPCError } from "@trpc/server";
import type { MerchantRole } from "../../shared/merchant-rewards";
import type { RewardRepository, Row } from "./service-repository";
export type MerchantScope = "benefits:read" | "redemptions:read" | "redemptions:request" | "redemptions:confirm" | "redemptions:cancel" | "redemptions:reverse";
export type MerchantActor = { kind: "user"; userId: number; platformRole?: string } | { kind: "service"; merchantId: number; keyId: number | string; environment: "LIVE"; scopes: readonly MerchantScope[]; branchId?: number | null };
export function requireUser(actor: MerchantActor): number {
  if (actor.kind !== "user" || !Number.isSafeInteger(actor.userId) || actor.userId <= 0) throw new TRPCError({ code: "UNAUTHORIZED", message: "Inicia sesión para continuar" });
  return actor.userId;
}
export function requireAdmin(actor: MerchantActor) {
  requireUser(actor);
  if (actor.kind !== "user" || actor.platformRole !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Requiere revisión administrativa" });
}
export async function merchantAccess(repo: RewardRepository, actor: MerchantActor, merchantId: number, roles: readonly MerchantRole[], scope?: MerchantScope): Promise<{ merchant: Row<"merchants">; role: MerchantRole | null; branchId: number | null }> {
  const [merchant] = await repo.select("merchants", { id: merchantId });
  if (!merchant) throw new TRPCError({ code: "NOT_FOUND", message: "Comercio no encontrado" });
  if (actor.kind === "service") {
    const validKeyId = typeof actor.keyId === "string" ? actor.keyId.length >= 8 : Number.isSafeInteger(actor.keyId) && actor.keyId > 0;
    if (!scope || actor.merchantId !== merchantId || actor.environment !== "LIVE" || !validKeyId || !actor.scopes.includes(scope) || merchant.status !== "ACTIVE") throw new TRPCError({ code: "FORBIDDEN", message: "La clave no tiene acceso a esta operación" });
    return { merchant, role: null, branchId: actor.branchId ?? null };
  }
  const userId = requireUser(actor);
  const [member] = await repo.select("merchantMemberships", { merchantId, userId, active: true });
  if (!member || !roles.includes(member.role)) throw new TRPCError({ code: "FORBIDDEN", message: "Tu membresía no permite esta operación" });
  return { merchant, role: member.role, branchId: member.branchId };
}
export function checkBranchScope(scopeBranch: number | null, targetBranch: number | null) {
  if (scopeBranch !== null && scopeBranch !== targetBranch) throw new TRPCError({ code: "FORBIDDEN", message: "La operación pertenece a otra sucursal" });
}
export async function validBranch(repo: RewardRepository, merchantId: number, branchId: number | null, requireActive = true) {
  if (branchId === null) return;
  const [branch] = await repo.select("merchantBranches", { id: branchId, merchantId });
  if (!branch || (requireActive && !branch.active)) throw new TRPCError({ code: "BAD_REQUEST", message: "Sucursal no disponible en este comercio" });
}
