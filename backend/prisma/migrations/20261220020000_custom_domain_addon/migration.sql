-- @doctor:idempotent verified=marketplace_addons: one INSERT ... ON CONFLICT ("code") DO UPDATE row to fixed values. Re-running converges. Touches no tenant_addons or orders.
--
-- Kendi alan adı (own domain) as a paid yearly add-on, owner's call on
-- 19 Dec 2026 ("Özel alan adı ekstra ücretli olsun"). Grants
-- feature.customDomain; connecting a domain and serving the menu on it both
-- require it. Source of truth: src/modules/marketplace/alacarte-catalog.const.ts.

INSERT INTO "marketplace_addons" (
  "id", "code", "name", "description", "kind", "billing", "priceCents",
  "currency", "grants", "deps", "status", "requiresLicense", "creditKind",
  "creditUnits", "maxQuantity", "sortOrder", "i18n", "commissionRate",
  "createdAt", "updatedAt"
) VALUES (
  gen_random_uuid()::text, 'custom_domain', 'Kendi Alan Adı', 'QR menünüz ve online sipariş siteniz kendi alan adınızda açılır (ör. menu.restoraniniz.com). SSL sertifikası otomatik; alan adını siz alırsınız, bağlantı ayarını panel adım adım gösterir.',
  'module', 'annual', 120000, 'TRY',
  '{"feature.customDomain":true}'::jsonb, ARRAY[]::TEXT[], 'published', true,
  NULL, NULL,
  NULL, 27, '{"tr":{"name":"Kendi Alan Adı","description":"QR menünüz ve online sipariş siteniz kendi alan adınızda açılır (ör. menu.restoraniniz.com). SSL otomatik; bağlantı ayarını panel adım adım gösterir."},"en":{"name":"Own Domain","description":"Your QR menu and online ordering site open on your own domain (e.g. menu.yourrestaurant.com). SSL is automatic; the panel walks you through the DNS setup."},"ru":{"name":"Собственный домен","description":"QR-меню и сайт онлайн-заказов открываются на вашем домене (например, menu.vashrestoran.com). SSL автоматически; панель пошагово покажет настройку DNS."},"ar":{"name":"نطاق خاص","description":"تفتح قائمة QR وموقع الطلب عبر الإنترنت على نطاقك الخاص (مثل menu.restaurant.com). شهادة SSL تلقائية؛ وتعرض اللوحة إعداد DNS خطوة بخطوة."},"uz":{"name":"O''z domeni","description":"QR menyu va onlayn buyurtma saytingiz o''z domeningizda ochiladi (masalan, menu.restoraningiz.com). SSL avtomatik; panel DNS sozlamasini bosqichma-bosqich ko''rsatadi."}}'::jsonb, 0.10,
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
