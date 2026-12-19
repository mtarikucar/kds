-- Rollback: yalnızca bu migration'ın eklediği iki kolonu kaldırır.
ALTER TABLE "accounting_settings" DROP COLUMN IF EXISTS "nesApiUrl";
ALTER TABLE "accounting_settings" DROP COLUMN IF EXISTS "nesApiKey";
