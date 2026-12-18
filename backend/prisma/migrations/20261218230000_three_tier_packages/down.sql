-- Restores the pre-v4.19 à-la-carte catalog. plan_pro is deleted only when no
-- tenant ever bought it (tenant_addons.addOnId is onDelete: Restrict);
-- otherwise it is archived.
UPDATE "marketplace_addons"
   SET "status" = 'published', "updatedAt" = NOW()
 WHERE "code" IN ('advanced_reports', 'module_inventory', 'module_reservations', 'module_personnel', 'module_ai_studio', 'api_access', 'module_external_display', 'delivery_platforms');

UPDATE "marketplace_addons"
   SET "priceCents" = 490000,
       "name" = 'Bakım, Destek ve Güncelleme',
       "grants" = '{"feature.license": true, "feature.prioritySupport": true, "integration.fiscal": ["efatura"]}'::jsonb,
       "updatedAt" = NOW()
 WHERE "code" = 'license_annual';

UPDATE "marketplace_addons"
   SET "deps" = ARRAY['module_ai_studio']::TEXT[], "updatedAt" = NOW()
 WHERE "code" IN ('credit_ai_photo_100', 'credit_ai_video_20', 'credit_ai_3d_10');

UPDATE "marketplace_addons"
   SET "deps" = ARRAY['module_personnel']::TEXT[], "updatedAt" = NOW()
 WHERE "code" = 'module_personnel_card_shift';

DELETE FROM "marketplace_addons" a
 WHERE a."code" = 'plan_pro'
   AND NOT EXISTS (SELECT 1 FROM "tenant_addons" t WHERE t."addOnId" = a."id");

UPDATE "marketplace_addons"
   SET "status" = 'archived', "updatedAt" = NOW()
 WHERE "code" = 'plan_pro';
