import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { drizzle } from "drizzle-orm/mysql2";
import { createRequire } from "node:module";
import { transactions } from "../../drizzle/schema";
import {
  ownerIdForTransactionSql,
  stationHasOwnershipHistorySql,
  investorFinancialTransactionSql,
  investorRecordedShareSql,
} from "./ownership-attribution";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
const dialect = new MySqlDialect();
const render = (expression: ReturnType<typeof sql>) => dialect.sqlToQuery(expression);

describe("financial ownership SQL (no database connection)", () => {
  it("preserves qualified correlation inside a real single-table Drizzle SELECT", () => {
    const query = drizzle.mock().select({
      id: transactions.id, owner: ownerIdForTransactionSql(),
      share: investorRecordedShareSql(2), hasHistory: stationHasOwnershipHistorySql(),
    }).from(transactions).toSQL().sql;
    expect(query).toContain("h.transaction_id_cutoff >= `transactions`.`id`");
    expect(query).toContain("h.station_id = `transactions`.`stationId`");
    expect(query).toContain("wt.referenceId = `transactions`.`id`");
    expect(query).not.toContain("h.transaction_id_cutoff >= `id`");
    expect(query).not.toContain("wt.referenceId = `id`");
  });

  it("uses the inclusive canonical ID cutoff and first subsequent history row, never dates", () => {
    const { sql: query, params } = render(ownerIdForTransactionSql());
    expect(query).toContain("h.station_id = `transactions`.`stationId`");
    expect(query).toContain("h.transaction_id_cutoff >= `transactions`.`id`");
    expect(query).toContain("ORDER BY h.id ASC LIMIT 1");
    expect(query).toContain("SELECT cs.ownerId FROM charging_stations cs");
    expect(query).not.toMatch(/startTime|effective_at|effectiveAt/);
    expect(params).toEqual([]);
  });

  it("accepts canonical aliases without interpolating untrusted identifiers", () => {
    const { sql: query } = render(ownerIdForTransactionSql({
      id: sql`canonical_tx.id`, stationId: sql`canonical_tx.stationId`,
    }));
    expect(query).toContain("h.transaction_id_cutoff >= canonical_tx.id");
    expect(query).toContain("cs.id = canonical_tx.stationId");
  });

  it("validates a completed crowdfunding participation independently of current ownership", () => {
    const { sql: query, params } = render(investorFinancialTransactionSql(42));
    expect(query).toContain("h.transaction_id_cutoff >= `transactions`.`id`");
    expect(query).toContain("OR EXISTS");
    expect(query).toContain("cp.paymentStatus = 'COMPLETED'");
    expect(query).toContain("cfp.stationId = `transactions`.`stationId`");
    expect(params).toEqual([42, 42]);
  });

  it("detects history by station, not transaction dates", () => {
    const { sql: query } = render(stationHasOwnershipHistorySql());
    expect(query).toContain("h.station_id = `transactions`.`stationId`");
    expect(query).not.toMatch(/startTime|cutoff|effective/);
  });

  it("keeps a recorded zero, uses the known beneficiary ledger and preserves legacy math only without history", () => {
    const { sql: query, params } = render(investorRecordedShareSql(42, sql`legacy_share`));
    expect(query).toContain("THEN `transactions`.`investorShare` END");
    expect(query).toContain("SELECT SUM(wt.amount) FROM wallet_transactions wt");
    expect(query).toContain("wt.userId = ? AND wt.type = 'EARNING'");
    expect(query).toContain("wt.referenceType = 'TRANSACTION' AND wt.referenceId = `transactions`.`id`");
    expect(query).toContain("ELSE legacy_share END");
    expect(query).not.toMatch(/NULLIF|participationPercent|investorSharePercent|investorPercentage/);
    expect(params).toEqual([42, 42]);
  });
});

