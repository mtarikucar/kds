-- Cari hesap (veresiye): per-customer running balance + ledger.
ALTER TABLE "customers"
  ADD COLUMN "accountBalance" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN "creditLimit" DECIMAL(14,2);

CREATE TABLE "customer_account_entries" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "balanceAfter" DECIMAL(14,2) NOT NULL,
  "method" TEXT,
  "orderId" TEXT,
  "paymentId" TEXT,
  "note" TEXT,
  "createdById" TEXT,
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_account_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_account_entries_tenantId_customerId_idempotencyKey_key"
  ON "customer_account_entries"("tenantId", "customerId", "idempotencyKey");
CREATE INDEX "customer_account_entries_tenantId_customerId_createdAt_idx"
  ON "customer_account_entries"("tenantId", "customerId", "createdAt");
CREATE INDEX "customer_account_entries_paymentId_idx"
  ON "customer_account_entries"("paymentId");

ALTER TABLE "customer_account_entries"
  ADD CONSTRAINT "customer_account_entries_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
