-- Signup verification, WhatsApp follow-up leg, demo bookings. Additive only.
-- Multi-column ALTERs are split into single statements (TiDB rejects them).

-- AlterTable
ALTER TABLE `tenants` ADD COLUMN `waFollowUpSentAt` DATETIME(3) NULL;
ALTER TABLE `tenants` ADD COLUMN `waFollowUpStep` INTEGER NOT NULL DEFAULT 0;
ALTER TABLE `tenants` ADD COLUMN `whatsappOptInAt` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `users` ADD COLUMN `emailVerifiedAt` DATETIME(3) NULL;
ALTER TABLE `users` ADD COLUMN `phone` VARCHAR(191) NULL;
ALTER TABLE `users` ADD COLUMN `phoneVerifiedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `signup_verifications` (
    `id` VARCHAR(191) NOT NULL,
    `tokenHash` VARCHAR(191) NOT NULL,
    `restaurantName` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `passwordHash` VARCHAR(191) NOT NULL,
    `whatsappOptIn` BOOLEAN NOT NULL DEFAULT false,
    `emailCodeHash` VARCHAR(191) NULL,
    `phoneCodeHash` VARCHAR(191) NULL,
    `emailAttempts` INTEGER NOT NULL DEFAULT 0,
    `phoneAttempts` INTEGER NOT NULL DEFAULT 0,
    `emailVerifiedAt` DATETIME(3) NULL,
    `phoneVerifiedAt` DATETIME(3) NULL,
    `sendCount` INTEGER NOT NULL DEFAULT 1,
    `lastSentAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `signup_verifications_tokenHash_key`(`tokenHash`),
    INDEX `signup_verifications_email_idx`(`email`),
    INDEX `signup_verifications_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `demo_bookings` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NULL,
    `name` VARCHAR(191) NOT NULL,
    `restaurant` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NULL,
    `preferredDate` DATE NOT NULL,
    `preferredSlot` VARCHAR(191) NOT NULL,
    `notes` TEXT NULL,
    `status` ENUM('NEW', 'CONTACTED', 'SCHEDULED', 'DONE', 'WON', 'LOST') NOT NULL DEFAULT 'NEW',
    `teamNotes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `demo_bookings_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `demo_bookings_tenantId_idx`(`tenantId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `demo_bookings` ADD CONSTRAINT `demo_bookings_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenants`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
