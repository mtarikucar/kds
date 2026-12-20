-- @doctor:idempotent verified=marketplace_addons: one INSERT ... ON CONFLICT ("code") DO UPDATE row to fixed values. Re-running converges. Touches no tenant_addons or orders.
--
-- Domain name purchase as a paid yearly add-on, owner's call on 20 Dec 2026
-- ("Alan adı satın alma kısmını da ekle o da ücretli"). Grants
-- feature.registeredDomain; depends on custom_domain. Source of truth: src/modules/marketplace/alacarte-catalog.const.ts.

INSERT INTO "marketplace_addons" (
  "id", "code", "name", "description", "kind", "billing", "priceCents",
  "currency", "grants", "deps", "status", "requiresLicense", "creditKind",
  "creditUnits", "maxQuantity", "sortOrder", "i18n", "commissionRate",
  "createdAt", "updatedAt"
) VALUES (
  gen_random_uuid()::text, 'domain_registration', 'Alan Adı (yıllık)', 'Kendi alan adınızı panelden arayıp satın alın (.com, .net, .org, .xyz, .app). Kayıt, DNS ve SSL otomatik yapılır; QR menünüz ve sipariş siteniz doğrudan bu adreste açılır. Kendi Alan Adı eki gerekir.',
  'module', 'annual', 99000, 'TRY',
  '{"feature.registeredDomain":true}'::jsonb, ARRAY['custom_domain']::TEXT[], 'published', true,
  NULL, NULL,
  1, 28, '{"tr":{"name":"Alan Adı (yıllık)","description":"Kendi alan adınızı panelden arayıp satın alın (.com, .net, .org, .xyz, .app). Kayıt, DNS ve SSL otomatik; QR menünüz ve sipariş siteniz doğrudan bu adreste açılır. Kendi Alan Adı eki gerekir."},"en":{"name":"Domain Name (yearly)","description":"Search and buy your own domain from the panel (.com, .net, .org, .xyz, .app). Registration, DNS and SSL are automatic; your QR menu and order site open right on it. Requires the Own Domain add-on."},"ru":{"name":"Доменное имя (годовое)","description":"Найдите и купите свой домен прямо в панели (.com, .net, .org, .xyz, .app). Регистрация, DNS и SSL автоматически; QR-меню и сайт заказов открываются на нём. Нужно дополнение «Собственный домен»."},"ar":{"name":"اسم نطاق (سنوي)","description":"ابحث عن نطاقك واشتره من اللوحة (.com و.net و.org و.xyz و.app). التسجيل وDNS وSSL تلقائية؛ وتفتح قائمة QR وموقع الطلب عليه مباشرة. يتطلب إضافة النطاق الخاص."},"uz":{"name":"Domen nomi (yillik)","description":"O''z domeningizni paneldan qidirib sotib oling (.com, .net, .org, .xyz, .app). Ro''yxatdan o''tkazish, DNS va SSL avtomatik; QR menyu va buyurtma saytingiz shu manzilda ochiladi. O''z domeni qo''shimchasi kerak."}}'::jsonb, 0.10,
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
  "maxQuantity"     = EXCLUDED."maxQuantity",
  "requiresLicense" = EXCLUDED."requiresLicense",
  "sortOrder"       = EXCLUDED."sortOrder",
  "i18n"            = EXCLUDED."i18n",
  "status"          = 'published',
  "updatedAt"       = NOW();
