-- Guest information food law asks for: allergens, alcohol, pork, energy.
ALTER TABLE "products" ADD COLUMN "allergens" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "allergensReviewed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "containsAlcohol" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "containsPork" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "calories" INTEGER,
ADD COLUMN "dietaryTags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- New QR menu look for new businesses.
ALTER TABLE "qr_menu_settings" ALTER COLUMN "primaryColor" SET DEFAULT '#14532D',
ALTER COLUMN "secondaryColor" SET DEFAULT '#1C1917',
ALTER COLUMN "backgroundColor" SET DEFAULT '#F6F6F4',
ALTER COLUMN "layoutStyle" SET DEFAULT 'LIST';

-- Rows still on the untouched old defaults move to the new ones. Any setting
-- the business changed keeps the row exactly as it is.
UPDATE "qr_menu_settings"
SET "primaryColor" = '#14532D', "secondaryColor" = '#1C1917', "backgroundColor" = '#F6F6F4', "layoutStyle" = 'LIST'
WHERE UPPER("primaryColor") = '#3B82F6' AND UPPER("secondaryColor") = '#1F2937' AND UPPER("backgroundColor") = '#F9FAFB'
  AND "fontFamily" = 'Inter' AND "layoutStyle" = 'GRID' AND "itemsPerRow" = 2;
