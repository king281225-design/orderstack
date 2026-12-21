-- Opt-in automatic win-back (src/lib/data/winback-automation.ts). Single-column statements for TiDB safety.
ALTER TABLE `tenants` ADD COLUMN `autoWinBackEnabled` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `tenants` ADD COLUMN `autoWinBackDays` INTEGER NOT NULL DEFAULT 30;
ALTER TABLE `tenants` ADD COLUMN `autoWinBackDiscountType` ENUM('PERCENT', 'FIXED') NOT NULL DEFAULT 'PERCENT';
ALTER TABLE `tenants` ADD COLUMN `autoWinBackDiscountValue` INTEGER NOT NULL DEFAULT 10;
ALTER TABLE `tenants` ADD COLUMN `autoWinBackExpiryDays` INTEGER NOT NULL DEFAULT 14;
ALTER TABLE `tenants` ADD COLUMN `autoWinBackMinOrderCents` INTEGER NOT NULL DEFAULT 0;
ALTER TABLE `customers` ADD COLUMN `lastWinBackSentAt` DATETIME(3) NULL;
