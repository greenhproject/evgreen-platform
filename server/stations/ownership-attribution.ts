import { Column, getTableName, is, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { transactions } from "../../drizzle/schema";

export interface OwnershipTransactionColumns {
  id: SQLWrapper;
  stationId: SQLWrapper;
}

/** Single-table SELECT compilation strips Column qualification, not identifiers. */
function qualifiedColumn(column: SQLWrapper): SQL {
  return is(column, Column)
    ? sql`${sql.identifier(getTableName(column.table))}.${sql.identifier(column.name)}`
    : sql`${column}`;
}

/**
 * A transfer preserves every transaction through its inclusive ID cutoff.
 * The first subsequent history row identifies its previous beneficiary, even
 * for repeated A -> B -> A transfers. Dates deliberately do not participate.
 * Custom columns must refer to the canonical transactions table (or its alias),
 * never to IDs from a different charging-session table.
 */
export function ownerIdForTransactionSql(
  columns: OwnershipTransactionColumns = transactions,
): SQL<number | null> {
  // Explicit identifiers prevent MySqlDialect.buildSelection from stripping
  // table qualification in single-table SELECTs. Unqualified `id` inside the
  // history subquery would otherwise resolve to h.id, not transactions.id.
  const transactionId = qualifiedColumn(columns.id);
  const stationId = qualifiedColumn(columns.stationId);
  return sql<number | null>`COALESCE(
    (SELECT h.previous_owner_id FROM station_ownership_changes h
     WHERE h.station_id = ${stationId}
       AND h.transaction_id_cutoff >= ${transactionId}
     ORDER BY h.id ASC LIMIT 1),
    (SELECT cs.ownerId FROM charging_stations cs WHERE cs.id = ${stationId})
  )`;
}

export function stationHasOwnershipHistorySql(
  stationId: SQLWrapper = transactions.stationId,
): SQL<number> {
  const qualifiedStationId = qualifiedColumn(stationId);
  return sql<number>`EXISTS (
    SELECT 1 FROM station_ownership_changes h WHERE h.station_id = ${qualifiedStationId}
  )`;
}

/** Financial visibility only. This must never grant operational station access. */
export function investorFinancialTransactionSql(
  investorId: number,
  columns: OwnershipTransactionColumns = transactions,
): SQL {
  const stationId = qualifiedColumn(columns.stationId);
  return sql`(${ownerIdForTransactionSql(columns)} = ${investorId} OR EXISTS (
    SELECT 1 FROM crowdfunding_participations cp
    JOIN crowdfunding_projects cfp ON cp.projectId = cfp.id
    WHERE cp.investorId = ${investorId}
      AND cp.paymentStatus = 'COMPLETED'
      AND cfp.stationId = ${stationId}
  ))`;
}

/**
 * For transferred stations, use the recorded pool for its historical owner.
 * Zero is a valid recorded share, not a reason to apply today's percentage.
 * A crowdfunding beneficiary needs their own EARNING ledger, not 100% of
 * the pool or a newly calculated participation. A missing record yields zero.
 * The supplied legacy expression preserves untransferred stations' formulas.
 */
export function investorRecordedShareSql(
  investorId: number,
  legacyShare: SQLWrapper = transactions.investorShare,
): SQL<number> {
  const transactionId = qualifiedColumn(transactions.id);
  const recordedShare = qualifiedColumn(transactions.investorShare);
  return sql<number>`CASE WHEN ${stationHasOwnershipHistorySql()} THEN COALESCE(
    CASE WHEN ${ownerIdForTransactionSql()} = ${investorId} THEN ${recordedShare} END,
    (SELECT SUM(wt.amount) FROM wallet_transactions wt
     WHERE wt.userId = ${investorId} AND wt.type = 'EARNING'
       AND wt.referenceType = 'TRANSACTION' AND wt.referenceId = ${transactionId}),
    0
  ) ELSE ${legacyShare} END`;
}
