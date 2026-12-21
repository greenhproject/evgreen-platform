import mysql from "mysql2/promise";

// Run deliberately, never from application startup. No customer/document updates.
const apply = process.argv.includes("--apply");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL_REQUIRED");
const connection = await mysql.createConnection(process.env.DATABASE_URL);
const oldTypes = "enum('IDENTIDAD_NATURAL','CAMARA_COMERCIO','IDENTIDAD_REPRESENTANTE','TRADICION_LIBERTAD','RECIBO_ENERGIA')";
const newTypes = oldTypes.slice(0, -1) + ",'AUTORIZACION_OPERADOR_RED')";
const metadata = async (table, column) => {
  const [rows] = await connection.execute(
    "SELECT COLUMN_TYPE AS columnType, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS defaultValue FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?",
    [table, column]
  );
  return rows[0];
};
const fingerprint = async () => {
  // Hash only stable pre-existing columns so ADD COLUMN does not change the comparison.
  const [requests] = await connection.query("SELECT COUNT(*) AS total, COALESCE(BIT_XOR(CRC32(CONCAT_WS('|',id,submission_id,token_hash,status,applicant_type,signed_at,email_status,email_generation))),0) AS digest FROM space_feasibility_requests");
  const [documents] = await connection.query("SELECT COUNT(*) AS total, COALESCE(BIT_XOR(CRC32(CONCAT_WS('|',id,request_id,document_type,version,is_current,storage_key,sha256,review_status))),0) AS digest FROM space_feasibility_documents");
  return { requests: requests[0], documents: documents[0] };
};
try {
  const document = await metadata("space_feasibility_documents", "document_type");
  const version = await metadata("space_feasibility_requests", "requirements_version");
  if (!document || ![oldTypes, newTypes].includes(document.columnType) || document.nullable !== "NO") throw new Error("UNEXPECTED_DOCUMENT_SCHEMA");
  if (version && (!/^int(?:\(\d+\))?$/.test(version.columnType) || version.nullable !== "NO" || ![1, "1"].includes(version.defaultValue))) throw new Error("UNEXPECTED_REQUIREMENTS_SCHEMA");
  const before = await fingerprint();
  const pending = [];
  if (document.columnType !== newTypes) pending.push("append_document_enum");
  if (!version) pending.push("add_requirements_version");
  console.log(JSON.stringify({ mode: apply ? "apply" : "check", pending, rows: { requests: before.requests.total, documents: before.documents.total } }));
  if (apply) {
    if (document.columnType !== newTypes) await connection.query(`ALTER TABLE space_feasibility_documents MODIFY COLUMN document_type ${newTypes} NOT NULL`);
    if (!version) await connection.query("ALTER TABLE space_feasibility_requests ADD COLUMN requirements_version int NOT NULL DEFAULT 1");
    const finalDocument = await metadata("space_feasibility_documents", "document_type");
    const finalVersion = await metadata("space_feasibility_requests", "requirements_version");
    if (finalDocument?.columnType !== newTypes || !finalVersion) throw new Error("SCHEMA_NOT_APPLIED");
    const after = await fingerprint();
    // Active customer use may change the fingerprint; report, never try to restore rows.
    console.log(JSON.stringify({ applied: true, existingRowsUnchanged: JSON.stringify(before) === JSON.stringify(after), rows: { requests: after.requests.total, documents: after.documents.total } }));
  }
} catch (error) {
  console.error("GRID_AUTHORIZATION_MIGRATION_FAILED", error.code || error.message);
  process.exitCode = 1;
} finally {
  await connection.end();
}
