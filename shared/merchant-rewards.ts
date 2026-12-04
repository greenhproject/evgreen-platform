import { z } from "zod";

export const merchantTypes = ["PHYSICAL", "VIRTUAL", "BOTH"] as const;
export const merchantRoles = ["OWNER", "MANAGER", "CASHIER", "INTEGRATOR"] as const;
export const merchantStatuses = ["DRAFT", "PENDING", "ACTIVE", "SUSPENDED"] as const;
export const redemptionStatuses = ["REQUESTED", "RESERVED", "APPLIED", "CANCELLED", "EXPIRED", "REVERSED"] as const;
export const integrationTestKinds = ["AUTH", "REDEEM", "CANCEL", "DUPLICATE", "WEBHOOK"] as const;
export type MerchantRole = typeof merchantRoles[number];
export type MerchantEnvironment = "TEST" | "LIVE";
export const merchantProfileInput = z.object({
  merchantId: z.number().int().positive(),
  name: z.string().trim().min(2).max(120),
  type: z.enum(merchantTypes),
  taxId: z.string().trim().min(3).max(40),
  contactEmail: z.string().email().max(254),
  phone: z.string().trim().max(30).default(""),
  city: z.string().trim().max(100).default(""),
  address: z.string().trim().max(240).default(""),
  website: z.union([z.string().url().max(400), z.literal("")]).default(""),
  wizardStep: z.number().int().min(1).max(6).default(2),
});
export const benefitInput = z.object({
  merchantId: z.number().int().positive(), id: z.number().int().positive().optional(),
  branchId: z.number().int().positive().nullable().default(null),
  title: z.string().trim().min(2).max(120), description: z.string().trim().max(800).default(""),
  type: z.enum(["PRODUCT", "DISCOUNT", "MIXED"]), points: z.number().int().min(1).max(1000000),
  valueCop: z.number().int().min(0).max(100000000), minPurchaseCop: z.number().int().min(0).max(100000000).default(0),
  stock: z.number().int().min(0).max(1000000).nullable().default(null),
  perUserLimit: z.number().int().min(1).max(10000).default(10),
  startsAt: z.number().int().positive().nullable().default(null), endsAt: z.number().int().positive().nullable().default(null),
  active: z.boolean().default(true), funding: z.enum(["MERCHANT", "EVGREEN"]).default("MERCHANT"),
}).refine(v => !v.startsAt || !v.endsAt || v.startsAt < v.endsAt, { message: "La fecha final debe ser posterior a la inicial", path: ["endsAt"] });
export const redemptionRequestInput = z.object({
  merchantId: z.number().int().positive(), benefitId: z.number().int().positive(), branchId: z.number().int().positive().nullable().default(null),
  customerCode: z.string().trim().min(5).max(100), purchaseCop: z.number().int().min(0).max(100000000),
  orderReference: z.string().trim().min(1).max(100), idempotencyKey: z.string().trim().min(8).max(100),
});
export type MerchantProfile = {
  id: number; name: string; type: typeof merchantTypes[number]; status: typeof merchantStatuses[number];
  taxId: string; contactEmail: string; phone: string; city: string; address: string; website: string;
  wizardStep: number; role: MerchantRole; reviewNote: string | null; createdAt: number;
};
export type MerchantBranch = { id: number; merchantId: number; name: string; city: string; address: string; stationId: number | null; active: boolean };
export type MerchantBenefit = {
  id: number; merchantId: number; merchantName: string; branchId: number | null; title: string; description: string;
  type: "PRODUCT" | "DISCOUNT" | "MIXED"; points: number; valueCop: number; minPurchaseCop: number;
  stock: number | null; perUserLimit: number; startsAt: number | null; endsAt: number | null;
  active: boolean; funding: "MERCHANT" | "EVGREEN"; fundingApproved: boolean;
};
export type MerchantRedemption = {
  id: string; merchantId: number; merchantName: string; branchId: number | null; benefitId: number;
  benefitTitle: string; memberCode: string; points: number; valueCop: number; purchaseCop: number;
  orderReference: string; status: typeof redemptionStatuses[number]; expiresAt: number; createdAt: number;
  appliedAt: number | null; reason: string | null;
};
export type MerchantDashboard = {
  merchant: MerchantProfile; branches: MerchantBranch[]; benefits: MerchantBenefit[];
  members: { id: number; userId: number; name: string; email: string; role: MerchantRole; branchId: number | null; active: boolean }[];
  redemptions: MerchantRedemption[]; stats: { appliedCount: number; pointsRedeemed: number; valueCop: number };
};
export type IntegrationTestResult = { kind: typeof integrationTestKinds[number]; success: boolean; detail: string; testedAt: number; runId: string };
export const MERCHANT_API_BASE = "/api/merchant-rewards/v1";
export const MERCHANT_WIZARD_STEPS = ["Tipo de tienda", "Datos y sucursales", "Primer beneficio", "Condiciones", "Equipo e integración", "Probar y activar"];
export const MERCHANT_STATUS_LABELS = { DRAFT: "Borrador", PENDING: "Pendiente de aprobación", ACTIVE: "Activo", SUSPENDED: "Suspendido" };
export const MERCHANT_ROLE_LABELS = { OWNER: "Propietario", MANAGER: "Administrador de tienda", CASHIER: "Cajero", INTEGRATOR: "Integrador" };
export const REDEMPTION_STATUS_LABELS = { REQUESTED: "Esperando autorización", RESERVED: "Puntos reservados", APPLIED: "Canje confirmado", CANCELLED: "Cancelado", EXPIRED: "Vencido", REVERSED: "Reversado" };
