import { bigint, boolean, index, int, json, mysqlEnum, mysqlTable, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import { merchantRoles, merchantStatuses, merchantTypes, redemptionStatuses } from "../shared/merchant-rewards";
const ms = (name: string) => bigint(name, { mode: "number" });

export const merchants = mysqlTable("merchants", {
  id: int("id").autoincrement().primaryKey(), name: varchar("name", { length: 120 }).notNull(),
  type: mysqlEnum("type", merchantTypes).notNull(), status: mysqlEnum("status", merchantStatuses).default("DRAFT").notNull(),
  taxId: varchar("tax_id", { length: 40 }).default("").notNull(), contactEmail: varchar("contact_email", { length: 254 }).default("").notNull(),
  phone: varchar("phone", { length: 30 }).default("").notNull(), city: varchar("city", { length: 100 }).default("").notNull(),
  address: varchar("address", { length: 240 }).default("").notNull(), website: varchar("website", { length: 400 }).default("").notNull(),
  wizardStep: int("wizard_step").default(1).notNull(), reviewNote: text("review_note"), fundingApproved: boolean("funding_approved").default(false).notNull(),
  createdAt: ms("created_at").notNull(), updatedAt: ms("updated_at").notNull(), reviewedBy: int("reviewed_by"),
});
export const merchantMemberships = mysqlTable("merchant_memberships", {
  id: int("id").autoincrement().primaryKey(), merchantId: int("merchant_id").notNull(), userId: int("user_id").notNull(),
  role: mysqlEnum("role", merchantRoles).notNull(), branchId: int("branch_id"), active: boolean("active").default(true).notNull(), createdAt: ms("created_at").notNull(),
}, t => [uniqueIndex("ux_merchant_member").on(t.merchantId, t.userId), index("ix_merchant_member_user").on(t.userId)]);
export const merchantBranches = mysqlTable("merchant_branches", {
  id: int("id").autoincrement().primaryKey(), merchantId: int("merchant_id").notNull(), name: varchar("name", { length: 120 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(), address: varchar("address", { length: 240 }).notNull(), stationId: int("station_id"), active: boolean("active").notNull(),
}, t => [index("ix_merchant_branch_tenant").on(t.merchantId)]);
export const merchantBenefits = mysqlTable("merchant_benefits", {
  id: int("id").autoincrement().primaryKey(), merchantId: int("merchant_id").notNull(), branchId: int("branch_id"),
  title: varchar("title", { length: 120 }).notNull(), description: text("description").notNull(), type: mysqlEnum("type", ["PRODUCT", "DISCOUNT", "MIXED"]).notNull(),
  points: int("points").notNull(), valueCop: int("value_cop").notNull(), minPurchaseCop: int("min_purchase_cop").notNull(), stock: int("stock"),
  perUserLimit: int("per_user_limit").notNull(), startsAt: ms("starts_at"), endsAt: ms("ends_at"), active: boolean("active").notNull(),
  funding: mysqlEnum("funding", ["MERCHANT", "EVGREEN"]).notNull(),
}, t => [index("ix_merchant_benefit_tenant").on(t.merchantId)]);
export const merchantMemberCards = mysqlTable("merchant_member_cards", {
  userId: int("user_id").primaryKey(), memberCode: varchar("member_code", { length: 40 }).notNull(), createdAt: ms("created_at").notNull(),
}, t => [uniqueIndex("ux_merchant_member_code").on(t.memberCode)]);
export const merchantCustomerCodes = mysqlTable("merchant_customer_codes", {
  id: varchar("id", { length: 36 }).primaryKey(), userId: int("user_id").notNull(), codeHash: varchar("code_hash", { length: 64 }).notNull(), expiresAt: ms("expires_at").notNull(),
}, t => [uniqueIndex("ux_merchant_customer_hash").on(t.codeHash), index("ix_merchant_customer_expiry").on(t.expiresAt), index("ix_merchant_customer_user").on(t.userId)]);
export type BenefitSnapshot = { title: string; points: number; valueCop: number; minPurchaseCop: number; perUserLimit: number; funding: "MERCHANT" | "EVGREEN"; type: "PRODUCT" | "DISCOUNT" | "MIXED" };
export const merchantRedemptions = mysqlTable("merchant_redemptions", {
  id: varchar("id", { length: 36 }).primaryKey(), merchantId: int("merchant_id").notNull(), merchantName: varchar("merchant_name", { length: 120 }).notNull(),
  userId: int("user_id").notNull(), memberCode: varchar("member_code", { length: 40 }).notNull(), benefitId: int("benefit_id").notNull(), branchId: int("branch_id"),
  snapshot: json("snapshot").$type<BenefitSnapshot>().notNull(), purchaseCop: int("purchase_cop").notNull(), orderReference: varchar("order_reference", { length: 100 }).notNull(),
  // NULL only when cancelled/expired/reversed: unique constraint allows a new attempt for the same order, never two live operations.
  activeOrderReference: varchar("active_order_reference", { length: 100 }),
  status: mysqlEnum("status", redemptionStatuses).notNull(), expiresAt: ms("expires_at").notNull(), createdAt: ms("created_at").notNull(), appliedAt: ms("applied_at"),
  stockDebited: boolean("stock_debited").default(false).notNull(),
  reason: varchar("reason", { length: 300 }), receiptId: varchar("receipt_id", { length: 36 }),
}, t => [uniqueIndex("ux_merchant_active_order").on(t.merchantId, t.activeOrderReference), index("ix_merchant_redemption_user").on(t.userId), index("ix_merchant_redemption_expiry").on(t.status, t.expiresAt), index("ix_merchant_redemption_benefit").on(t.benefitId)]);
export const merchantPointHolds = mysqlTable("merchant_point_holds", {
  redemptionId: varchar("redemption_id", { length: 36 }).primaryKey(), userId: int("user_id").notNull(), merchantId: int("merchant_id").notNull(), benefitId: int("benefit_id").notNull(),
  points: int("points").notNull(), expiresAt: ms("expires_at").notNull(),
}, t => [index("ix_merchant_hold_user").on(t.userId, t.expiresAt), index("ix_merchant_hold_benefit").on(t.benefitId, t.expiresAt)]);
export const merchantOperationKeys = mysqlTable("merchant_operation_keys", {
  id: varchar("id", { length: 36 }).primaryKey(), merchantId: int("merchant_id").notNull(), operation: varchar("operation", { length: 30 }).notNull(),
  key: varchar("idempotency_key", { length: 100 }).notNull(), payloadHash: varchar("payload_hash", { length: 64 }).notNull(), redemptionId: varchar("redemption_id", { length: 36 }).notNull(),
  response: json("response").$type<import("../shared/merchant-rewards").MerchantRedemption>().notNull(), createdAt: ms("created_at").notNull(),
}, t => [uniqueIndex("ux_merchant_operation_key").on(t.merchantId, t.operation, t.key)]);
export const merchantRewardAudit = mysqlTable("merchant_reward_audit", {
  id: varchar("id", { length: 36 }).primaryKey(), merchantId: int("merchant_id").notNull(), redemptionId: varchar("redemption_id", { length: 36 }),
  action: varchar("action", { length: 40 }).notNull(), actor: varchar("actor", { length: 80 }).notNull(), reason: varchar("reason", { length: 300 }), createdAt: ms("created_at").notNull(),
}, t => [index("ix_merchant_audit_tenant").on(t.merchantId, t.createdAt)]);
export const merchantFundingLedger = mysqlTable("merchant_funding_ledger", {
  id: varchar("id", { length: 36 }).primaryKey(), merchantId: int("merchant_id").notNull(), redemptionId: varchar("redemption_id", { length: 36 }).notNull(),
  operation: mysqlEnum("operation", ["APPLIED", "REVERSED"]).notNull(), funding: mysqlEnum("funding", ["MERCHANT", "EVGREEN"]).notNull(),
  valueCop: int("value_cop").notNull(), createdAt: ms("created_at").notNull(),
}, t => [uniqueIndex("ux_merchant_funding_operation").on(t.redemptionId, t.operation), index("ix_merchant_funding_tenant").on(t.merchantId)]);
// New isolated idempotency table: never add unique constraints to historical loyalty_points.
export const loyaltyOperationKeys = mysqlTable("loyalty_operation_keys", {
  id: varchar("id", { length: 36 }).primaryKey(), userId: int("user_id").notNull(), operation: varchar("operation", { length: 30 }).notNull(),
  key: varchar("idempotency_key", { length: 100 }).notNull(), payloadHash: varchar("payload_hash", { length: 64 }).notNull(), response: json("response").$type<Record<string, unknown>>().notNull(), createdAt: ms("created_at").notNull(),
}, t => [uniqueIndex("ux_loyalty_operation_key").on(t.userId, t.operation, t.key)]);
