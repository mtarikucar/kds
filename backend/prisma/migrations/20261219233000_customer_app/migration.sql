-- Branded installable customer app settings
ALTER TABLE "pos_settings" ADD COLUMN IF NOT EXISTS "customerAppSettings" JSONB;
