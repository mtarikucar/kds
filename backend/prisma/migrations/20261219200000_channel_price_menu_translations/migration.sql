-- Channel pricing: platform menu priced above the restaurant's own site.
ALTER TABLE "delivery_platform_configs" ADD COLUMN IF NOT EXISTS "priceMarkupPercent" INTEGER NOT NULL DEFAULT 0;

-- Product / category names in other menu languages (QR menu).
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "translations" JSONB;
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "translations" JSONB;
