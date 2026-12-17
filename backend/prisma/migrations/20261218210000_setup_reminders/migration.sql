-- Setup reminder emails for businesses that signed up but never set up
ALTER TABLE "tenants" ADD COLUMN "setupRemindersSent" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "tenants" ADD COLUMN "lastSetupReminderAt" TIMESTAMP(3);
