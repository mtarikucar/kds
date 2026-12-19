-- Legal e-Arşiv / e-Fatura for HummyTummy's OWN sales (packages, kontör,
-- hardware), issued through HummyTummy's NES account. Additive and idempotent.
ALTER TABLE "tenant_invoices" ADD COLUMN IF NOT EXISTS "eDocumentStatus" TEXT;
ALTER TABLE "tenant_invoices" ADD COLUMN IF NOT EXISTS "eDocumentType" TEXT;
ALTER TABLE "tenant_invoices" ADD COLUMN IF NOT EXISTS "eDocumentNumber" TEXT;
ALTER TABLE "tenant_invoices" ADD COLUMN IF NOT EXISTS "eDocumentUuid" TEXT;
ALTER TABLE "tenant_invoices" ADD COLUMN IF NOT EXISTS "eDocumentError" TEXT;
ALTER TABLE "tenant_invoices" ADD COLUMN IF NOT EXISTS "eDocumentAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "tenant_invoices" ADD COLUMN IF NOT EXISTS "eDocumentSentAt" TIMESTAMP(3);
ALTER TABLE "tenant_invoices" ADD COLUMN IF NOT EXISTS "eDocumentClaimedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "tenant_invoices_eDocumentNumber_key" ON "tenant_invoices"("eDocumentNumber");
CREATE INDEX IF NOT EXISTS "tenant_invoices_eDocumentStatus_idx" ON "tenant_invoices"("eDocumentStatus");
