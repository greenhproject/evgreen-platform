import { beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { getTableName } from "drizzle-orm";

const mocks = vi.hoisted(() => ({
  database: {} as any,
  results: [] as any[],
  selects: [] as any[],
  writes: [] as any[],
  events: [] as string[],
  insertError: undefined as any,
}));
vi.mock("drizzle-orm/mysql2", () => ({ drizzle: () => mocks.database }));
vi.mock("mysql2", () => ({ default: { createPool: () => ({
  on: vi.fn(), promise: () => ({ getConnection: async () => ({ ping: vi.fn(), release: vi.fn() }) }),
}) } }));

import * as db from "../db";

const dialect = new MySqlDialect();
const queryText = (expression: any) => expression ? dialect.sqlToQuery(expression).sql : "";
const input = { stationId: 8, userId: 5, evseId: 9, startTime: "2026-12-23 12:00:00", status: "IN_PROGRESS" as const };

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "mysql://mock:mock@invalid.invalid/mock_only");
  mocks.results = []; mocks.selects = []; mocks.writes = []; mocks.events = []; mocks.insertError = undefined;
  mocks.database.select = (fields: any) => {
    const record: any = { fields };
    const chain: any = {
      from(table: any) { record.table = getTableName(table); return chain; },
      where(condition: any) { record.where = queryText(condition); return chain; },
      orderBy() { return chain; }, limit() { return chain; }, offset() { return chain; },
      for(mode: string) {
        mocks.events.push(`lock:${record.table}:${mode}`);
        mocks.selects.push(record);
        return Promise.resolve([]);
      },
      then(resolve: any, reject: any) {
        mocks.selects.push(record);
        return Promise.resolve(mocks.results.shift() ?? []).then(resolve, reject);
      },
    };
    return chain;
  };
  mocks.database.execute = async (expression: any) => {
    mocks.selects.push({ raw: queryText(expression) });
    return mocks.results.shift() ?? [[]];
  };
  mocks.database.insert = (table: any) => ({ values: async (values: any) => {
    const name = getTableName(table);
    mocks.events.push(`insert:${name}`);
    mocks.writes.push({ table: name, values });
    if (mocks.insertError) throw mocks.insertError;
    return [{ insertId: 101 }];
  } });
  mocks.database.update = (table: any) => ({ set: (values: any) => ({ where: async (condition: any) => {
    mocks.writes.push({ table: getTableName(table), values, where: queryText(condition) });
    return [{ affectedRows: 1 }];
  } }) });
  mocks.database.transaction = async (callback: any) => {
    mocks.events.push("begin");
    try {
      const result = await callback(mocks.database);
      mocks.events.push("commit");
      return result;
    } catch (error) { mocks.events.push("rollback"); throw error; }
  };
});

describe("transaction starts serialized with ownership transfer", () => {
  it.each(["normal", "ocpp16", "ocpp20"])("locks the same station before the %s insert and preserves state normalization", async mode => {
    mocks.results = [[{ ...input, id: 101 }]];
    if (mode === "normal") expect(await db.createTransaction(input)).toBe(101);
    if (mode === "ocpp16") expect(await db.createOcpp16TransactionOnce({ ...input, ocppStartFingerprint: "unchanged" })).toMatchObject({ transactionId: 101, created: true });
    if (mode === "ocpp20") expect(await db.createTransactionOnceByOcppId({ ...input, ocppTransactionId: "unchanged" })).toMatchObject({ transactionId: 101, created: true });
    expect(mocks.events).toEqual(["begin", "lock:charging_stations:update", "insert:transactions", "commit"]);
    expect(mocks.writes[0].values).toMatchObject({ status: "IN_PROGRESS", transactionStatus: "IN_PROGRESS", legacyTransactionStatus: "IN_PROGRESS" });
    expect(mocks.selects[0].where).toContain("`charging_stations`.`id` = ?");
  });

  it.each(["ocpp16", "ocpp20"])("preserves existing %s duplicate replay after rolling back insert", async mode => {
    const receipt = { ...input, id: 100, ocppStartFingerprint: "same", ocppTransactionId: "same" };
    mocks.insertError = Object.assign(new Error("duplicate"), { code: "ER_DUP_ENTRY" });
    mocks.results = [[receipt]];
    const result = mode === "ocpp16"
      ? await db.createOcpp16TransactionOnce({ ...input, ocppStartFingerprint: "same" })
      : await db.createTransactionOnceByOcppId({ ...input, ocppTransactionId: "same" });
    expect(result).toEqual({ transactionId: 100, transaction: receipt, created: false });
    expect(mocks.events.at(-1)).toBe("rollback");
    expect(mocks.writes).toHaveLength(1);
    expect(mocks.selects.at(-1).where).toContain(mode === "ocpp16" ? "ocppStartFingerprint" : "ocppTransactionId");
  });

  it("does not convert unrelated insertion failures into a replay", async () => {
    mocks.insertError = new Error("unrelated failure");
    await expect(db.createTransactionOnceByOcppId({ ...input, ocppTransactionId: "same" })).rejects.toThrow("unrelated failure");
    expect(mocks.selects).toHaveLength(1);
  });
});

