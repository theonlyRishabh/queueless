-- Notification delivery processing state + provider template name + attempts default

ALTER TYPE "DeliveryStatus" ADD VALUE IF NOT EXISTS 'PROCESSING';

ALTER TABLE "notification_deliveries"
  ADD COLUMN IF NOT EXISTS "provider_template_name" TEXT;

ALTER TABLE "notification_deliveries"
  ALTER COLUMN "attempts" SET DEFAULT 0;
