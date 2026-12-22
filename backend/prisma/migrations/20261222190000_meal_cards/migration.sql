-- Meal cards (yemek kartı) as payment methods. Additive.
ALTER TABLE "pos_settings" ADD COLUMN IF NOT EXISTS "mealCards" TEXT[] DEFAULT ARRAY['MULTINET', 'SODEXO', 'EDENRED', 'SETCARD', 'METROPOL']::TEXT[];
ALTER TABLE "z_reports" ADD COLUMN IF NOT EXISTS "mealCardPayments" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "z_reports" ADD COLUMN IF NOT EXISTS "mealCardPaymentCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "z_reports" ADD COLUMN IF NOT EXISTS "mealCardBreakdown" JSONB;
