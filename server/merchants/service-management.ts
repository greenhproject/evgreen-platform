import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { benefitInput, merchantProfileInput, type MerchantProfile, type MerchantRole, type MerchantDashboard } from "../../shared/merchant-rewards";
import { requireUser, requireAdmin, merchantAccess, validBranch, type MerchantActor, checkBranchScope } from "./access";
import type { RewardRepository, RewardStore, Row } from "./service-repository";
import { redemptionDto, benefitDto } from "./service-redemptions";
const managers = ["OWNER", "MANAGER"] as const;
export function profileDto(m: Row<"merchants">, role: MerchantRole): MerchantProfile {
  const { id, name, type, status, taxId, contactEmail, phone, city, address, website, wizardStep, reviewNote, createdAt } = m;
  return { id, name, type, status, taxId, contactEmail, phone, city, address, website, wizardStep, role, reviewNote, createdAt };
}
function visibleProfile(m: Row<"merchants">, role: MerchantRole): MerchantProfile {
  const profile = profileDto(m, role);
  if (role === "CASHIER" || role === "INTEGRATOR") { profile.taxId = ""; profile.contactEmail = ""; profile.phone = ""; profile.reviewNote = null; }
  return profile;
}
async function management(repo: RewardRepository, actor: MerchantActor, merchantId: number, roles: readonly MerchantRole[] = managers) {
  requireUser(actor); await repo.lock("merchants", merchantId);
  return merchantAccess(repo, actor, merchantId, roles);
}
async function auditManagement(repo: RewardRepository, actor: MerchantActor, merchantId: number, action: string, reason: string | null, now: number) {
  const userId = requireUser(actor);
  await repo.insert("merchantRewardAudit", { id: randomUUID(), merchantId, redemptionId: null, action, actor: `user:${userId}`, reason, createdAt: now });
}
async function activationComplete(repo: RewardRepository, merchant: Row<"merchants">) {
  if (!merchant.name || merchant.taxId.length < 3 || !merchant.contactEmail || !merchant.phone || merchant.wizardStep < 6) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Completa los datos de contacto y los pasos del registro" });
  if (merchant.type !== "VIRTUAL" && !(await repo.select("merchantBranches", { merchantId: merchant.id, active: true })).some(b => b.city && b.address)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Registra al menos una sucursal física completa" });
  const benefits = await repo.select("merchantBenefits", { merchantId: merchant.id, active: true });
  if (!benefits.length) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Crea un beneficio activo" });
  if (merchant.type !== "PHYSICAL" && !await repo.integrationReady(merchant.id)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Completa las pruebas de integración y verifica el webhook de la tienda virtual" });
}
export function createManagementService(store: RewardStore, clock: () => number = Date.now) {
  return {
    async listMine(actor: MerchantActor) {
      const userId = requireUser(actor);
      return store.transaction(async repo => {
        const members = await repo.select("merchantMemberships", { userId, active: true });
        const profiles: MerchantProfile[] = [];
        for (const member of members) { const [m] = await repo.select("merchants", { id: member.merchantId }); if (m) profiles.push(visibleProfile(m, member.role)); }
        return profiles;
      });
    },
    async createMerchant(actor: MerchantActor, input: { name: string; type: "PHYSICAL" | "VIRTUAL" | "BOTH" }) {
      const userId = requireUser(actor);
      return store.transaction(async repo => {
        await repo.lock("users", userId);
        const now = clock();
        const id = await repo.insert("merchants", { name: input.name, type: input.type, status: "DRAFT", createdAt: now, updatedAt: now });
        await repo.insert("merchantMemberships", { merchantId: id, userId, role: "OWNER", branchId: null, active: true, createdAt: now });
        const [m] = await repo.select("merchants", { id });
        await auditManagement(repo, actor, id, "CREATED", null, now);
        return profileDto(m, "OWNER");
      });
    },
    async saveProfile(actor: MerchantActor, raw: unknown) {
      const input = merchantProfileInput.parse(raw);
      return store.transaction(async repo => {
        const access = await management(repo, actor, input.merchantId); const { merchantId, ...values } = input;
        // Material profile changes after submission/approval require fresh administrator review, without rewriting old redemptions.
        const material = ["name", "type", "taxId", "contactEmail", "website"] as const;
        const needsReview = ["ACTIVE", "PENDING"].includes(access.merchant.status) && material.some(k => values[k] !== access.merchant[k]);
        await repo.update("merchants", { id: merchantId }, { ...values, updatedAt: clock(), ...(needsReview ? { status: "DRAFT" as const, fundingApproved: false } : {}) });
        const [m] = await repo.select("merchants", { id: merchantId }); return profileDto(m, access.role!);
      });
    },
    async saveBranch(actor: MerchantActor, input: { merchantId: number; id?: number; name: string; city: string; address: string; stationId: number | null; active: boolean }) {
      return store.transaction(async repo => {
        const access = await management(repo, actor, input.merchantId); checkBranchScope(access.branchId, input.id ?? null);
        if (input.stationId !== null) {
          const [station] = await repo.select("chargingStations", { id: input.stationId });
          if (!station) throw new TRPCError({ code: "BAD_REQUEST", message: "Estación no encontrada" });
          // A station link is reviewed metadata, never grants charging/tenant permissions.
        }
        const { id, merchantId, ...value } = input;
        if (id) { await validBranch(repo, merchantId, id, false); await repo.update("merchantBranches", { id, merchantId }, value); }
        const branchId = id ?? await repo.insert("merchantBranches", { merchantId, ...value });
        const [branch] = await repo.select("merchantBranches", { id: branchId, merchantId }); return branch;
      });
    },
    async saveBenefit(actor: MerchantActor, raw: unknown) {
      const input = benefitInput.parse(raw);
      return store.transaction(async repo => {
        const access = await management(repo, actor, input.merchantId); checkBranchScope(access.branchId, input.branchId); await validBranch(repo, input.merchantId, input.branchId);
        const { id, ...value } = input;
        if (id) {
          const [existing] = await repo.select("merchantBenefits", { id, merchantId: input.merchantId });
          if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Beneficio no encontrado" }); checkBranchScope(access.branchId, existing.branchId);
          await repo.lock("merchantBenefits", id);
          const holds = await repo.select("merchantPointHolds", { benefitId: id, expiresAt: { op: "gt", value: clock() } });
          if (input.stock !== null && input.stock < holds.length) throw new TRPCError({ code: "CONFLICT", message: "El stock no puede quedar por debajo de las reservas" });
          await repo.update("merchantBenefits", { id, merchantId: input.merchantId }, value);
        }
        const benefitId = id ?? await repo.insert("merchantBenefits", value);
        const [b] = await repo.select("merchantBenefits", { id: benefitId }); return benefitDto(b, access.merchant);
      });
    },
    async addMember(actor: MerchantActor, input: { merchantId: number; email: string; role: Exclude<MerchantRole, "OWNER">; branchId: number | null }) {
      return store.transaction(async repo => {
        await management(repo, actor, input.merchantId, ["OWNER"]); await validBranch(repo, input.merchantId, input.branchId);
        const matches = await repo.select("users", { email: input.email });
        if (matches.length !== 1 || !matches[0].isActive) throw new TRPCError({ code: "BAD_REQUEST", message: "El integrante debe tener una cuenta activa con ese correo. No se enviará una invitación" });
        const target = matches[0];
        const [old] = await repo.select("merchantMemberships", { merchantId: input.merchantId, userId: target.id });
        if (old) throw new TRPCError({ code: "CONFLICT", message: "El usuario ya pertenece al equipo; edita su membresía" });
        const id = await repo.insert("merchantMemberships", { merchantId: input.merchantId, userId: target.id, role: input.role, branchId: input.branchId, active: true, createdAt: clock() });
        await auditManagement(repo, actor, input.merchantId, "MEMBER_ADDED", `member:${id}`, clock());
        return { id, userId: target.id, name: target.name ?? "", email: target.email ?? "", role: input.role, branchId: input.branchId, active: true };
      });
    },
    async updateMember(actor: MerchantActor, input: { merchantId: number; memberId: number; role: Exclude<MerchantRole, "OWNER">; branchId: number | null; active: boolean }) {
      return store.transaction(async repo => {
        await management(repo, actor, input.merchantId, ["OWNER"]); await validBranch(repo, input.merchantId, input.branchId);
        const [member] = await repo.select("merchantMemberships", { id: input.memberId, merchantId: input.merchantId });
        if (!member) throw new TRPCError({ code: "NOT_FOUND", message: "Integrante no encontrado" });
        if (member.role === "OWNER" || member.userId === requireUser(actor)) throw new TRPCError({ code: "FORBIDDEN", message: "No se puede cambiar al propietario ni modificar tu propia membresía" });
        await repo.update("merchantMemberships", { id: member.id }, { role: input.role, branchId: input.branchId, active: input.active });
        const [user] = await repo.select("users", { id: member.userId });
        await auditManagement(repo, actor, input.merchantId, "MEMBER_UPDATED", `member:${member.id}`, clock());
        return { ...member, role: input.role, branchId: input.branchId, active: input.active, name: user?.name ?? "", email: user?.email ?? "" };
      });
    },
    async requestActivation(actor: MerchantActor, input: { merchantId: number }) {
      return store.transaction(async repo => {
        const { merchant } = await management(repo, actor, input.merchantId, ["OWNER"]);
        if (merchant.status === "ACTIVE" || merchant.status === "SUSPENDED") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Este estado requiere revisión administrativa" });
        await activationComplete(repo, merchant);
        await repo.update("merchants", { id: merchant.id }, { status: "PENDING", updatedAt: clock() }); await auditManagement(repo, actor, merchant.id, "ACTIVATION_REQUESTED", null, clock()); return { success: true };
      });
    },
    async adminList(actor: MerchantActor) { requireAdmin(actor); return store.transaction(async repo => (await repo.select("merchants", {}, { orderBy: "createdAt", descending: true })).map(m => profileDto(m, "OWNER"))); },
    async adminReview(actor: MerchantActor, input: { merchantId: number; status: "ACTIVE" | "SUSPENDED" | "DRAFT"; reviewNote: string; fundingApproved: boolean }) {
      requireAdmin(actor);
      return store.transaction(async repo => {
        await repo.lock("merchants", input.merchantId); const [merchant] = await repo.select("merchants", { id: input.merchantId });
        if (input.status === "ACTIVE") { if (!["PENDING", "ACTIVE", "SUSPENDED"].includes(merchant.status)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "El comercio debe solicitar activación primero" }); await activationComplete(repo, merchant); }
        await repo.update("merchants", { id: input.merchantId }, { status: input.status, reviewNote: input.reviewNote, fundingApproved: input.fundingApproved && input.status === "ACTIVE", reviewedBy: requireUser(actor), updatedAt: clock() });
        await auditManagement(repo, actor, input.merchantId, `ADMIN_${input.status}`, `${input.reviewNote}; financiación EVGreen: ${input.fundingApproved}`, clock()); return { success: true };
      });
    },
    async getDashboard(actor: MerchantActor, input: { merchantId: number }): Promise<MerchantDashboard> {
      return store.transaction(async repo => {
        const access = await merchantAccess(repo, actor, input.merchantId, ["OWNER", "MANAGER", "CASHIER", "INTEGRATOR"]);
        const branches = (await repo.select("merchantBranches", { merchantId: input.merchantId })).filter(b => access.branchId === null || b.id === access.branchId);
        const benefits = (await repo.select("merchantBenefits", { merchantId: input.merchantId })).filter(b => access.branchId === null || b.branchId === access.branchId).map(b => benefitDto(b, access.merchant));
        const redemptions = access.role === "INTEGRATOR" ? [] : (await repo.select("merchantRedemptions", { merchantId: input.merchantId }, { orderBy: "createdAt", descending: true, limit: 100 })).filter(r => access.branchId === null || r.branchId === access.branchId).map(redemptionDto);
        const members: MerchantDashboard["members"] = [];
        if (access.role === "OWNER" || access.role === "MANAGER") for (const member of await repo.select("merchantMemberships", { merchantId: input.merchantId })) {
          if (access.branchId !== null && member.branchId !== access.branchId) continue;
          const [u] = await repo.select("users", { id: member.userId }); members.push({ id: member.id, userId: member.userId, name: u?.name ?? "", email: u?.email ?? "", role: member.role, branchId: member.branchId, active: member.active });
        }
        const all = access.role === "OWNER" || access.role === "MANAGER" ? (await repo.select("merchantRedemptions", { merchantId: input.merchantId, status: "APPLIED" })).filter(r => access.branchId === null || r.branchId === access.branchId) : [];
        const profile = visibleProfile(access.merchant, access.role!);
        return { merchant: profile, branches, benefits, members, redemptions, stats: { appliedCount: all.length, pointsRedeemed: all.reduce((sum, r) => sum + r.snapshot.points, 0), valueCop: all.reduce((sum, r) => sum + r.snapshot.valueCop, 0) } };
      });
    },
  };
}
