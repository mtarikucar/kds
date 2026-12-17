-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "virtualBrandId" TEXT;

-- CreateTable
CREATE TABLE "virtual_brands" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "virtual_brands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "virtual_brands_tenantId_idx" ON "virtual_brands"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "virtual_brands_tenantId_name_key" ON "virtual_brands"("tenantId", "name");

-- CreateIndex
CREATE INDEX "categories_virtualBrandId_idx" ON "categories"("virtualBrandId");

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_virtualBrandId_fkey" FOREIGN KEY ("virtualBrandId") REFERENCES "virtual_brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "virtual_brands" ADD CONSTRAINT "virtual_brands_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

