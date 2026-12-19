-- Restaurant's own domain for the QR menu / order site
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "customDomain" VARCHAR(253);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "customDomainStatus" VARCHAR(16);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "customDomainProviderId" VARCHAR(64);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "customDomainRecords" JSONB;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "customDomainError" VARCHAR(300);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "customDomainCheckedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "tenants_customDomain_key" ON "tenants"("customDomain");
