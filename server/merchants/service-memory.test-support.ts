import { rewardTables, type RewardStore, type RewardRepository, type TableName, type Filter, type Row, type MerchantEvent } from "./service-repository";
export class StrictMemoryRewardStore implements RewardStore {
  rows: Record<TableName, any[]> = Object.fromEntries(Object.keys(rewardTables).map(k => [k, []])) as any;
  events: MerchantEvent[] = [];
  lockHistory: string[][] = [];
  failTable: TableName | null = null;
  ready = false;
  private queue: Promise<void> = Promise.resolve();
  seed(table: TableName, ...rows: any[]) { this.rows[table].push(...structuredClone(rows)); }
  private matches(row: any, filter: Filter = {}) {
    return Object.entries(filter).every(([k, v]) => {
      if (v && typeof v === "object" && "op" in v) { const value = (v as any).value; switch ((v as any).op) { case "gt": return row[k] > value; case "gte": return row[k] >= value; case "lt": return row[k] < value; case "lte": return row[k] <= value; case "in": return value.includes(row[k]); default: throw new Error("Unknown memory operator"); } }
      return row[k] === v;
    });
  }
  async transaction<T>(work: (repo: RewardRepository) => Promise<T>): Promise<T> {
    const previous = this.queue; let release!: () => void;
    this.queue = new Promise<void>(r => { release = r; }); await previous;
    const backup = structuredClone(this.rows), oldEvents = structuredClone(this.events), locks: string[] = [];
    const unique: Partial<Record<TableName, string[][]>> = {
      merchantMemberships: [["merchantId", "userId"]], merchantMemberCards: [["userId"], ["memberCode"]], merchantCustomerCodes: [["id"], ["codeHash"]], merchantPointHolds: [["redemptionId"]],
      merchantRedemptions: [["id"], ["merchantId", "activeOrderReference"]], merchantOperationKeys: [["id"], ["merchantId", "operation", "key"]], merchantFundingLedger: [["redemptionId", "operation"]], loyaltyOperationKeys: [["userId", "operation", "key"]],
    };
    const enforce = (table: TableName, value: any) => {
      if (["loyaltyPoints", "merchantPointHolds", "wallets", "walletTransactions", "loyaltyRedemptions"].includes(table) && value.userId && !locks.includes(`users:${value.userId}`)) throw new Error("Missing common user lock");
      if (["merchantRedemptions", "merchantOperationKeys", "merchantFundingLedger"].includes(table) && value.merchantId && !locks.includes(`merchants:${value.merchantId}`)) throw new Error("Missing merchant lock");
    };
    const repo: RewardRepository = {
      tx: null,
      select: async (table, filter, options = {}) => {
        let rows = this.rows[table].filter(r => this.matches(r, filter));
        if (options.orderBy) rows = [...rows].sort((a, b) => (a[options.orderBy!] < b[options.orderBy!] ? -1 : a[options.orderBy!] > b[options.orderBy!] ? 1 : 0) * (options.descending ? -1 : 1));
        if (options.limit !== undefined) rows = rows.slice(0, options.limit);
        return structuredClone(rows);
      },
      insert: async (table, input) => {
        if (this.failTable === table) throw new Error(`Injected storage failure: ${table}`);
        const value: any = structuredClone(input);
        enforce(table, value);
        if (value.id === undefined && !["merchantMemberCards", "merchantPointHolds"].includes(table)) value.id = Math.max(0, ...this.rows[table].map(r => Number(r.id) || 0)) + 1;
        if (table === "merchants") Object.assign(value, { taxId: "", contactEmail: "", phone: "", city: "", address: "", website: "", wizardStep: 1, reviewNote: null, fundingApproved: false, reviewedBy: null }, input);
        for (const cols of unique[table] ?? []) if (cols.every(k => value[k] !== null && value[k] !== undefined) && this.rows[table].some(row => cols.every(k => row[k] === value[k]))) throw new Error(`Unique constraint: ${table}:${cols.join(",")}`);
        this.rows[table].push(value); return Number(value.id) || 0;
      },
      update: async (table, filter, input) => {
        if (this.failTable === table) throw new Error(`Injected storage failure: ${table}`);
        for (const row of this.rows[table].filter(r => this.matches(r, filter))) { enforce(table, { ...row, ...input }); Object.assign(row, structuredClone(input)); }
      },
      delete: async (table, filter) => {
        for (const row of this.rows[table].filter(r => this.matches(r, filter))) enforce(table, row);
        this.rows[table] = this.rows[table].filter(r => !this.matches(r, filter));
      },
      lock: async (table, id) => {
        if (!this.rows[table].some(r => r.id === id)) throw new Error(`Lock missing row: ${table}:${id}`);
        if (table === "users" && locks.some(l => l.startsWith("merchants:") || l.startsWith("merchantBenefits:"))) throw new Error("Lock order inversion");
        if (table === "wallets" && !locks.some(l => l.startsWith("users:"))) throw new Error("Wallet lock before user");
        locks.push(`${table}:${id}`);
      },
      event: async event => { if (!locks.includes(`merchants:${event.merchantId}`)) throw new Error("Outbox outside locked transaction"); this.events.push(structuredClone(event)); },
      integrationReady: async () => this.ready,
      incrementWallet: async (walletId, amountCop) => { const wallet = this.rows.wallets.find(w => w.id === walletId); if (!wallet || !locks.includes(`wallets:${walletId}`) || !locks.includes(`users:${wallet.userId}`)) throw new Error("Missing wallet/user lock"); wallet.balance = String(Number((Number(wallet.balance) + amountCop).toFixed(2))); },
    };
    try { const result = await work(repo); this.lockHistory.push(locks); return result; }
    catch (e) { this.rows = backup; this.events = oldEvents; throw e; }
    finally { release(); }
  }
}
