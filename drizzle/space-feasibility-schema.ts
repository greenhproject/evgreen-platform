import {
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  tinyint,
  uniqueIndex,
  index,
  varchar,
} from "drizzle-orm/mysql-core";

/** Isolated schema: the application schema may re-export these tables for migrations. */
export const spaceFeasibilityRequests = mysqlTable(
  "space_feasibility_requests",
  {
    id: int("id").autoincrement().primaryKey(),
    submissionId: int("submission_id").notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    tokenEncrypted: text("token_encrypted").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    applicantType: mysqlEnum("applicant_type", ["NATURAL", "JURIDICA"]),
    // Historical requests keep v1; the application explicitly inserts v2 for new ones.
    requirementsVersion: int("requirements_version").default(1).notNull(),
    status: mysqlEnum("status", ["PENDIENTE", "EN_REVISION", "COMPLETO"])
      .default("PENDIENTE")
      .notNull(),
    privacyConsentAt: timestamp("privacy_consent_at"),
    submittedAt: timestamp("submitted_at"),
    emailStatus: mysqlEnum("email_status", [
      "PENDIENTE",
      "ENVIANDO",
      "ENVIADO",
      "FALLIDO",
    ])
      .default("PENDIENTE")
      .notNull(),
    emailProviderId: varchar("email_provider_id", { length: 120 }),
    emailSentAt: timestamp("email_sent_at"),
    emailAttempts: int("email_attempts").default(0).notNull(),
    emailGeneration: int("email_generation").default(1).notNull(),
    // Frozen and encrypted: retries cannot change recipients, URL, template or headers.
    emailPayloadEncrypted: text("email_payload_encrypted").notNull(),
    emailFirstAttemptAt: timestamp("email_first_attempt_at"),
    nextAttemptAt: timestamp("next_attempt_at"),
    sendingClaimAt: timestamp("sending_claim_at"),
    sendingClaimId: varchar("sending_claim_id", { length: 64 }),
    emailErrorCode: varchar("email_error_code", { length: 40 }),
    signedAt: timestamp("signed_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("space_feasibility_submission_unique").on(table.submissionId),
    uniqueIndex("space_feasibility_token_hash_unique").on(table.tokenHash),
    index("space_feasibility_outbox_due").on(
      table.emailStatus,
      table.nextAttemptAt
    ),
  ]
);

export const spaceFeasibilityDocuments = mysqlTable(
  "space_feasibility_documents",
  {
    id: int("id").autoincrement().primaryKey(),
    requestId: int("request_id").notNull(),
    documentType: mysqlEnum("document_type", [
      "IDENTIDAD_NATURAL",
      "CAMARA_COMERCIO",
      "IDENTIDAD_REPRESENTANTE",
      "TRADICION_LIBERTAD",
      "RECIBO_ENERGIA",
      "AUTORIZACION_OPERADOR_RED",
    ]).notNull(),
    version: int("version").notNull(),
    isCurrent: tinyint("is_current").default(1).notNull(),
    storageKey: varchar("storage_key", { length: 500 }).notNull(),
    fileName: varchar("file_name", { length: 180 }).notNull(),
    mimeType: varchar("mime_type", { length: 40 }).notNull(),
    fileSize: int("file_size").notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    encryptionVersion: int("encryption_version").default(1).notNull(),
    envelopeKeyVersion: varchar("envelope_key_version", { length: 20 })
      .default("v1")
      .notNull(),
    reviewStatus: mysqlEnum("review_status", [
      "RECIBIDO",
      "APROBADO",
      "RECHAZADO",
    ])
      .default("RECIBIDO")
      .notNull(),
    reviewNote: text("review_note"),
    reviewedBy: int("reviewed_by"),
    reviewedAt: timestamp("reviewed_at"),
    // Append-only audit even if a reviewer revisits the same current version.
    reviewHistory: text("review_history"),
    privacyConsentAt: timestamp("privacy_consent_at").notNull(),
    uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
  },
  table => [
    uniqueIndex("space_feasibility_document_version_unique").on(
      table.requestId,
      table.documentType,
      table.version
    ),
    index("space_feasibility_documents_current").on(
      table.requestId,
      table.isCurrent
    ),
  ]
);

export type SpaceFeasibilityRequest =
  typeof spaceFeasibilityRequests.$inferSelect;
export type SpaceFeasibilityDocument =
  typeof spaceFeasibilityDocuments.$inferSelect;

/** One configurable row (id=1); the parent authenticates cron users against this UID. */
export const spaceFeasibilityAutomation = mysqlTable(
  "space_feasibility_automation",
  {
    id: int("id").primaryKey(),
    scheduleCronTaskUid: varchar("schedule_cron_task_uid", { length: 65 }),
  },
  table => [
    uniqueIndex("space_feasibility_automation_task_uid_unique").on(
      table.scheduleCronTaskUid
    ),
  ]
);
