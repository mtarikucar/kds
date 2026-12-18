-- @doctor:idempotent verified=marketplace_addons: plain UPDATEs to fixed values and one INSERT ... ON CONFLICT ("code") DO UPDATE; feature_entitlements: trial rows inserted only WHERE NOT EXISTS the same (tenant, key, trial:pro); tenants: featureOverrides jsonb merge of one fixed key. Re-running converges. Touches no tenant_addons or orders.
--
-- No free package (owner, 18 Dec 2026, second change that day). After the
-- 14-day trial the bottom tier is paid:
--   Başlangıç — license_annual, 4.200 TL/yr (420 TL/mo): the core product.
--               Grants feature.license + feature.coreAccess (what the panel
--               lock reads).
--   Standart  — + plan_standard 1.700 TL/yr = 5.900 TL/yr (unchanged price):
--               reports, reservations, staff, priority support, e-Fatura.
--   Pro       — + plan_pro 4.000 TL/yr = 9.900 TL/yr (unchanged price);
--               plan_pro now depends on plan_standard.
-- Every ACTIVE tenant without a running licence gets the same 14-day trial a
-- new signup gets, starting now, so nobody is locked out by this deploy.
-- The owner's demo / review / test tenants are exempted permanently via a
-- featureOverrides grant (projected at the next reconcile; the trial covers
-- them until then). Source of truth for the catalog:
-- src/modules/marketplace/alacarte-catalog.const.ts.

UPDATE "marketplace_addons"
   SET "priceCents" = 420000,
       "name" = 'Başlangıç Paketi',
       "description" = 'Yıllık Başlangıç paketi: POS ve adisyon, mutfak ekranı, menü, masa ve kat planı, QR menü, kasa, temel raporlar, ekip yönetimi, tüm güncellemeler ve günlük yedekleme. Satın alma tarihi hesabınızın yıl dönümü olur.',
       "grants" = '{"feature.license":true,"feature.coreAccess":true}'::jsonb,
       "i18n" = '{"tr":{"name":"Başlangıç Paketi","description":"POS ve adisyon, mutfak ekranı, menü, masa ve kat planı, QR menü, kasa, temel raporlar, ekip yönetimi, tüm güncellemeler ve günlük yedekleme. Satın alma tarihi hesabınızın yıl dönümü olur."},"en":{"name":"Starter Package","description":"POS and orders, kitchen display, menu, tables and floor plan, QR menu, cash desk, basic reports, team management, all updates and daily backups. Its purchase date becomes your account anniversary."},"ru":{"name":"Пакет Старт","description":"POS и счета, кухонный экран, меню, столы и план зала, QR-меню, касса, базовые отчёты, управление командой, все обновления и ежедневное резервное копирование. Дата покупки становится годовщиной аккаунта."},"ar":{"name":"باقة البداية","description":"نقطة البيع والفواتير، شاشة المطبخ، القائمة، الطاولات ومخطط الصالة، قائمة QR، الصندوق، التقارير الأساسية، إدارة الفريق، جميع التحديثات والنسخ الاحتياطي اليومي. يصبح تاريخ الشراء ذكرى حسابك السنوية."},"uz":{"name":"Boshlang''ich paket","description":"POS va hisob, oshxona ekrani, menyu, stollar va zal rejasi, QR menyu, kassa, asosiy hisobotlar, jamoani boshqarish, barcha yangilanishlar va kunlik zaxira nusxa. Sotib olingan sana hisobingiz yillik sanasi bo''ladi."}}'::jsonb,
       "updatedAt" = NOW()
 WHERE "code" = 'license_annual';

