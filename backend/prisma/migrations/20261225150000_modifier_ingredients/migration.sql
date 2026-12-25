-- What one portion of an option ("extra cheese") draws from stock, per branch.
CREATE TABLE "modifier_ingredients" (
    "id" TEXT NOT NULL,
    "quantity" DECIMAL(10,3) NOT NULL,
    "recipeUnit" TEXT,
    "conversionFactor" DECIMAL(12,6),
    "modifierId" TEXT NOT NULL,
    "stockItemId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "modifier_ingredients_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "modifier_ingredients_modifierId_stockItemId_key" ON "modifier_ingredients"("modifierId", "stockItemId");
CREATE INDEX "modifier_ingredients_tenantId_branchId_idx" ON "modifier_ingredients"("tenantId", "branchId");
CREATE INDEX "modifier_ingredients_stockItemId_idx" ON "modifier_ingredients"("stockItemId");

ALTER TABLE "modifier_ingredients" ADD CONSTRAINT "modifier_ingredients_modifierId_fkey" FOREIGN KEY ("modifierId") REFERENCES "modifiers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "modifier_ingredients" ADD CONSTRAINT "modifier_ingredients_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "stock_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "modifier_ingredients" ADD CONSTRAINT "modifier_ingredients_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "modifier_ingredients" ADD CONSTRAINT "modifier_ingredients_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
