import { readFile } from "node:fs/promises";
import mysql from "mysql2/promise";

// Deliberate finite preparation, never imported or run at application startup.
const apply = process.argv.includes("--apply");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL_REQUIRED");
const connection = await mysql.createConnection(process.env.DATABASE_URL);
const requiredColumns = ["id", "station_id", "previous_owner_id", "new_owner_id", "changed_by", "previous_owner_name", "new_owner_name", "changed_by_name", "reason", "request_id", "effective_at", "transaction_id_cutoff"];
const metadata = async () => {
  const [columns] = await connection.execute("SELECT COLUMN_NAME AS name, DATA_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?", ["station_ownership_changes"]);
  return columns;
};
const fingerprint = async () => {
  const [rows] = await connection.query("SELECT COUNT(*) AS total, COALESCE(BIT_XOR(CRC32(CONCAT_WS('|',id,ownerId,COALESCE(organization_id,'')))),0) AS digest FROM charging_stations");
  return rows[0];
};
const verify = async columns => {
  if (columns.length !== requiredColumns.length || requiredColumns.some(name => !columns.some(column => column.name === name))) throw new Error("UNEXPECTED_OWNERSHIP_SCHEMA");
  for (const column of columns) {
    const expected = column.name === "effective_at" ? "datetime" : ["previous_owner_name", "new_owner_name", "changed_by_name", "reason", "request_id"].includes(column.name) ? "varchar" : "int";
    if (column.type !== expected) throw new Error("UNEXPECTED_OWNERSHIP_COLUMN_TYPE");
  }
  const [indexes] = await connection.execute("SELECT INDEX_NAME AS name, NON_UNIQUE AS nonUnique FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?", ["station_ownership_changes"]);
  if (!indexes.some(index => index.name === "ux_station_ownership_request" && Number(index.nonUnique) === 0)) throw new Error("MISSING_OWNERSHIP_IDEMPOTENCY_INDEX");
};
try {
  let columns = await metadata();
  if (columns.length) await verify(columns);
  const before = await fingerprint();
  console.log(JSON.stringify({ mode: apply ? "apply" : "check", pending: columns.length ? [] : ["create_station_ownership_history"], stationCount: before.total }));
  if (apply) {
    if (!columns.length) await connection.query(await readFile(new URL("../drizzle/0074_station_ownership_changes.sql", import.meta.url), "utf8"));
    columns = await metadata();
    await verify(columns);
    const after = await fingerprint();
    const [events] = await connection.query("SELECT COUNT(*) AS total FROM station_ownership_changes");
    console.log(JSON.stringify({ applied: true, existingStationOwnershipUnchanged: JSON.stringify(before) === JSON.stringify(after), stationCount: after.total, historyCount: events[0].total }));
  }
} catch (error) {
  console.error("STATION_OWNERSHIP_MIGRATION_FAILED", /^[A-Z_]{2,80}$/.test(error.code || "") ? error.code : /^[A-Z_]{2,80}$/.test(error.message || "") ? error.message : "UNEXPECTED_ERROR");
  process.exitCode = 1;
} finally {
  await connection.end();
}