INSERT INTO "marketplace_addons" (
  "id", "code", "name", "description", "kind", "billing", "priceCents",
  "currency", "grants", "deps", "status", "requiresLicense", "creditKind",
  "creditUnits", "maxQuantity", "sortOrder", "i18n", "commissionRate",
  "createdAt", "updatedAt"
) VALUES (
  gen_random_uuid()::text, 'plan_standard', 'Standart yükseltmesi', 'Başlangıç paketinin üzerine: gelişmiş rapor ve analitik, rezervasyon sistemi, personel yönetimi, öncelikli destek ve kendi e-Fatura entegratörünüzle bağlantı.',
  'module', 'annual', 170000, 'TRY',
  '{"feature.prioritySupport":true,"integration.fiscal":["efatura"],"feature.advancedReports":true,"feature.reservationSystem":true,"feature.personnelManagement":true}'::jsonb, ARRAY[]::TEXT[], 'published', true,
  NULL, NULL,
  NULL, 1, '{"tr":{"name":"Standart yükseltmesi","description":"Başlangıç paketinin üzerine gelişmiş rapor ve analitik, rezervasyon, personel yönetimi, öncelikli destek ve kendi e-Fatura entegratörünüzle bağlantı."},"en":{"name":"Standart upgrade","description":"On top of Starter: advanced reports and analytics, reservations, staff management, priority support and connection to your own e-invoice provider."},"ru":{"name":"Переход на Standart","description":"Сверх пакета Старт: расширенные отчёты и аналитика, бронирование, управление персоналом, приоритетная поддержка и подключение к вашему провайдеру электронных счетов."},"ar":{"name":"الترقية إلى Standart","description":"فوق باقة البداية: تقارير وتحليلات متقدمة، الحجوزات، إدارة الموظفين، دعم ذو أولوية والربط بمزوّد الفاتورة الإلكترونية الخاص بك."},"uz":{"name":"Standart''ga yangilash","description":"Boshlang''ich paket ustiga: kengaytirilgan hisobot va tahlil, rezervatsiya, xodimlarni boshqarish, ustuvor qo''llab-quvvatlash va o''z e-Faktura provayderingizga ulanish."}}'::jsonb, 0.10,
  NOW(), NOW()
)
ON CONFLICT ("code") DO UPDATE SET
  "name"            = EXCLUDED."name",
  "description"     = EXCLUDED."description",
  "kind"            = EXCLUDED."kind",
  "billing"         = EXCLUDED."billing",
  "priceCents"      = EXCLUDED."priceCents",
  "grants"          = EXCLUDED."grants",
  "deps"            = EXCLUDED."deps",
  "requiresLicense" = EXCLUDED."requiresLicense",
  "sortOrder"       = EXCLUDED."sortOrder",
  "i18n"            = EXCLUDED."i18n",
  "status"          = 'published',
  "updatedAt"       = NOW();

-- TRIAL_KEYS_BEGIN (a spec checks this list equals proTrialGrants())
WITH trial_keys("key", "value") AS (
  VALUES
    ('feature.coreAccess', 'true'::jsonb),
    ('feature.advancedReports', 'true'::jsonb),
    ('feature.reservationSystem', 'true'::jsonb),
    ('feature.personnelManagement', 'true'::jsonb),
    ('feature.inventoryTracking', 'true'::jsonb),
    ('feature.aiContentGeneration', 'true'::jsonb),
    ('feature.apiAccess', 'true'::jsonb),
    ('feature.externalDisplay', 'true'::jsonb),
    ('integration.delivery', '["yemeksepeti","getir","trendyol_yemek","migros"]'::jsonb),
    ('feature.deliveryIntegration', 'true'::jsonb)
)
-- TRIAL_KEYS_END
INSERT INTO "feature_entitlements"
  ("id", "tenantId", "scope", "branchId", "key", "value", "source", "validUntil", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, t."id", 'tenant', NULL, k."key", k."value", 'trial:pro',
       NOW() + INTERVAL '14 days', NOW(), NOW()
  FROM "tenants" t
 CROSS JOIN trial_keys k
 WHERE t."status" = 'ACTIVE'
   AND NOT EXISTS (
     SELECT 1 FROM "tenant_addons" ta
       JOIN "marketplace_addons" a ON a."id" = ta."addOnId"
      WHERE ta."tenantId" = t."id" AND a."kind" = 'license'
        AND ta."status" IN ('active', 'past_due'))
   AND NOT EXISTS (
     SELECT 1 FROM "feature_entitlements" fe
      WHERE fe."tenantId" = t."id" AND fe."source" = 'trial:pro'
        AND fe."key" = k."key");

UPDATE "marketplace_addons"
   SET "deps" = ARRAY['plan_standard']::TEXT[], "sortOrder" = 2, "updatedAt" = NOW()
 WHERE "code" = 'plan_pro';

UPDATE "marketplace_addons"
   SET "deps" = ARRAY['plan_standard']::TEXT[], "updatedAt" = NOW()
 WHERE "code" = 'module_personnel_card_shift';

-- Owner's own demo, PayTR-review and test restaurants never lock.
UPDATE "tenants"
   SET "featureOverrides" = COALESCE("featureOverrides", '{}'::jsonb) || '{"coreAccess": true}'::jsonb
 WHERE "name" IN ('HummyTummy Demo Restoran', 'PayTR Demo Restoran', 'E2E Test Lokanta', 'Canli Test v322');
