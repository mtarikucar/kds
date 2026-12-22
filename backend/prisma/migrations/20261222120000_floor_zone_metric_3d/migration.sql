-- Measured, multi-storey venues: real-world scale, storey, wall height, position
-- in the building and the 3D look of each floor zone. Additive; existing plans
-- read as 100 units = 1 m, which is the size the editor has always dropped.
ALTER TABLE "floor_zones" ADD COLUMN IF NOT EXISTS "unitsPerMeter" DOUBLE PRECISION NOT NULL DEFAULT 100;
ALTER TABLE "floor_zones" ADD COLUMN IF NOT EXISTS "scaleVerifiedAt" TIMESTAMP(3);
ALTER TABLE "floor_zones" ADD COLUMN IF NOT EXISTS "level" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "floor_zones" ADD COLUMN IF NOT EXISTS "wallHeight" DOUBLE PRECISION NOT NULL DEFAULT 3;
ALTER TABLE "floor_zones" ADD COLUMN IF NOT EXISTS "originX" DOUBLE PRECISION;
ALTER TABLE "floor_zones" ADD COLUMN IF NOT EXISTS "originY" DOUBLE PRECISION;
ALTER TABLE "floor_zones" ADD COLUMN IF NOT EXISTS "theme" JSONB;
