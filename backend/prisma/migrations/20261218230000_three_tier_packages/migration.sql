-- @doctor:idempotent verified=marketplace_addons only: plain UPDATEs to fixed values, one INSERT ... ON CONFLICT ("code") DO UPDATE, and status/deps UPDATEs scoped by code. Re-running converges to the same catalog. Touches no tenant_addons, entitlements or orders.
--
-- Three-package model (v4.19), chosen by the owner on 18 Dec 2026 after
-- comparing Adisyo's Lite / Standart / Pro:
--   Ücretsiz  — the free core, unchanged.
--   Standart  — license_annual, 5.900 TL/yr: now also grants advanced
--               reports, reservations and staff management.
--   Pro       — Standart + plan_pro (4.000 TL/yr) = 9.900 TL/yr: inventory,
--               delivery platforms, AI studio, webhooks, partner display.
-- The eight modules folded into the packages are ARCHIVED, never deleted
-- (code is immutable, TenantAddOn.addOnId is onDelete: Restrict). The
-- projector reads TenantAddOn without consulting the catalog status, so any
-- existing owner keeps the grant. Source of truth:
-- src/modules/marketplace/alacarte-catalog.const.ts. Table names are the
-- snake_case @@map names.

UPDATE "marketplace_addons"
   SET "priceCents" = 590000,
       "name" = 'Standart Paket',
       "description" = 'Yıllık Standart paket: gelişmiş rapor ve analitik, rezervasyon sistemi, personel yönetimi, öncelikli destek, kendi e-Fatura entegratörünüzle bağlantı, tüm güncellemeler ve günlük yedekleme. Ek şube, Çağrı-ID, SMS gibi eklentileri açar. Satın alma tarihi hesabınızın yıl dönümü olur.',
       "grants" = '{"feature.license":true,"feature.prioritySupport":true,"integration.fiscal":["efatura"],"feature.advancedReports":true,"feature.reservationSystem":true,"feature.personnelManagement":true}'::jsonb,
       "i18n" = '{"tr":{"name":"Standart Paket","description":"Gelişmiş rapor ve analitik, rezervasyon, personel yönetimi, öncelikli destek, kendi e-Fatura entegratörünüzle bağlantı, tüm güncellemeler ve günlük yedekleme. Satın alma tarihi hesabınızın yıl dönümü olur."},"en":{"name":"Standard Package","description":"Advanced reports and analytics, reservations, staff management, priority support, connection to your own e-invoice provider, all updates and daily backups. Its purchase date becomes your account anniversary."},"ru":{"name":"Пакет Стандарт","description":"Расширенные отчёты и аналитика, бронирование, управление персоналом, приоритетная поддержка, подключение к вашему провайдеру электронных счетов, все обновления и ежедневное резервное копирование. Дата покупки становится годовщиной аккаунта."},"ar":{"name":"الباقة القياسية","description":"تقارير وتحليلات متقدمة، الحجوزات، إدارة الموظفين، دعم ذو أولوية، الربط بمزوّد الفاتورة الإلكترونية الخاص بك، جميع التحديثات والنسخ الاحتياطي اليومي. يصبح تاريخ الشراء ذكرى حسابك السنوية."},"uz":{"name":"Standart paket","description":"Kengaytirilgan hisobot va tahlil, rezervatsiya, xodimlarni boshqarish, ustuvor qo''llab-quvvatlash, o''z e-Faktura provayderingizga ulanish, barcha yangilanishlar va kunlik zaxira nusxa. Sotib olingan sana hisobingiz yillik sanasi bo''ladi."}}'::jsonb,
       "updatedAt" = NOW()
 WHERE "code" = 'license_annual';

INSERT INTO "marketplace_addons" (
  "id", "code", "name", "description", "kind", "billing", "priceCents",
  "currency", "grants", "deps", "status", "requiresLicense", "creditKind",
  "creditUnits", "maxQuantity", "sortOrder", "i18n", "commissionRate",
  "createdAt", "updatedAt"
) VALUES (
  gen_random_uuid()::text, 'plan_pro', 'Pro yükseltmesi', 'Standart paketin üzerine: stok ve maliyet yönetimi, paket servis entegrasyonları (Yemeksepeti, Getir, Trendyol Yemek, Migros), AI menü stüdyosu, webhook erişimi ve partner ekran API. Standart paketle birlikte alınır.',
  'module', 'annual', 400000, 'TRY',
  '{"feature.inventoryTracking":true,"feature.aiContentGeneration":true,"feature.apiAccess":true,"feature.externalDisplay":true,"integration.delivery":["yemeksepeti","getir","trendyol_yemek","migros"],"feature.deliveryIntegration":true}'::jsonb, ARRAY[]::TEXT[], 'published', true,
  NULL, NULL,
  NULL, 1, '{"tr":{"name":"Pro yükseltmesi","description":"Standart paketin üzerine stok ve maliyet yönetimi, paket servis entegrasyonları, AI menü stüdyosu, webhook erişimi ve partner ekran API."},"en":{"name":"Pro upgrade","description":"On top of Standard: inventory and cost management, delivery platform integrations, AI menu studio, webhook access and partner display API."},"ru":{"name":"Переход на Pro","description":"Сверх Стандарта: управление запасами и себестоимостью, интеграции служб доставки, AI-студия меню, доступ к вебхукам и API партнёрских экранов."},"ar":{"name":"الترقية إلى Pro","description":"فوق الباقة القياسية: إدارة المخزون والتكاليف، تكاملات منصات التوصيل، استوديو القائمة بالذكاء الاصطناعي، الوصول إلى الويب هوك وواجهة شاشات الشركاء."},"uz":{"name":"Pro''ga yangilash","description":"Standart ustiga: ombor va tannarx boshqaruvi, yetkazib berish platformalari integratsiyasi, AI menyu studiyasi, webhook kirishi va hamkor ekran API."}}'::jsonb, 0.10,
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
  "updatedAt"       = NOW();


UPDATE "marketplace_addons"
   SET "status" = 'archived',
       "updatedAt" = NOW()
 WHERE "status" <> 'archived'
   AND "code" IN ('advanced_reports', 'module_inventory', 'module_reservations', 'module_personnel', 'module_ai_studio', 'api_access', 'module_external_display', 'delivery_platforms');

-- AI credit packs now hang off Pro; card shift no longer needs the retired
-- personnel module (personnel management is part of Standart = the licence).
UPDATE "marketplace_addons"
   SET "deps" = ARRAY['plan_pro']::TEXT[],
       "updatedAt" = NOW()
 WHERE "code" IN ('credit_ai_photo_100', 'credit_ai_video_20', 'credit_ai_3d_10');

UPDATE "marketplace_addons"
   SET "deps" = ARRAY[]::TEXT[],
       "updatedAt" = NOW()
 WHERE "code" = 'module_personnel_card_shift';
