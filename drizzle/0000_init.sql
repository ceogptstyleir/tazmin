CREATE TABLE `account` (
	`id` varchar(36) NOT NULL,
	`accountId` varchar(255) NOT NULL,
	`providerId` varchar(64) NOT NULL,
	`userId` varchar(36) NOT NULL,
	`accessToken` text,
	`refreshToken` text,
	`idToken` text,
	`accessTokenExpiresAt` timestamp,
	`refreshTokenExpiresAt` timestamp,
	`scope` text,
	`password` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `account_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`code` varchar(16) NOT NULL,
	`name` varchar(128) NOT NULL,
	`type` enum('asset','liability','equity','income','expense') NOT NULL,
	`subtype` varchar(32) NOT NULL,
	`isMoney` boolean NOT NULL DEFAULT false,
	`isSystem` boolean NOT NULL DEFAULT false,
	`isActive` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `accounts_id` PRIMARY KEY(`id`),
	CONSTRAINT `accounts_org_code_unique` UNIQUE(`orgId`,`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`userId` varchar(36),
	`action` varchar(64) NOT NULL,
	`entityType` varchar(32) NOT NULL,
	`entityId` varchar(36),
	`summary` varchar(500) NOT NULL,
	`meta` json,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `cash_entries` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`number` int NOT NULL,
	`kind` enum('bank_profit','salary','general_expense','other_income') NOT NULL,
	`title` varchar(255) NOT NULL,
	`amount` bigint NOT NULL,
	`date` date NOT NULL,
	`accountId` varchar(36) NOT NULL,
	`partyId` varchar(36),
	`description` varchar(500),
	`journalEntryId` varchar(36),
	`createdBy` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `cash_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `cash_entries_org_number_unique` UNIQUE(`orgId`,`number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `cheque_events` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`chequeId` varchar(36) NOT NULL,
	`fromStatus` enum('in_hand','deposited','cleared','bounced','returned','cashed','issued','paid','canceled'),
	`toStatus` enum('in_hand','deposited','cleared','bounced','returned','cashed','issued','paid','canceled') NOT NULL,
	`date` date NOT NULL,
	`note` varchar(255),
	`journalEntryId` varchar(36),
	`createdBy` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `cheque_events_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `cheques` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`direction` enum('received','issued') NOT NULL,
	`partyId` varchar(36) NOT NULL,
	`settlementId` varchar(36),
	`chequeNo` varchar(32) NOT NULL,
	`bankName` varchar(128) NOT NULL,
	`bankAccount` varchar(64),
	`amount` bigint NOT NULL,
	`dueDate` date NOT NULL,
	`status` enum('in_hand','deposited','cleared','bounced','returned','cashed','issued','paid','canceled') NOT NULL,
	`accountId` varchar(36),
	`description` varchar(500),
	`createdBy` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `cheques_id` PRIMARY KEY(`id`),
	CONSTRAINT `cheques_amount_positive` CHECK(`cheques`.`amount` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `doc_counters` (
	`orgId` varchar(36) NOT NULL,
	`kind` varchar(24) NOT NULL,
	`year` int NOT NULL,
	`nextNumber` int NOT NULL DEFAULT 1,
	CONSTRAINT `doc_counters_orgId_kind_year_pk` PRIMARY KEY(`orgId`,`kind`,`year`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `journal_entries` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`number` int NOT NULL,
	`date` date NOT NULL,
	`type` enum('opening','sale','purchase','storage_sale','receipt','payment','transfer','cheque','loan','loan_payment','cash_entry','profit_share','reversal') NOT NULL,
	`refType` varchar(24),
	`refId` varchar(36),
	`description` varchar(500) NOT NULL,
	`reversesId` varchar(36),
	`createdBy` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `journal_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `journal_entries_org_number_unique` UNIQUE(`orgId`,`number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `journal_lines` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`entryId` varchar(36) NOT NULL,
	`accountId` varchar(36) NOT NULL,
	`partyId` varchar(36),
	`debit` bigint NOT NULL DEFAULT 0,
	`credit` bigint NOT NULL DEFAULT 0,
	`memo` varchar(255),
	CONSTRAINT `journal_lines_id` PRIMARY KEY(`id`),
	CONSTRAINT `journal_lines_debit_nonneg` CHECK(`journal_lines`.`debit` >= 0),
	CONSTRAINT `journal_lines_credit_nonneg` CHECK(`journal_lines`.`credit` >= 0),
	CONSTRAINT `journal_lines_one_side` CHECK(`journal_lines`.`debit` = 0 OR `journal_lines`.`credit` = 0),
	CONSTRAINT `journal_lines_positive` CHECK(`journal_lines`.`debit` + `journal_lines`.`credit` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `loan_installments` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`loanId` varchar(36) NOT NULL,
	`seq` int unsigned NOT NULL,
	`dueDate` date NOT NULL,
	`principalAmount` bigint NOT NULL,
	`interestAmount` bigint NOT NULL DEFAULT 0,
	`status` enum('pending','paid') NOT NULL DEFAULT 'pending',
	`paidDate` date,
	`accountId` varchar(36),
	`journalEntryId` varchar(36),
	CONSTRAINT `loan_installments_id` PRIMARY KEY(`id`),
	CONSTRAINT `loan_installments_loan_seq_unique` UNIQUE(`loanId`,`seq`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `loans` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`title` varchar(255) NOT NULL,
	`lender` varchar(255) NOT NULL,
	`principal` bigint NOT NULL,
	`installmentCount` int unsigned NOT NULL,
	`accountId` varchar(36) NOT NULL,
	`date` date NOT NULL,
	`status` enum('active','settled') NOT NULL DEFAULT 'active',
	`description` varchar(500),
	`journalEntryId` varchar(36),
	`createdBy` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `loans_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `memberships` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`userId` varchar(36) NOT NULL,
	`role` enum('owner','admin','accountant','cashier','seller','viewer') NOT NULL DEFAULT 'seller',
	`extraPermissions` json,
	`isActive` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `memberships_id` PRIMARY KEY(`id`),
	CONSTRAINT `memberships_org_user_unique` UNIQUE(`orgId`,`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` varchar(36) NOT NULL,
	`name` varchar(255) NOT NULL,
	`phone` varchar(32),
	`address` text,
	`settings` json NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `organizations_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `parties` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`kind` enum('customer','supplier','partner','employee','other') NOT NULL,
	`name` varchar(255) NOT NULL,
	`phone` varchar(32),
	`nationalId` varchar(32),
	`address` text,
	`note` text,
	`openingBalance` bigint NOT NULL DEFAULT 0,
	`isActive` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `parties_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `products` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`name` varchar(255) NOT NULL,
	`unit` enum('kg','box','crate','count') NOT NULL DEFAULT 'kg',
	`defaultCommissionBps` int unsigned NOT NULL DEFAULT 0,
	`defaultLaborPerKg` bigint NOT NULL DEFAULT 0,
	`isActive` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `products_id` PRIMARY KEY(`id`),
	CONSTRAINT `products_org_name_unique` UNIQUE(`orgId`,`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `purchase_expenses` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`purchaseId` varchar(36) NOT NULL,
	`title` varchar(255) NOT NULL,
	`amount` bigint NOT NULL,
	`expenseDate` date NOT NULL,
	`paymentMethod` enum('cash','bank','cheque') NOT NULL DEFAULT 'cash',
	`accountId` varchar(36),
	`chequeId` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `purchase_expenses_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `purchase_items` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`purchaseId` varchar(36) NOT NULL,
	`productId` varchar(36),
	`description` varchar(255) NOT NULL,
	`count` int unsigned NOT NULL DEFAULT 0,
	`grossWeightG` bigint NOT NULL DEFAULT 0,
	`tareWeightG` bigint NOT NULL DEFAULT 0,
	`netWeightG` bigint NOT NULL DEFAULT 0,
	`unitPrice` bigint NOT NULL DEFAULT 0,
	`lineTotal` bigint NOT NULL DEFAULT 0,
	`sortOrder` int NOT NULL DEFAULT 0,
	CONSTRAINT `purchase_items_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `purchase_partners` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`purchaseId` varchar(36) NOT NULL,
	`partnerId` varchar(36) NOT NULL,
	`shareBps` int unsigned NOT NULL,
	`shareAmount` bigint NOT NULL,
	CONSTRAINT `purchase_partners_id` PRIMARY KEY(`id`),
	CONSTRAINT `purchase_partners_unique` UNIQUE(`purchaseId`,`partnerId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `purchases` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`number` int NOT NULL,
	`kind` enum('trade','storage') NOT NULL DEFAULT 'trade',
	`supplierId` varchar(36) NOT NULL,
	`date` date NOT NULL,
	`subtotal` bigint NOT NULL DEFAULT 0,
	`expenseTotal` bigint NOT NULL DEFAULT 0,
	`total` bigint NOT NULL DEFAULT 0,
	`notes` text,
	`locked` boolean NOT NULL DEFAULT false,
	`status` enum('posted','void') NOT NULL DEFAULT 'posted',
	`journalEntryId` varchar(36),
	`voidEntryId` varchar(36),
	`createdBy` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `purchases_id` PRIMARY KEY(`id`),
	CONSTRAINT `purchases_org_number_unique` UNIQUE(`orgId`,`number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `sale_expenses` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`saleId` varchar(36) NOT NULL,
	`title` varchar(255) NOT NULL,
	`amount` bigint NOT NULL,
	`expenseDate` date NOT NULL,
	`paymentMethod` enum('cash','bank','cheque') NOT NULL DEFAULT 'cash',
	`accountId` varchar(36),
	`chequeId` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `sale_expenses_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `sale_items` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`saleId` varchar(36) NOT NULL,
	`productId` varchar(36),
	`description` varchar(255) NOT NULL,
	`count` int unsigned NOT NULL DEFAULT 0,
	`grossWeightG` bigint NOT NULL DEFAULT 0,
	`tareWeightG` bigint NOT NULL DEFAULT 0,
	`netWeightG` bigint NOT NULL DEFAULT 0,
	`unitPrice` bigint NOT NULL DEFAULT 0,
	`lineTotal` bigint NOT NULL DEFAULT 0,
	`commissionBps` int unsigned NOT NULL DEFAULT 0,
	`commissionAmount` bigint NOT NULL DEFAULT 0,
	`laborAmount` bigint NOT NULL DEFAULT 0,
	`sortOrder` int NOT NULL DEFAULT 0,
	CONSTRAINT `sale_items_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `sale_partners` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`saleId` varchar(36) NOT NULL,
	`partnerId` varchar(36) NOT NULL,
	`shareBps` int unsigned NOT NULL,
	`shareAmount` bigint NOT NULL,
	CONSTRAINT `sale_partners_id` PRIMARY KEY(`id`),
	CONSTRAINT `sale_partners_unique` UNIQUE(`saleId`,`partnerId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `sales` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`number` int NOT NULL,
	`kind` enum('commission','trade','storage') NOT NULL DEFAULT 'commission',
	`customerId` varchar(36) NOT NULL,
	`supplierId` varchar(36),
	`lotId` varchar(36),
	`date` date NOT NULL,
	`saleType` enum('cash','credit') NOT NULL DEFAULT 'credit',
	`mode` enum('count','net_weight','count_net_weight','container_gross_net') NOT NULL DEFAULT 'net_weight',
	`isGroundGoods` boolean NOT NULL DEFAULT false,
	`subtotal` bigint NOT NULL DEFAULT 0,
	`commissionTotal` bigint NOT NULL DEFAULT 0,
	`laborTotal` bigint NOT NULL DEFAULT 0,
	`expenseTotal` bigint NOT NULL DEFAULT 0,
	`rounding` bigint NOT NULL DEFAULT 0,
	`netTotal` bigint NOT NULL DEFAULT 0,
	`costTotal` bigint NOT NULL DEFAULT 0,
	`notes` text,
	`locked` boolean NOT NULL DEFAULT false,
	`status` enum('posted','void') NOT NULL DEFAULT 'posted',
	`shareToken` varchar(64),
	`journalEntryId` varchar(36),
	`voidEntryId` varchar(36),
	`createdBy` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `sales_id` PRIMARY KEY(`id`),
	CONSTRAINT `sales_org_number_unique` UNIQUE(`orgId`,`number`),
	CONSTRAINT `sales_share_token_unique` UNIQUE(`shareToken`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `session` (
	`id` varchar(36) NOT NULL,
	`expiresAt` timestamp NOT NULL,
	`token` varchar(255) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	`ipAddress` varchar(64),
	`userAgent` text,
	`userId` varchar(36) NOT NULL,
	CONSTRAINT `session_id` PRIMARY KEY(`id`),
	CONSTRAINT `session_token_unique` UNIQUE(`token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `settlements` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`number` int NOT NULL,
	`kind` enum('receipt','payment') NOT NULL,
	`partyId` varchar(36) NOT NULL,
	`date` date NOT NULL,
	`cashAmount` bigint NOT NULL DEFAULT 0,
	`chequeAmount` bigint NOT NULL DEFAULT 0,
	`transferAmount` bigint NOT NULL DEFAULT 0,
	`accountId` varchar(36),
	`description` varchar(500),
	`journalEntryId` varchar(36),
	`createdBy` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `settlements_id` PRIMARY KEY(`id`),
	CONSTRAINT `settlements_org_number_unique` UNIQUE(`orgId`,`number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `storage_lots` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`lotNo` varchar(32) NOT NULL,
	`title` varchar(255) NOT NULL,
	`supplierId` varchar(36) NOT NULL,
	`productId` varchar(36),
	`productName` varchar(255) NOT NULL,
	`date` date NOT NULL,
	`inboundWeightG` bigint NOT NULL,
	`remainingWeightG` bigint NOT NULL,
	`costTotal` bigint NOT NULL,
	`remainingCost` bigint NOT NULL DEFAULT 0,
	`avgCostPerKg` bigint NOT NULL,
	`expensesTotal` bigint NOT NULL DEFAULT 0,
	`purchaseId` varchar(36),
	`status` enum('open','closed') NOT NULL DEFAULT 'open',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `storage_lots_id` PRIMARY KEY(`id`),
	CONSTRAINT `storage_lots_org_no_unique` UNIQUE(`orgId`,`lotNo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `transfers` (
	`id` varchar(36) NOT NULL,
	`orgId` varchar(36) NOT NULL,
	`number` int NOT NULL,
	`date` date NOT NULL,
	`fromAccountId` varchar(36) NOT NULL,
	`toAccountId` varchar(36) NOT NULL,
	`amount` bigint NOT NULL,
	`description` varchar(500),
	`journalEntryId` varchar(36),
	`createdBy` varchar(36),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `transfers_id` PRIMARY KEY(`id`),
	CONSTRAINT `transfers_org_number_unique` UNIQUE(`orgId`,`number`),
	CONSTRAINT `transfers_amount_positive` CHECK(`transfers`.`amount` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `user` (
	`id` varchar(36) NOT NULL,
	`name` varchar(255) NOT NULL,
	`email` varchar(255) NOT NULL,
	`emailVerified` boolean NOT NULL DEFAULT false,
	`image` text,
	`role` varchar(16) NOT NULL DEFAULT 'user',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `user_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_email_unique` UNIQUE(`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `verification` (
	`id` varchar(36) NOT NULL,
	`identifier` varchar(255) NOT NULL,
	`value` text NOT NULL,
	`expiresAt` timestamp NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `verification_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `account` ADD CONSTRAINT `account_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `accounts` ADD CONSTRAINT `accounts_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cash_entries` ADD CONSTRAINT `cash_entries_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cash_entries` ADD CONSTRAINT `cash_entries_accountId_accounts_id_fk` FOREIGN KEY (`accountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cash_entries` ADD CONSTRAINT `cash_entries_partyId_parties_id_fk` FOREIGN KEY (`partyId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cash_entries` ADD CONSTRAINT `cash_entries_journalEntryId_journal_entries_id_fk` FOREIGN KEY (`journalEntryId`) REFERENCES `journal_entries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cheque_events` ADD CONSTRAINT `cheque_events_chequeId_cheques_id_fk` FOREIGN KEY (`chequeId`) REFERENCES `cheques`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cheque_events` ADD CONSTRAINT `cheque_events_journalEntryId_journal_entries_id_fk` FOREIGN KEY (`journalEntryId`) REFERENCES `journal_entries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cheques` ADD CONSTRAINT `cheques_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cheques` ADD CONSTRAINT `cheques_partyId_parties_id_fk` FOREIGN KEY (`partyId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cheques` ADD CONSTRAINT `cheques_settlementId_settlements_id_fk` FOREIGN KEY (`settlementId`) REFERENCES `settlements`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cheques` ADD CONSTRAINT `cheques_accountId_accounts_id_fk` FOREIGN KEY (`accountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD CONSTRAINT `journal_entries_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_entryId_journal_entries_id_fk` FOREIGN KEY (`entryId`) REFERENCES `journal_entries`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_accountId_accounts_id_fk` FOREIGN KEY (`accountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `journal_lines` ADD CONSTRAINT `journal_lines_partyId_parties_id_fk` FOREIGN KEY (`partyId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_installments` ADD CONSTRAINT `loan_installments_loanId_loans_id_fk` FOREIGN KEY (`loanId`) REFERENCES `loans`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_installments` ADD CONSTRAINT `loan_installments_accountId_accounts_id_fk` FOREIGN KEY (`accountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_installments` ADD CONSTRAINT `loan_installments_journalEntryId_journal_entries_id_fk` FOREIGN KEY (`journalEntryId`) REFERENCES `journal_entries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loans` ADD CONSTRAINT `loans_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loans` ADD CONSTRAINT `loans_accountId_accounts_id_fk` FOREIGN KEY (`accountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loans` ADD CONSTRAINT `loans_journalEntryId_journal_entries_id_fk` FOREIGN KEY (`journalEntryId`) REFERENCES `journal_entries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `parties` ADD CONSTRAINT `parties_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `products` ADD CONSTRAINT `products_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_expenses` ADD CONSTRAINT `purchase_expenses_purchaseId_purchases_id_fk` FOREIGN KEY (`purchaseId`) REFERENCES `purchases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_expenses` ADD CONSTRAINT `purchase_expenses_accountId_accounts_id_fk` FOREIGN KEY (`accountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD CONSTRAINT `purchase_items_purchaseId_purchases_id_fk` FOREIGN KEY (`purchaseId`) REFERENCES `purchases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_items` ADD CONSTRAINT `purchase_items_productId_products_id_fk` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_partners` ADD CONSTRAINT `purchase_partners_purchaseId_purchases_id_fk` FOREIGN KEY (`purchaseId`) REFERENCES `purchases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchase_partners` ADD CONSTRAINT `purchase_partners_partnerId_parties_id_fk` FOREIGN KEY (`partnerId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_supplierId_parties_id_fk` FOREIGN KEY (`supplierId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_journalEntryId_journal_entries_id_fk` FOREIGN KEY (`journalEntryId`) REFERENCES `journal_entries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_expenses` ADD CONSTRAINT `sale_expenses_saleId_sales_id_fk` FOREIGN KEY (`saleId`) REFERENCES `sales`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_expenses` ADD CONSTRAINT `sale_expenses_accountId_accounts_id_fk` FOREIGN KEY (`accountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_items` ADD CONSTRAINT `sale_items_saleId_sales_id_fk` FOREIGN KEY (`saleId`) REFERENCES `sales`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_items` ADD CONSTRAINT `sale_items_productId_products_id_fk` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_partners` ADD CONSTRAINT `sale_partners_saleId_sales_id_fk` FOREIGN KEY (`saleId`) REFERENCES `sales`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sale_partners` ADD CONSTRAINT `sale_partners_partnerId_parties_id_fk` FOREIGN KEY (`partnerId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_customerId_parties_id_fk` FOREIGN KEY (`customerId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_supplierId_parties_id_fk` FOREIGN KEY (`supplierId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_lotId_storage_lots_id_fk` FOREIGN KEY (`lotId`) REFERENCES `storage_lots`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales` ADD CONSTRAINT `sales_journalEntryId_journal_entries_id_fk` FOREIGN KEY (`journalEntryId`) REFERENCES `journal_entries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `session` ADD CONSTRAINT `session_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settlements` ADD CONSTRAINT `settlements_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settlements` ADD CONSTRAINT `settlements_partyId_parties_id_fk` FOREIGN KEY (`partyId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settlements` ADD CONSTRAINT `settlements_accountId_accounts_id_fk` FOREIGN KEY (`accountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settlements` ADD CONSTRAINT `settlements_journalEntryId_journal_entries_id_fk` FOREIGN KEY (`journalEntryId`) REFERENCES `journal_entries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `storage_lots` ADD CONSTRAINT `storage_lots_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `storage_lots` ADD CONSTRAINT `storage_lots_supplierId_parties_id_fk` FOREIGN KEY (`supplierId`) REFERENCES `parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `storage_lots` ADD CONSTRAINT `storage_lots_productId_products_id_fk` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `storage_lots` ADD CONSTRAINT `storage_lots_purchaseId_purchases_id_fk` FOREIGN KEY (`purchaseId`) REFERENCES `purchases`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transfers` ADD CONSTRAINT `transfers_orgId_organizations_id_fk` FOREIGN KEY (`orgId`) REFERENCES `organizations`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transfers` ADD CONSTRAINT `transfers_fromAccountId_accounts_id_fk` FOREIGN KEY (`fromAccountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transfers` ADD CONSTRAINT `transfers_toAccountId_accounts_id_fk` FOREIGN KEY (`toAccountId`) REFERENCES `accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transfers` ADD CONSTRAINT `transfers_journalEntryId_journal_entries_id_fk` FOREIGN KEY (`journalEntryId`) REFERENCES `journal_entries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `account_user_idx` ON `account` (`userId`);--> statement-breakpoint
CREATE INDEX `accounts_org_subtype_idx` ON `accounts` (`orgId`,`subtype`);--> statement-breakpoint
CREATE INDEX `audit_org_created_idx` ON `audit_logs` (`orgId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `cash_entries_org_date_idx` ON `cash_entries` (`orgId`,`date`);--> statement-breakpoint
CREATE INDEX `cheque_events_cheque_idx` ON `cheque_events` (`chequeId`);--> statement-breakpoint
CREATE INDEX `cheques_org_status_due_idx` ON `cheques` (`orgId`,`status`,`dueDate`);--> statement-breakpoint
CREATE INDEX `cheques_org_party_idx` ON `cheques` (`orgId`,`partyId`);--> statement-breakpoint
CREATE INDEX `journal_entries_org_date_idx` ON `journal_entries` (`orgId`,`date`);--> statement-breakpoint
CREATE INDEX `journal_entries_org_ref_idx` ON `journal_entries` (`orgId`,`refType`,`refId`);--> statement-breakpoint
CREATE INDEX `journal_lines_entry_idx` ON `journal_lines` (`entryId`);--> statement-breakpoint
CREATE INDEX `journal_lines_org_account_idx` ON `journal_lines` (`orgId`,`accountId`);--> statement-breakpoint
CREATE INDEX `journal_lines_org_party_idx` ON `journal_lines` (`orgId`,`partyId`);--> statement-breakpoint
CREATE INDEX `loan_installments_org_due_idx` ON `loan_installments` (`orgId`,`status`,`dueDate`);--> statement-breakpoint
CREATE INDEX `loans_org_status_idx` ON `loans` (`orgId`,`status`);--> statement-breakpoint
CREATE INDEX `memberships_user_idx` ON `memberships` (`userId`);--> statement-breakpoint
CREATE INDEX `parties_org_kind_name_idx` ON `parties` (`orgId`,`kind`,`name`);--> statement-breakpoint
CREATE INDEX `purchase_expenses_purchase_idx` ON `purchase_expenses` (`purchaseId`);--> statement-breakpoint
CREATE INDEX `purchase_items_purchase_idx` ON `purchase_items` (`purchaseId`);--> statement-breakpoint
CREATE INDEX `purchases_org_date_idx` ON `purchases` (`orgId`,`date`);--> statement-breakpoint
CREATE INDEX `purchases_org_supplier_idx` ON `purchases` (`orgId`,`supplierId`);--> statement-breakpoint
CREATE INDEX `sale_expenses_sale_idx` ON `sale_expenses` (`saleId`);--> statement-breakpoint
CREATE INDEX `sale_items_sale_idx` ON `sale_items` (`saleId`);--> statement-breakpoint
CREATE INDEX `sales_org_date_idx` ON `sales` (`orgId`,`date`);--> statement-breakpoint
CREATE INDEX `sales_org_customer_idx` ON `sales` (`orgId`,`customerId`);--> statement-breakpoint
CREATE INDEX `sales_org_supplier_idx` ON `sales` (`orgId`,`supplierId`);--> statement-breakpoint
CREATE INDEX `sales_org_kind_status_idx` ON `sales` (`orgId`,`kind`,`status`);--> statement-breakpoint
CREATE INDEX `session_user_idx` ON `session` (`userId`);--> statement-breakpoint
CREATE INDEX `settlements_org_date_idx` ON `settlements` (`orgId`,`date`);--> statement-breakpoint
CREATE INDEX `settlements_org_party_idx` ON `settlements` (`orgId`,`partyId`);--> statement-breakpoint
CREATE INDEX `storage_lots_org_status_idx` ON `storage_lots` (`orgId`,`status`);--> statement-breakpoint
CREATE INDEX `transfers_org_date_idx` ON `transfers` (`orgId`,`date`);