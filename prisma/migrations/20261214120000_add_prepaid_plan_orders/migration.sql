-- AlterTable
ALTER TABLE `tenants` ADD COLUMN `prepaidMonths` INTEGER NULL;

-- AlterTable
ALTER TABLE `tenants` ADD COLUMN `prepaidPriceCents` INTEGER NULL;

-- CreateTable
CREATE TABLE `plan_orders` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `tier` ENUM('STARTER', 'ADVANCED', 'BUSINESS') NOT NULL,
    `months` INTEGER NOT NULL,
    `couponCode` VARCHAR(191) NULL,
    `originalPriceCents` INTEGER NOT NULL,
    `discountCents` INTEGER NOT NULL DEFAULT 0,
    `finalPriceCents` INTEGER NOT NULL,
    `razorpayOrderId` VARCHAR(191) NOT NULL,
    `razorpayPaymentId` VARCHAR(191) NULL,
    `status` ENUM('PENDING', 'PAID') NOT NULL DEFAULT 'PENDING',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `paidAt` DATETIME(3) NULL,

    UNIQUE INDEX `plan_orders_razorpayOrderId_key`(`razorpayOrderId`),
    INDEX `plan_orders_tenantId_idx`(`tenantId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `plan_orders` ADD CONSTRAINT `plan_orders_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
