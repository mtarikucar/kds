-- Back to the 18 Dec morning three-package catalog (Ücretsiz / Standart /
-- Pro). plan_standard is archived rather than deleted when anyone owns it.
-- Trial rows and the coreAccess overrides are left in place: they grant only
-- what the free core already gave once this is rolled back.
UPDATE "marketplace_addons"
   SET "priceCents" = 590000,
       "name" = 'Standart Paket',
       "grants" = '{"feature.license":true,"feature.prioritySupport":true,"integration.fiscal":["efatura"],"feature.advancedReports":true,"feature.reservationSystem":true,"feature.personnelManagement":true}'::jsonb,
       "updatedAt" = NOW()
 WHERE "code" = 'license_annual';

UPDATE "marketplace_addons"
   SET "deps" = ARRAY[]::TEXT[], "sortOrder" = 1, "updatedAt" = NOW()
 WHERE "code" IN ('plan_pro');

UPDATE "marketplace_addons"
   SET "deps" = ARRAY[]::TEXT[], "updatedAt" = NOW()
 WHERE "code" = 'module_personnel_card_shift';

UPDATE "marketplace_addons"
   SET "status" = 'archived', "updatedAt" = NOW()
 WHERE "code" = 'plan_standard';

DELETE FROM "marketplace_addons" a
 WHERE a."code" = 'plan_standard'
   AND NOT EXISTS (SELECT 1 FROM "tenant_addons" ta WHERE ta."addOnId" = a."id");
