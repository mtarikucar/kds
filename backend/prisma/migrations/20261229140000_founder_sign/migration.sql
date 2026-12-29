-- The founder's name on the sign of the homepage's sample restaurant. Additive only.
ALTER TABLE "tenants" ADD COLUMN "founderSign" VARCHAR(28);
ALTER TABLE "tenants" ADD COLUMN "founderSignAt" TIMESTAMP(3);
