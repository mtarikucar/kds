-- AlterTable
ALTER TABLE "expenses" ADD COLUMN "paymentMethod" TEXT,
ADD COLUMN "cashMovementId" TEXT;

-- AlterTable
ALTER TABLE "purchase_invoices" ADD COLUMN "paidAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- Bills already marked paid were paid in full.
UPDATE "purchase_invoices" SET "paidAmount" = "total" WHERE "status" = 'PAID';

-- CreateTable
CREATE TABLE "supplier_payments" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "purchaseInvoiceId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "cashMovementId" TEXT,
    "idempotencyKey" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,

    CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_payments_tenantId_branchId_paidAt_idx" ON "supplier_payments"("tenantId", "branchId", "paidAt");

-- CreateIndex
CREATE INDEX "supplier_payments_tenantId_purchaseInvoiceId_idx" ON "supplier_payments"("tenantId", "purchaseInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_tenantId_idempotencyKey_key" ON "supplier_payments"("tenantId", "idempotencyKey");
