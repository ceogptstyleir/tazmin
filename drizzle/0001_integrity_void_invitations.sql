CREATE TABLE `invitations` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`email` varchar(255) NOT NULL,
	`role` enum('admin','accountant','cashier','seller','viewer') NOT NULL,
	`tokenHash` varchar(64) NOT NULL,
	`invitedBy` varchar(36),
	`expiresAt` timestamp NOT NULL,
	`acceptedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `invitations_id` PRIMARY KEY(`id`),
	CONSTRAINT `invitations_tokenHash_unique` UNIQUE(`tokenHash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `loan_installments` MODIFY COLUMN `status` enum('pending','paid','void') NOT NULL DEFAULT 'pending';--> statement-breakpoint
ALTER TABLE `loans` MODIFY COLUMN `status` enum('active','settled','void') NOT NULL DEFAULT 'active';--> statement-breakpoint
ALTER TABLE `cash_entries` ADD `status` enum('posted','void') DEFAULT 'posted' NOT NULL;--> statement-breakpoint
ALTER TABLE `cash_entries` ADD `voidEntryId` varchar(36);--> statement-breakpoint
ALTER TABLE `loans` ADD `voidEntryId` varchar(36);--> statement-breakpoint
ALTER TABLE `settlements` ADD `status` enum('posted','void') DEFAULT 'posted' NOT NULL;--> statement-breakpoint
ALTER TABLE `settlements` ADD `voidEntryId` varchar(36);--> statement-breakpoint
ALTER TABLE `transfers` ADD `status` enum('posted','void') DEFAULT 'posted' NOT NULL;--> statement-breakpoint
ALTER TABLE `transfers` ADD `voidEntryId` varchar(36);--> statement-breakpoint
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `invitations_org_email_idx` ON `invitations` (`orgId`,`email`);--> statement-breakpoint
ALTER TABLE `memberships` DROP COLUMN `extraPermissions`;--> statement-breakpoint
ALTER TABLE `purchases` DROP COLUMN `locked`;--> statement-breakpoint
ALTER TABLE `sales` DROP COLUMN `isGroundGoods`;--> statement-breakpoint
ALTER TABLE `sales` DROP COLUMN `locked`;