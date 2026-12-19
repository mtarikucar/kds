-- Çarkıfelek (spin the wheel)
ALTER TABLE "pos_settings" ADD COLUMN IF NOT EXISTS "wheelSettings" JSONB;

CREATE TABLE IF NOT EXISTS "wheel_spins" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "prizeLabel" VARCHAR(60) NOT NULL,
    "isWin" BOOLEAN NOT NULL,
    "code" VARCHAR(12),
    "status" VARCHAR(12) NOT NULL DEFAULT 'ISSUED',
    "expiresAt" TIMESTAMP(3),
    "redeemedAt" TIMESTAMP(3),
    "redeemedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wheel_spins_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "wheel_spins_tenantId_code_key" ON "wheel_spins"("tenantId", "code");
CREATE INDEX IF NOT EXISTS "wheel_spins_customerId_createdAt_idx" ON "wheel_spins"("customerId", "createdAt");
CREATE INDEX IF NOT EXISTS "wheel_spins_tenantId_createdAt_idx" ON "wheel_spins"("tenantId", "createdAt");
DO $$ BEGIN
  ALTER TABLE "wheel_spins" ADD CONSTRAINT "wheel_spins_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
