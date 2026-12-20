-- Domains bought through HummyTummy (Cloudflare Registrar). One per tenant.
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "registeredDomain" VARCHAR(253);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "registeredDomainStatus" VARCHAR(16);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "registeredDomainError" VARCHAR(300);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "registeredDomainCostCents" INTEGER;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "registeredDomainAt" TIMESTAMP(3);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "registeredDomainExpiresAt" TIMESTAMP(3);
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "registeredDomainAutoRenew" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "registeredDomainUpdatedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "tenants_registeredDomain_key" ON "tenants"("registeredDomain");