describe("historical financial services", () => {
  it.each([false, true])("keeps the caller for a station with hasHistory=%s when caller is a legitimate collective participant", async hasHistory => {
    mocks.results = [
      [{ ownerId: 2, hasHistory: hasHistory ? 1 : 0 }],
      ...(hasHistory ? [[{ isParticipant: 1, currentOwnerId: 3 }]] : []),
      [{ id: 40, userId: 4, balance: "500" }],
    ];
    await db.addInvestorEarnings(4, 80, 100);
    expect(mocks.writes.at(-1).values).toMatchObject({ userId: 4, amount: "80", referenceId: 100, type: "EARNING" });
  });

  it("redirects a current-owner settlement to the transaction's former owner without changing its amount", async () => {
    mocks.results = [[{ ownerId: 2, hasHistory: 1 }], [{ isParticipant: 0, currentOwnerId: 3 }], [{ id: 20, userId: 2, balance: "500" }]];
    await db.addInvestorEarnings(3, 80, 100);
    expect(mocks.writes.at(-1).values).toMatchObject({ userId: 2, walletId: 20, amount: "80", referenceId: 100, type: "EARNING" });
    expect(mocks.writes).toHaveLength(2);
  });

  it("does not change the legacy caller when the transaction cannot be read", async () => {
    mocks.results = [[], [{ id: 30, userId: 3, balance: "500" }]];
    await db.addInvestorEarnings(3, 80, 100);
    expect(mocks.writes.at(-1).values.userId).toBe(3);
  });

  it("preserves former-owner pending earnings including zero and paid/requested payouts with no operational station query", async () => {
    const paid = { investorShare: "10", paidAt: "2026-12-22", id: 1 };
    mocks.results = [[{ investorPercentage: 99 }], [
      { transaction: { id: 100, totalCost: "100", investorShare: "0" }, hasHistory: 1, myShare: "0" },
      { transaction: { id: 101, totalCost: "100", investorShare: "60" }, hasHistory: 1, myShare: "60" },
    ], [paid], [{ investorShare: "5" }]];
    expect(await db.getInvestorPendingBalance(2)).toMatchObject({ totalRevenue: 200, totalInvestorShare: 60, pendingBalance: 45, totalPaid: 10, lastPayout: paid, pendingRequested: 5, transactionCount: 2 });
    expect(mocks.selects.some(record => record.table === "charging_stations")).toBe(false);
    expect(mocks.selects.find(record => record.table === "transactions").where).toContain("h.transaction_id_cutoff");
  });

  it("preserves the aggregate legacy percentage formula for stations never transferred", async () => {
    mocks.results = [[{ investorPercentage: 70 }], [
      { transaction: { totalCost: "0.10", investorShare: "999" }, hasHistory: 0, myShare: "999" },
      { transaction: { totalCost: "0.20", investorShare: "999" }, hasHistory: 0, myShare: "999" },
    ], [], []];
    expect(await db.getInvestorPendingBalance(2)).toMatchObject({ totalInvestorShare: (0.10 + 0.20) * .70 });
  });

  it("reads paid history even when the owner has zero transactions", async () => {
    const paid = { investorShare: "10", paidAt: "2026-12-22", id: 1 };
    mocks.results = [[], [], [paid], []];
    expect(await db.getInvestorPendingBalance(2)).toMatchObject({ pendingBalance: 0, totalPaid: 10, lastPayout: paid, transactionCount: 0 });
  });

  it("reads historical metrics and wallet when current station scope is empty", async () => {
    mocks.results = [[], [[]], [{ count: 0 }], [{ count: 2 }], [{ count: 1, totalKwh: "5", totalRevenue: "100", investorShare: "60" }], [{ balance: "777" }]];
    expect(await db.getInvestorDashboardMetrics(2)).toMatchObject({ totalStations: 0, totalTransactions: 2, monthlyRevenue: 100, monthlyEarnings: 60, walletBalance: 777 });
    for (const record of mocks.selects.filter(record => record.table === "transactions")) expect(record.where).toContain("h.transaction_id_cutoff");
  });

  it("filters paginated and exported transactions by historical financial ownership, not current station IDs", async () => {
    mocks.results = [[{ count: 1 }], [{ id: 100 }], [{ transaction: { id: 100 }, hasHistory: 0, myShare: 0 }]];
    expect(await db.getTransactionsByInvestor(2, { status: "COMPLETED" })).toEqual({ data: [{ id: 100 }], total: 1 });
    expect(await db.getAllTransactionsByInvestor(2)).toEqual([{ id: 100 }]);
    for (const record of mocks.selects) expect(record.where).toContain("h.transaction_id_cutoff");
    expect(mocks.writes).toEqual([]);
  });

  it("exports recorded historical shares including zero without changing legacy row shape", async () => {
    mocks.results = [[
      { transaction: { id: 100, investorShare: "999" }, hasHistory: 1, myShare: "0" },
      { transaction: { id: 101, investorShare: "999" }, hasHistory: 1, myShare: "25" },
      { transaction: { id: 102, investorShare: "999" }, hasHistory: 0, myShare: "999" },
    ]];
    expect(await db.getAllTransactionsByInvestor(2)).toEqual([
      { id: 100, investorShare: "999", ownershipTransferred: true, historicalInvestorShare: 0 },
      { id: 101, investorShare: "999", ownershipTransferred: true, historicalInvestorShare: 25 },
      { id: 102, investorShare: "999" },
    ]);
    expect(queryText(mocks.selects[0].fields.myShare)).toContain("wt.referenceId = `transactions`.`id`");
    expect(mocks.writes).toEqual([]);
  });

  it("does not classify a former owner as current owner at 100% when they retain 10% crowdfunding", async () => {
    mocks.results = [
      [[{ id: 8, ownerId: 3, name: "Station", investorSharePercent: 70 }]],
      [[{ id: 8, name: "Station", participationPercent: 10 }]],
    ];
    expect((await db.getInvestorStationInfoMap(2)).get(8)).toMatchObject({ isCollective: true, investorParticipationPercent: 10 });
    expect(mocks.writes).toEqual([]);
  });

  it("labels previous-owner-only stations as historical rather than own at 100%", async () => {
    mocks.results = [[[{ id: 8, ownerId: 3, name: "Station" }]], [[]]];
    expect((await db.getInvestorStationInfoMap(2)).get(8)).toMatchObject({ isCollective: false, isHistorical: true, investorParticipationPercent: 0 });
  });

  it("uses recorded waterfall myShare and classifies ownership for each transaction period", async () => {
    mocks.results = [
      [[{ id: 8, ownerId: 2, name: "Station", investorSharePercent: 99, energyPurchaseCostPerKwh: 850 }]],
      [[{ id: 8, name: "Station", participationPercent: 10 }]],
      [{ count: 3 }],
      [
        { transaction: { id: 100, stationId: 8, totalCost: "10000", investorShare: "0", kwhConsumed: "1" }, hasHistory: 1, historicalOwnerId: 2, recordedShare: "0", participationPercent: "10" },
        { transaction: { id: 101, stationId: 8, totalCost: "10000", investorShare: "700", kwhConsumed: "1" }, hasHistory: 1, historicalOwnerId: 3, recordedShare: "25", participationPercent: "10" },
        { transaction: { id: 102, stationId: 8, totalCost: "10000", investorShare: "1", kwhConsumed: "1" }, hasHistory: 0, historicalOwnerId: 2, recordedShare: "1" },
      ],
    ];
    const result = await db.getEnrichedTransactionsByInvestor(2);
    expect(result.data[0]).toMatchObject({ waterfall: { myShare: 0, isCollective: false, participationPercent: 100 } });
    expect(result.data[1]).toMatchObject({ waterfall: { myShare: 25, isCollective: true, participationPercent: 10 } });
    expect(result.data[2]).toMatchObject({ waterfall: { myShare: (10000 - 850) * .99, isCollective: false } });
    for (const record of mocks.selects.filter(record => record.table === "transactions")) expect(record.where).toContain("h.transaction_id_cutoff");
    expect(mocks.writes).toEqual([]);
  });
});
