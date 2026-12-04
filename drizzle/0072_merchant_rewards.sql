CREATE TABLE `loyalty_operation_keys` (
	`id` varchar(36) NOT NULL,
	`user_id` int NOT NULL,
	`operation` varchar(30) NOT NULL,
	`idempotency_key` varchar(100) NOT NULL,
	`payload_hash` varchar(64) NOT NULL,
	`response` json NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `loyalty_operation_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `ux_loyalty_operation_key` UNIQUE(`user_id`,`operation`,`idempotency_key`)
);
--> statement-breakpoint
CREATE TABLE `merchant_benefits` (
	`id` int AUTO_INCREMENT NOT NULL,
	`merchant_id` int NOT NULL,
	`branch_id` int,
	`title` varchar(120) NOT NULL,
	`description` text NOT NULL,
	`type` enum('PRODUCT','DISCOUNT','MIXED') NOT NULL,
	`points` int NOT NULL,
	`value_cop` int NOT NULL,
	`min_purchase_cop` int NOT NULL,
	`stock` int,
	`per_user_limit` int NOT NULL,
	`starts_at` bigint,
	`ends_at` bigint,
	`active` boolean NOT NULL,
	`funding` enum('MERCHANT','EVGREEN') NOT NULL,
	CONSTRAINT `merchant_benefits_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_branches` (
	`id` int AUTO_INCREMENT NOT NULL,
	`merchant_id` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`city` varchar(100) NOT NULL,
	`address` varchar(240) NOT NULL,
	`station_id` int,
	`active` boolean NOT NULL,
	CONSTRAINT `merchant_branches_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_customer_codes` (
	`id` varchar(36) NOT NULL,
	`user_id` int NOT NULL,
	`code_hash` varchar(64) NOT NULL,
	`expires_at` bigint NOT NULL,
	CONSTRAINT `merchant_customer_codes_id` PRIMARY KEY(`id`),
	CONSTRAINT `ux_merchant_customer_hash` UNIQUE(`code_hash`)
);
--> statement-breakpoint
CREATE TABLE `merchant_funding_ledger` (
	`id` varchar(36) NOT NULL,
	`merchant_id` int NOT NULL,
	`redemption_id` varchar(36) NOT NULL,
	`operation` enum('APPLIED','REVERSED') NOT NULL,
	`funding` enum('MERCHANT','EVGREEN') NOT NULL,
	`value_cop` int NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `merchant_funding_ledger_id` PRIMARY KEY(`id`),
	CONSTRAINT `ux_merchant_funding_operation` UNIQUE(`redemption_id`,`operation`)
);
--> statement-breakpoint
CREATE TABLE `merchant_member_cards` (
	`user_id` int NOT NULL,
	`member_code` varchar(40) NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `merchant_member_cards_user_id` PRIMARY KEY(`user_id`),
	CONSTRAINT `ux_merchant_member_code` UNIQUE(`member_code`)
);
--> statement-breakpoint
CREATE TABLE `merchant_memberships` (
	`id` int AUTO_INCREMENT NOT NULL,
	`merchant_id` int NOT NULL,
	`user_id` int NOT NULL,
	`role` enum('OWNER','MANAGER','CASHIER','INTEGRATOR') NOT NULL,
	`branch_id` int,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` bigint NOT NULL,
	CONSTRAINT `merchant_memberships_id` PRIMARY KEY(`id`),
	CONSTRAINT `ux_merchant_member` UNIQUE(`merchant_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_operation_keys` (
	`id` varchar(36) NOT NULL,
	`merchant_id` int NOT NULL,
	`operation` varchar(30) NOT NULL,
	`idempotency_key` varchar(100) NOT NULL,
	`payload_hash` varchar(64) NOT NULL,
	`redemption_id` varchar(36) NOT NULL,
	`response` json NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `merchant_operation_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `ux_merchant_operation_key` UNIQUE(`merchant_id`,`operation`,`idempotency_key`)
);
--> statement-breakpoint
CREATE TABLE `merchant_point_holds` (
	`redemption_id` varchar(36) NOT NULL,
	`user_id` int NOT NULL,
	`merchant_id` int NOT NULL,
	`benefit_id` int NOT NULL,
	`points` int NOT NULL,
	`expires_at` bigint NOT NULL,
	CONSTRAINT `merchant_point_holds_redemption_id` PRIMARY KEY(`redemption_id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_redemptions` (
	`id` varchar(36) NOT NULL,
	`merchant_id` int NOT NULL,
	`merchant_name` varchar(120) NOT NULL,
	`user_id` int NOT NULL,
	`member_code` varchar(40) NOT NULL,
	`benefit_id` int NOT NULL,
	`branch_id` int,
	`snapshot` json NOT NULL,
	`purchase_cop` int NOT NULL,
	`order_reference` varchar(100) NOT NULL,
	`active_order_reference` varchar(100),
	`status` enum('REQUESTED','RESERVED','APPLIED','CANCELLED','EXPIRED','REVERSED') NOT NULL,
	`expires_at` bigint NOT NULL,
	`created_at` bigint NOT NULL,
	`applied_at` bigint,
	`stock_debited` boolean NOT NULL DEFAULT false,
	`reason` varchar(300),
	`receipt_id` varchar(36),
	CONSTRAINT `merchant_redemptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `ux_merchant_active_order` UNIQUE(`merchant_id`,`active_order_reference`)
);
--> statement-breakpoint
CREATE TABLE `merchant_reward_audit` (
	`id` varchar(36) NOT NULL,
	`merchant_id` int NOT NULL,
	`redemption_id` varchar(36),
	`action` varchar(40) NOT NULL,
	`actor` varchar(80) NOT NULL,
	`reason` varchar(300),
	`created_at` bigint NOT NULL,
	CONSTRAINT `merchant_reward_audit_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `merchants` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`type` enum('PHYSICAL','VIRTUAL','BOTH') NOT NULL,
	`status` enum('DRAFT','PENDING','ACTIVE','SUSPENDED') NOT NULL DEFAULT 'DRAFT',
	`tax_id` varchar(40) NOT NULL DEFAULT '',
	`contact_email` varchar(254) NOT NULL DEFAULT '',
	`phone` varchar(30) NOT NULL DEFAULT '',
	`city` varchar(100) NOT NULL DEFAULT '',
	`address` varchar(240) NOT NULL DEFAULT '',
	`website` varchar(400) NOT NULL DEFAULT '',
	`wizard_step` int NOT NULL DEFAULT 1,
	`review_note` text,
	`funding_approved` boolean NOT NULL DEFAULT false,
	`created_at` bigint NOT NULL,
	`updated_at` bigint NOT NULL,
	`reviewed_by` int,
	CONSTRAINT `merchants_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_integration_keys` (
	`id` varchar(36) NOT NULL,
	`merchant_id` int NOT NULL,
	`name` varchar(80) NOT NULL,
	`environment` enum('TEST','LIVE') NOT NULL,
	`prefix` varchar(24) NOT NULL,
	`key_hash` varchar(64) NOT NULL,
	`scopes` json NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`diagnostic` boolean NOT NULL DEFAULT false,
	`expires_at` bigint NOT NULL,
	`last_used_at` bigint,
	`created_at` bigint NOT NULL,
	CONSTRAINT `merchant_integration_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `merchant_integration_key_hash` UNIQUE(`key_hash`)
);
--> statement-breakpoint
CREATE TABLE `merchant_integration_outbox` (
	`id` varchar(36) NOT NULL,
	`merchant_id` int NOT NULL,
	`type` varchar(50) NOT NULL,
	`body` text NOT NULL,
	`webhook_url` varchar(400) NOT NULL,
	`secret_encrypted` text NOT NULL,
	`status` enum('PENDING','DELIVERED','DEAD') NOT NULL DEFAULT 'PENDING',
	`attempts` int NOT NULL DEFAULT 0,
	`next_attempt_at` bigint NOT NULL,
	`lease_id` varchar(36),
	`lease_until` bigint,
	`created_at` bigint NOT NULL,
	`expires_at` bigint NOT NULL,
	`delivered_at` bigint,
	`last_error` varchar(100),
	CONSTRAINT `merchant_integration_outbox_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_integration_rates` (
	`id` varchar(100) NOT NULL,
	`count` int NOT NULL,
	`expires_at` bigint NOT NULL,
	CONSTRAINT `merchant_integration_rates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_integration_sandbox` (
	`id` varchar(80) NOT NULL,
	`merchant_id` int NOT NULL,
	`key_id` varchar(36) NOT NULL,
	`state` json NOT NULL,
	`expires_at` bigint NOT NULL,
	CONSTRAINT `merchant_integration_sandbox_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_integration_settings` (
	`merchant_id` int NOT NULL,
	`webhook_url` varchar(400) NOT NULL DEFAULT '',
	`webhook_secret_encrypted` text,
	`webhook_version` varchar(36),
	`webhook_verified_at` bigint,
	`last_webhook_test_at` bigint,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `merchant_integration_settings_merchant_id` PRIMARY KEY(`merchant_id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_integration_tests` (
	`id` varchar(36) NOT NULL,
	`merchant_id` int NOT NULL,
	`kind` enum('AUTH','REDEEM','CANCEL','DUPLICATE','WEBHOOK') NOT NULL,
	`success` boolean NOT NULL,
	`detail` varchar(600) NOT NULL,
	`tested_at` bigint NOT NULL,
	`config_version` varchar(80) NOT NULL,
	CONSTRAINT `merchant_integration_tests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_rewards_automation` (
	`id` int NOT NULL,
	`schedule_cron_task_uid` varchar(65),
	CONSTRAINT `merchant_rewards_automation_id` PRIMARY KEY(`id`),
	CONSTRAINT `merchant_rewards_automation_schedule_cron_task_uid_unique` UNIQUE(`schedule_cron_task_uid`)
);
--> statement-breakpoint
CREATE INDEX `ix_merchant_benefit_tenant` ON `merchant_benefits` (`merchant_id`);--> statement-breakpoint
CREATE INDEX `ix_merchant_branch_tenant` ON `merchant_branches` (`merchant_id`);--> statement-breakpoint
CREATE INDEX `ix_merchant_customer_expiry` ON `merchant_customer_codes` (`expires_at`);--> statement-breakpoint
CREATE INDEX `ix_merchant_customer_user` ON `merchant_customer_codes` (`user_id`);--> statement-breakpoint
CREATE INDEX `ix_merchant_funding_tenant` ON `merchant_funding_ledger` (`merchant_id`);--> statement-breakpoint
CREATE INDEX `ix_merchant_member_user` ON `merchant_memberships` (`user_id`);--> statement-breakpoint
CREATE INDEX `ix_merchant_hold_user` ON `merchant_point_holds` (`user_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `ix_merchant_hold_benefit` ON `merchant_point_holds` (`benefit_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `ix_merchant_redemption_user` ON `merchant_redemptions` (`user_id`);--> statement-breakpoint
CREATE INDEX `ix_merchant_redemption_expiry` ON `merchant_redemptions` (`status`,`expires_at`);--> statement-breakpoint
CREATE INDEX `ix_merchant_redemption_benefit` ON `merchant_redemptions` (`benefit_id`);--> statement-breakpoint
CREATE INDEX `ix_merchant_audit_tenant` ON `merchant_reward_audit` (`merchant_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `merchant_integration_keys_merchant` ON `merchant_integration_keys` (`merchant_id`);--> statement-breakpoint
CREATE INDEX `merchant_integration_outbox_due` ON `merchant_integration_outbox` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `merchant_integration_outbox_expiry` ON `merchant_integration_outbox` (`expires_at`);--> statement-breakpoint
CREATE INDEX `merchant_integration_rates_expiry` ON `merchant_integration_rates` (`expires_at`);--> statement-breakpoint
CREATE INDEX `merchant_integration_sandbox_expiry` ON `merchant_integration_sandbox` (`expires_at`);--> statement-breakpoint
CREATE INDEX `merchant_integration_tests_latest` ON `merchant_integration_tests` (`merchant_id`,`kind`,`tested_at`);