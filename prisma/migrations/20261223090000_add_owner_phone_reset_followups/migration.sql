ALTER TABLE `tenants` ADD COLUMN `ownerPhone` VARCHAR(191) NULL;

-- The follow-up step now counts into a new 14-email sequence. Restaurants that
-- never received an email start it from the first one.
UPDATE `tenants` SET `trialFollowUpStep` = 0 WHERE `trialFollowUpSentAt` IS NULL;
