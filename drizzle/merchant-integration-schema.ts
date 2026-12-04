import { bigint, boolean, index, int, json, mysqlEnum, mysqlTable, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import type { IntegrationTestResult, MerchantEnvironment } from "../shared/merchant-rewards";

const ms = (name: string) => bigint(name, { mode: "number" });
export const merchantIntegrationSettings = mysqlTable("merchant_integration_settings", {
  merchantId: int("merchant_id").primaryKey(),
  webhookUrl: varchar("webhook_url", { length: 400 }).notNull().default(""),
  webhookSecretEncrypted: text("webhook_secret_encrypted"),
  webhookVersion: varchar("webhook_version", { length: 36 }),
  webhookVerifiedAt: ms("webhook_verified_at"),
  lastWebhookTestAt: ms("last_webhook_test_at"),
  updatedAt: ms("updated_at").notNull(),
});
export const merchantIntegrationKeys = mysqlTable("merchant_integration_keys", {
  id: varchar("id", { length: 36 }).primaryKey(), merchantId: int("merchant_id").notNull(),
  name: varchar("name", { length: 80 }).notNull(), environment: mysqlEnum("environment", ["TEST", "LIVE"]).notNull(),
  prefix: varchar("prefix", { length: 24 }).notNull(), keyHash: varchar("key_hash", { length: 64 }).notNull(),
  scopes: json("scopes").$type<string[]>().notNull(), active: boolean("active").notNull().default(true),
  diagnostic: boolean("diagnostic").notNull().default(false),
  expiresAt: ms("expires_at").notNull(), lastUsedAt: ms("last_used_at"), createdAt: ms("created_at").notNull(),
}, t => [uniqueIndex("merchant_integration_key_hash").on(t.keyHash), index("merchant_integration_keys_merchant").on(t.merchantId)]);
export const merchantIntegrationRates = mysqlTable("merchant_integration_rates", {
  id: varchar("id", { length: 100 }).primaryKey(), count: int("count").notNull(), expiresAt: ms("expires_at").notNull(),
}, t => [index("merchant_integration_rates_expiry").on(t.expiresAt)]);
export const merchantIntegrationTests = mysqlTable("merchant_integration_tests", {
  id: varchar("id", { length: 36 }).primaryKey(), merchantId: int("merchant_id").notNull(),
  kind: mysqlEnum("kind", ["AUTH", "REDEEM", "CANCEL", "DUPLICATE", "WEBHOOK"]).notNull(),
  success: boolean("success").notNull(), detail: varchar("detail", { length: 600 }).notNull(), testedAt: ms("tested_at").notNull(),
  configVersion: varchar("config_version", { length: 80 }).notNull(),
}, t => [index("merchant_integration_tests_latest").on(t.merchantId, t.kind, t.testedAt)]);
export type IntegrationTestRow = typeof merchantIntegrationTests.$inferSelect;
export const integrationTestDTO = (r: IntegrationTestRow): IntegrationTestResult => ({ kind: r.kind, success: r.success, detail: r.detail, testedAt: r.testedAt, runId: r.id });

export type SandboxRedemption = {
  id: string; merchantId: number; environment: MerchantEnvironment; benefitId: number; customerCode: "DEMO";
  purchaseCop: number; orderReference: string; points: number; valueCop: number;
  status: "REQUESTED" | "RESERVED" | "APPLIED" | "CANCELLED" | "EXPIRED" | "REVERSED";
  expiresAt: number; createdAt: number; appliedAt: number | null; reason: string | null;
};
export type SandboxState = {
  balance: number; reserved: number; stock: number;
  redemptions: SandboxRedemption[];
  operations: Record<string, { hash: string; result: SandboxRedemption }>;
};
/** Strictly separate TEST aggregate; never references users/loyalty ledger. Merchant + key locks make TEST serializable. */
export const merchantIntegrationSandbox = mysqlTable("merchant_integration_sandbox", {
  id: varchar("id", { length: 80 }).primaryKey(), merchantId: int("merchant_id").notNull(), keyId: varchar("key_id", { length: 36 }).notNull(),
  state: json("state").$type<SandboxState>().notNull(), expiresAt: ms("expires_at").notNull(),
}, t => [index("merchant_integration_sandbox_expiry").on(t.expiresAt)]);
export const merchantIntegrationOutbox = mysqlTable("merchant_integration_outbox", {
  id: varchar("id", { length: 36 }).primaryKey(), merchantId: int("merchant_id").notNull(),
  type: varchar("type", { length: 50 }).notNull(), body: text("body").notNull(),
  webhookUrl: varchar("webhook_url", { length: 400 }).notNull(), secretEncrypted: text("secret_encrypted").notNull(),
  status: mysqlEnum("status", ["PENDING", "DELIVERED", "DEAD"]).notNull().default("PENDING"),
  attempts: int("attempts").notNull().default(0), nextAttemptAt: ms("next_attempt_at").notNull(),
  leaseId: varchar("lease_id", { length: 36 }), leaseUntil: ms("lease_until"),
  createdAt: ms("created_at").notNull(), expiresAt: ms("expires_at").notNull(), deliveredAt: ms("delivered_at"),
  lastError: varchar("last_error", { length: 100 }),
}, t => [index("merchant_integration_outbox_due").on(t.status, t.nextAttemptAt), index("merchant_integration_outbox_expiry").on(t.expiresAt)]);

/** Parent-owned Heartbeat configuration. Callback matches authenticated taskUid, never request payload. */
export const merchantRewardsAutomation = mysqlTable("merchant_rewards_automation", {
  id: int("id").primaryKey(), scheduleCronTaskUid: varchar("schedule_cron_task_uid", { length: 65 }).unique(),
});
