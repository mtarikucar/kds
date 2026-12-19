-- Damga kartı (stamp card)
ALTER TABLE "pos_settings" ADD COLUMN IF NOT EXISTS "stampCardSettings" JSONB;

ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "stampCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "stampCode" VARCHAR(12);
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "memberTokenHash" VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS "customers_memberTokenHash_key" ON "customers"("memberTokenHash");
CREATE UNIQUE INDEX IF NOT EXISTS "customers_tenantId_stampCode_key" ON "customers"("tenantId", "stampCode");

CREATE TABLE IF NOT EXISTS "stamp_transactions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" VARCHAR(16) NOT NULL,
    "delta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "orderId" TEXT,
    "userId" TEXT,
    "note" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stamp_transactions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "stamp_transactions_customerId_orderId_type_key" ON "stamp_transactions"("customerId", "orderId", "type");
CREATE INDEX IF NOT EXISTS "stamp_transactions_tenantId_createdAt_idx" ON "stamp_transactions"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "stamp_transactions_customerId_idx" ON "stamp_transactions"("customerId");
DO $$ BEGIN
  ALTER TABLE "stamp_transactions" ADD CONSTRAINT "stamp_transactions_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
