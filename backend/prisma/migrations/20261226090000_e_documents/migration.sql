-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "taxId" TEXT,
ADD COLUMN     "taxOffice" TEXT;

-- AlterTable
ALTER TABLE "purchase_invoices" ADD COLUMN     "externalProvider" TEXT,
ADD COLUMN     "externalUuid" TEXT,
ADD COLUMN     "returnedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "accounting_settings" ADD COLUMN     "nextDespatchNumber" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "sales_invoices" ADD COLUMN     "eDocumentType" TEXT;

-- CreateTable
CREATE TABLE "supplier_returns" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "purchaseInvoiceId" TEXT NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "taxAmount" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "reason" TEXT,
    "idempotencyKey" TEXT,
    "documentNumber" TEXT,
    "eDocumentType" TEXT,
    "externalId" TEXT,
    "externalProvider" TEXT,
    "externalStatus" TEXT,
    "syncError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,

    CONSTRAINT "supplier_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_return_items" (
    "id" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "stockItemId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(10,3) NOT NULL,
    "unit" TEXT NOT NULL,
    "unitPrice" DECIMAL(10,4) NOT NULL,
    "taxRate" INTEGER NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "taxAmount" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "supplier_return_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "despatch_notes" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "documentNumber" TEXT NOT NULL,
    "despatchAt" TIMESTAMP(3) NOT NULL,
    "plate" TEXT NOT NULL,
    "driverName" TEXT,
    "carrierName" TEXT,
    "externalId" TEXT,
    "externalProvider" TEXT,
    "externalStatus" TEXT,
    "syncError" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "despatch_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_returns_tenantId_purchaseInvoiceId_idx" ON "supplier_returns"("tenantId", "purchaseInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_returns_tenantId_idempotencyKey_key" ON "supplier_returns"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "supplier_return_items_returnId_idx" ON "supplier_return_items"("returnId");

-- CreateIndex
CREATE UNIQUE INDEX "despatch_notes_transferId_key" ON "despatch_notes"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "despatch_notes_tenantId_documentNumber_key" ON "despatch_notes"("tenantId", "documentNumber");

-- CreateIndex
CREATE INDEX "suppliers_tenantId_taxId_idx" ON "suppliers"("tenantId", "taxId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_invoices_tenantId_externalUuid_key" ON "purchase_invoices"("tenantId", "externalUuid");

-- AddForeignKey
ALTER TABLE "supplier_return_items" ADD CONSTRAINT "supplier_return_items_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "supplier_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