/** Execute the generated SQL in private SQLite memory, never the shared MySQL. */
describe("inclusive transaction-ID ownership, isolated SQL evaluation", () => {
  function isolatedDatabase() {
    const database = new DatabaseSync(":memory:");
    database.exec(`
      CREATE TABLE charging_stations (id INTEGER PRIMARY KEY, ownerId INTEGER);
      CREATE TABLE transactions (id INTEGER PRIMARY KEY, stationId INTEGER, investorShare NUMERIC, startTime TEXT);
      CREATE TABLE station_ownership_changes (id INTEGER PRIMARY KEY, station_id INTEGER,
        previous_owner_id INTEGER, new_owner_id INTEGER, transaction_id_cutoff INTEGER);
      CREATE TABLE crowdfunding_projects (id INTEGER PRIMARY KEY, stationId INTEGER);
      CREATE TABLE crowdfunding_participations (projectId INTEGER, investorId INTEGER, paymentStatus TEXT);
      CREATE TABLE wallet_transactions (userId INTEGER, type TEXT, referenceType TEXT, referenceId INTEGER, amount NUMERIC);
      INSERT INTO charging_stations VALUES (8, 2), (9, 99);
      INSERT INTO station_ownership_changes VALUES (1, 8, 2, 3, 100), (2, 8, 3, 2, 150);
      INSERT INTO transactions VALUES
        (99, 8, 60, '2026-12-23 12:00:00'), (100, 8, 0, '2026-12-23 12:00:00'),
        (101, 8, 70, '2026-12-23 12:00:00'), (150, 8, 80, '2026-12-23 12:00:00'),
        (151, 8, 90, '2026-12-23 12:00:00'), (152, 9, 90, '2026-12-23 12:00:00');
    `);
    return database;
  }

  it("preserves old owner through each cutoff and assigns new IDs after A→B→A despite equal timestamps", () => {
    const database = isolatedDatabase();
    try {
      const expression = render(ownerIdForTransactionSql());
      const rows = database.prepare(`SELECT id, ${expression.sql} AS ownerId FROM transactions ORDER BY id`).all();
      expect(rows.map(row => ({ ...row }))).toEqual([
        { id: 99, ownerId: 2 }, { id: 100, ownerId: 2 }, { id: 101, ownerId: 3 },
        { id: 150, ownerId: 3 }, { id: 151, ownerId: 2 }, { id: 152, ownerId: 99 },
      ]);
    } finally { database.close(); }
  });

  it("keeps former financial ownership separate from current ownership and valid crowdfunding", () => {
    const database = isolatedDatabase();
    try {
      database.exec(`
        INSERT INTO crowdfunding_projects VALUES (1, 8);
        INSERT INTO crowdfunding_participations VALUES (1, 4, 'COMPLETED'), (1, 5, 'PENDING');
      `);
      const idsFor = (investorId: number) => {
        const expression = render(investorFinancialTransactionSql(investorId));
        return database.prepare(`SELECT id FROM transactions WHERE ${expression.sql} ORDER BY id`)
          .all(...expression.params as number[]).map(row => row.id);
      };
      expect(idsFor(2)).toEqual([99, 100, 151]);
      expect(idsFor(3)).toEqual([101, 150]);
      expect(idsFor(4)).toEqual([99, 100, 101, 150, 151]);
      expect(idsFor(5)).toEqual([]);
      expect(database.prepare("SELECT id FROM charging_stations WHERE ownerId = 3").all()).toEqual([]);
    } finally { database.close(); }
  });

  it("does not replace a persisted zero with a ledger or recalculate a collective share", () => {
    const database = isolatedDatabase();
    try {
      database.exec(`INSERT INTO wallet_transactions VALUES
        (2, 'EARNING', 'TRANSACTION', 100, 999),
        (4, 'EARNING', 'TRANSACTION', 101, 5), (4, 'EARNING', 'TRANSACTION', 101, 7),
        (4, 'RECHARGE', 'TRANSACTION', 101, 999);`);
      const shareFor = (investorId: number, id: number) => {
        const expression = render(investorRecordedShareSql(investorId, sql`777`));
        return database.prepare(`SELECT ${expression.sql} AS share FROM transactions WHERE id = ?`)
          .get(...expression.params as number[], id)?.share;
      };
      expect(shareFor(2, 100)).toBe(0);
      expect(shareFor(4, 101)).toBe(12);
      expect(shareFor(5, 101)).toBe(0);
      expect(shareFor(2, 152)).toBe(777);
    } finally { database.close(); }
  });
});
