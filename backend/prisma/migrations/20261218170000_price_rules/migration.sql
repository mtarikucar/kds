-- CreateTable
CREATE TABLE "product_branch_prices" (
    "id" TEXT NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "productId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_branch_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "happy_hour_rules" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "daysOfWeek" INTEGER[],
    "startTime" VARCHAR(5) NOT NULL,
    "endTime" VARCHAR(5) NOT NULL,
    "discountPercent" DECIMAL(5,2) NOT NULL,
    "categoryIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "productIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "branchId" TEXT,
    "tenantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "happy_hour_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_branch_prices_tenantId_branchId_idx" ON "product_branch_prices"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "product_branch_prices_productId_branchId_key" ON "product_branch_prices"("productId", "branchId");

-- CreateIndex
CREATE INDEX "happy_hour_rules_tenantId_idx" ON "happy_hour_rules"("tenantId");

-- AddForeignKey
ALTER TABLE "product_branch_prices" ADD CONSTRAINT "product_branch_prices_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_branch_prices" ADD CONSTRAINT "product_branch_prices_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_branch_prices" ADD CONSTRAINT "product_branch_prices_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "happy_hour_rules" ADD CONSTRAINT "happy_hour_rules_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "happy_hour_rules" ADD CONSTRAINT "happy_hour_rules_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
