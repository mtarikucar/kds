-- Where each branch stands on the map. Additive and nullable.
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION;
