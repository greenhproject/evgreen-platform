CREATE TABLE `space_feasibility_automation` (
	`id` int NOT NULL,
	`schedule_cron_task_uid` varchar(65),
	CONSTRAINT `space_feasibility_automation_id` PRIMARY KEY(`id`),
	CONSTRAINT `space_feasibility_automation_task_uid_unique` UNIQUE(`schedule_cron_task_uid`)
);
--> statement-breakpoint
CREATE TABLE `space_feasibility_documents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`request_id` int NOT NULL,
	`document_type` enum('IDENTIDAD_NATURAL','CAMARA_COMERCIO','IDENTIDAD_REPRESENTANTE','TRADICION_LIBERTAD','RECIBO_ENERGIA') NOT NULL,
	`version` int NOT NULL,
	`is_current` tinyint NOT NULL DEFAULT 1,
	`storage_key` varchar(500) NOT NULL,
	`file_name` varchar(180) NOT NULL,
	`mime_type` varchar(40) NOT NULL,
	`file_size` int NOT NULL,
	`sha256` varchar(64) NOT NULL,
	`encryption_version` int NOT NULL DEFAULT 1,
	`envelope_key_version` varchar(20) NOT NULL DEFAULT 'v1',
	`review_status` enum('RECIBIDO','APROBADO','RECHAZADO') NOT NULL DEFAULT 'RECIBIDO',
	`review_note` text,
	`reviewed_by` int,
	`reviewed_at` timestamp,
	`review_history` text,
	`privacy_consent_at` timestamp NOT NULL,
	`uploaded_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `space_feasibility_documents_id` PRIMARY KEY(`id`),
	CONSTRAINT `space_feasibility_document_version_unique` UNIQUE(`request_id`,`document_type`,`version`)
);
--> statement-breakpoint
CREATE TABLE `space_feasibility_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`submission_id` int NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`token_encrypted` text NOT NULL,
	`expires_at` timestamp NOT NULL,
	`revoked_at` timestamp,
	`applicant_type` enum('NATURAL','JURIDICA'),
	`status` enum('PENDIENTE','EN_REVISION','COMPLETO') NOT NULL DEFAULT 'PENDIENTE',
	`privacy_consent_at` timestamp,
	`submitted_at` timestamp,
	`email_status` enum('PENDIENTE','ENVIANDO','ENVIADO','FALLIDO') NOT NULL DEFAULT 'PENDIENTE',
	`email_provider_id` varchar(120),
	`email_sent_at` timestamp,
	`email_attempts` int NOT NULL DEFAULT 0,
	`email_generation` int NOT NULL DEFAULT 1,
	`email_payload_encrypted` text NOT NULL,
	`email_first_attempt_at` timestamp,
	`next_attempt_at` timestamp,
	`sending_claim_at` timestamp,
	`sending_claim_id` varchar(64),
	`email_error_code` varchar(40),
	`signed_at` timestamp NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `space_feasibility_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `space_feasibility_submission_unique` UNIQUE(`submission_id`),
	CONSTRAINT `space_feasibility_token_hash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE INDEX `space_feasibility_documents_current` ON `space_feasibility_documents` (`request_id`,`is_current`);--> statement-breakpoint
CREATE INDEX `space_feasibility_outbox_due` ON `space_feasibility_requests` (`email_status`,`next_attempt_at`);