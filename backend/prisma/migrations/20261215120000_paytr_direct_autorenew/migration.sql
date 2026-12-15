-- @doctor:idempotent verified=only CREATE TABLE/INDEX IF NOT EXISTS and ADD COLUMN IF NOT EXISTS; the one FK is wrapped in DO/EXCEPTION duplicate_object. Re-running converges to the same state; no existing row is modified.
--
-- 20261215120000_paytr_direct_autorenew
-- PayTR moved the store to "Direkt API + Non3D"; the iFrame API is refused.
--   1. paytr_payment_sessions — our hosted /pay/:id page (card goes browser → PayTR).
--   2. tenant_billing_profiles — stored-card tokens (encrypted) + auto-renew flag.
--   3. renewal_cycles — auto-charge attempt bookkeeping.
--   4. checkout_intents.consentSource — marks unattended auto-renew charges.
--
-- Table names snake_case: CI uses `prisma db push` and never runs this SQL.

CREATE TABLE IF NOT EXISTS "paytr_payment_sessions" (
    "id"              TEXT NOT NULL,
    "merchantOid"     TEXT NOT NULL,
    "tenantId"        TEXT,
    "purpose"         TEXT NOT NULL,
    "amountCents"     INTEGER NOT NULL,
    "currency"        TEXT NOT NULL DEFAULT 'TRY',
    "email"           TEXT NOT NULL,
    "userName"        TEXT NOT NULL,
    "userAddress"     TEXT NOT NULL,
    "userPhone"       TEXT NOT NULL,
    "basketJson"      JSONB NOT NULL,
    "okUrl"           TEXT NOT NULL,
    "failUrl"         TEXT NOT NULL,
    "offerStoreCard"  BOOLEAN NOT NULL DEFAULT false,
    "storeCardChosen" BOOLEAN,
    "renewalCents"    INTEGER,
    "renewalChargeAt" TIMESTAMP(3),
    "utokenEnc"       TEXT,
    "clientIp"        TEXT,
    "status"          TEXT NOT NULL DEFAULT 'created',
    "expiresAt"       TIMESTAMP(3) NOT NULL,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,
    CONSTRAINT "paytr_payment_sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "paytr_payment_sessions_merchantOid_key" ON "paytr_payment_sessions"("merchantOid");
CREATE INDEX IF NOT EXISTS "paytr_payment_sessions_tenantId_idx" ON "paytr_payment_sessions"("tenantId");
CREATE INDEX IF NOT EXISTS "paytr_payment_sessions_status_expiresAt_idx" ON "paytr_payment_sessions"("status", "expiresAt");

CREATE TABLE IF NOT EXISTS "tenant_billing_profiles" (
    "id"              TEXT NOT NULL,
    "tenantId"        TEXT NOT NULL,
    "autoRenew"       BOOLEAN NOT NULL DEFAULT false,
    "billingInterval" TEXT NOT NULL DEFAULT 'annual',
    "provider"        TEXT NOT NULL DEFAULT 'paytr',
    "utokenEnc"       TEXT,
    "ctokenEnc"       TEXT,
    "cardLast4"       TEXT,
    "cardBrand"       TEXT,
    "cardBank"        TEXT,
    "cardExpMonth"    TEXT,
    "cardExpYear"     TEXT,
    "cardRequireCvv"  BOOLEAN NOT NULL DEFAULT false,
    "cardSavedAt"     TIMESTAMP(3),
    "cardIp"          TEXT,
    "consentAt"       TIMESTAMP(3),
    "cardSourceOid"   TEXT,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tenant_billing_profiles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "tenant_billing_profiles_tenantId_key" ON "tenant_billing_profiles"("tenantId");
DO $$ BEGIN
    ALTER TABLE "tenant_billing_profiles"
        ADD CONSTRAINT "tenant_billing_profiles_tenantId_fkey"
        FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "renewal_cycles" ADD COLUMN IF NOT EXISTS "autoChargeAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "renewal_cycles" ADD COLUMN IF NOT EXISTS "lastAutoChargeAt" TIMESTAMP(3);
ALTER TABLE "renewal_cycles" ADD COLUMN IF NOT EXISTS "nextAutoChargeAt" TIMESTAMP(3);
ALTER TABLE "renewal_cycles" ADD COLUMN IF NOT EXISTS "lastAutoChargeError" TEXT;
ALTER TABLE "renewal_cycles" ADD COLUMN IF NOT EXISTS "autoChargeReceiptSentAt" TIMESTAMP(3);

ALTER TABLE "checkout_intents" ADD COLUMN IF NOT EXISTS "consentSource" TEXT;
