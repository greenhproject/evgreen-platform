import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import * as merchantSchema from "../../drizzle/merchant-rewards-schema";
import { users, loyaltyPoints, loyaltyConfig, loyaltyRedemptions, wallets, walletTransactions, chargingStations } from "../../drizzle/schema";
export const rewardTables = { ...merchantSchema, users, loyaltyPoints, loyaltyConfig, loyaltyRedemptions, wallets, walletTransactions, chargingStations };
export type TableName = keyof typeof rewardTables;
export type Row<K extends TableName> = (typeof rewardTables)[K]["$inferSelect"];
export type Filter = Record<string, unknown | { op: "gt" | "gte" | "lt" | "lte" | "in"; value: unknown }>;
export interface RewardRepository {
  readonly tx: unknown;
  select<K extends TableName>(table: K, filter?: Filter, options?: { limit?: number; orderBy?: string; descending?: boolean }): Promise<Row<K>[]>;
  insert<K extends TableName>(table: K, value: (typeof rewardTables)[K]["$inferInsert"]): Promise<number>;
  update<K extends TableName>(table: K, filter: Filter, value: Partial<Row<K>>): Promise<void>;
  delete(table: TableName, filter: Filter): Promise<void>;
  lock(table: "users" | "merchants" | "merchantBenefits" | "merchantRedemptions" | "wallets", id: number | string): Promise<void>;
  /** Append event in the same DB transaction, not after commit. */
  event(event: MerchantEvent): Promise<void>;
  integrationReady(merchantId: number): Promise<boolean>;
  incrementWallet(walletId: number, amountCop: number): Promise<void>;
}
export type MerchantEvent = { merchantId: number; type: "redemption.applied" | "redemption.reversed" | "redemption.cancelled"; redemptionId: string; orderReference: string; occurredAt: number; payload: { id: string; status: string; points: number; valueCop: number; benefitId: number; branchId: number | null } };
export interface RewardStore { transaction<T>(work: (repo: RewardRepository) => Promise<T>): Promise<T> }
function condition(table: any, filters: Filter = {}) {
  return and(...Object.entries(filters).map(([name, value]) => {
    const col = table[name];
    if (!col) throw new Error("Unknown reward filter");
    if (value === null) return isNull(col);
    if (value && typeof value === "object" && "op" in value) {
      const { op, value: val } = value as { op: string; value: any };
      switch (op) { case "gt": return gt(col, val); case "gte": return gte(col, val); case "lt": return lt(col, val); case "lte": return lte(col, val); case "in": return inArray(col, val); }
      throw new Error("Unknown reward operator");
    }
    return eq(col, value as any);
  }));
}
class DrizzleRewardRepository implements RewardRepository {
  constructor(readonly tx: any) {}
  async select<K extends TableName>(name: K, filter?: Filter, options: { limit?: number; orderBy?: string; descending?: boolean } = {}): Promise<Row<K>[]> {
    const table: any = rewardTables[name];
    let query = this.tx.select().from(table).where(condition(table, filter)).$dynamic();
    if (options.orderBy) query = query.orderBy(options.descending ? desc(table[options.orderBy]) : asc(table[options.orderBy]));
    if (options.limit !== undefined) query = query.limit(options.limit);
    return query;
  }
  async insert<K extends TableName>(name: K, value: (typeof rewardTables)[K]["$inferInsert"]): Promise<number> {
    const [result] = await this.tx.insert(rewardTables[name]).values(value);
    return Number(result.insertId ?? 0);
  }
  async update<K extends TableName>(name: K, filter: Filter, value: Partial<Row<K>>) { await this.tx.update(rewardTables[name]).set(value).where(condition(rewardTables[name], filter)); }
  async delete(name: TableName, filter: Filter) { await this.tx.delete(rewardTables[name]).where(condition(rewardTables[name], filter)); }
  async lock(name: "users" | "merchants" | "merchantBenefits" | "merchantRedemptions" | "wallets", id: number | string) {
    const table: any = rewardTables[name];
    const rows = await this.tx.select({ id: table.id }).from(table).where(eq(table.id, id)).for("update");
    if (!rows.length) throw new TRPCError({ code: "NOT_FOUND", message: "Registro no encontrado" });
  }
  async event(event: MerchantEvent) {
    const { enqueueMerchantEvent } = await import("./integration-events");
    await enqueueMerchantEvent(this.tx, event);
  }
  async incrementWallet(walletId: number, amountCop: number) {
    await this.tx.execute(sql`UPDATE wallets SET balance = balance + ${amountCop} WHERE id = ${walletId}`);
  }
  async integrationReady(merchantId: number) {
    const { getMerchantIntegrationReadiness } = await import("./integration-service");
    return getMerchantIntegrationReadiness(this.tx, merchantId);
  }
}
type RewardDatabase = NonNullable<Awaited<ReturnType<typeof getDb>>>;
export const REWARDS_TRANSACTION_CONFIG = { isolationLevel: "read committed", accessMode: "read write" } as const;
export function createDrizzleRewardStore(database: () => Promise<RewardDatabase | null>): RewardStore { return {
  async transaction<T>(work: (repo: RewardRepository) => Promise<T>): Promise<T> {
    const db = await database();
    if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Servicio de recompensas temporalmente no disponible" });
    for (let attempt = 0; ; attempt++) {
      // Plain reads after waiting on user/merchant locks must see the committed predecessor;
      // REPEATABLE READ would retain the initial authorization/idempotency snapshot.
      try { return await db.transaction(tx => work(new DrizzleRewardRepository(tx)), REWARDS_TRANSACTION_CONFIG); }
      catch (error) {
        if (error instanceof TRPCError) throw error;
        const code = (error as { code?: string; cause?: { code?: string } })?.cause?.code ?? (error as { code?: string })?.code;
        if ((code === "ER_LOCK_DEADLOCK" || code === "ER_LOCK_WAIT_TIMEOUT") && attempt < 2) continue;
        if (code === "ER_DUP_ENTRY") throw new TRPCError({ code: "CONFLICT", message: "La operación ya existe; utiliza su misma clave de idempotencia" });
        // Do not return SQL, values, tokens, customer codes or DB driver messages.
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "No fue posible completar la operación de recompensas" });
      }
    }
  },
}; }
export const productionRewardStore = createDrizzleRewardStore(() => getDb());
