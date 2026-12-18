-- One free AI menu import for every new business (onboarding)
ALTER TABLE "tenants" ADD COLUMN "welcomeMenuImportUsedAt" TIMESTAMP(3);
