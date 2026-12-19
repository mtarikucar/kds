-- @doctor:idempotent verified=marketplace_addons: four INSERT ... ON CONFLICT ("code") DO UPDATE rows to fixed values. Re-running converges. Touches no tenant_addons or orders.
--
-- NES e-Fatura kontör paketleri (owner approved 19 Dec 2026). HummyTummy is a
-- NES Bilgi "Sabit Paket" partner: no prepayment, NES invoices us per customer
-- sale at the dealer price. Sale prices excl. KDV: 100 = 690, 500 = 2.190,
-- 1.000 = 3.690, 5.000 = 12.900 TL; stored KDV-inclusive (x1.20) like every
-- catalog row. Fulfilment is manual: the purchase emails ops
-- (EfaturaKontorOrderService), who load the units onto the restaurant's NES
-- account. Source of truth: src/modules/marketplace/alacarte-catalog.const.ts.

INSERT INTO "marketplace_addons" (
  "id", "code", "name", "description", "kind", "billing", "priceCents",
  "currency", "grants", "deps", "status", "requiresLicense", "creditKind",
  "creditUnits", "maxQuantity", "sortOrder", "i18n", "commissionRate",
  "createdAt", "updatedAt"
) VALUES (
  gen_random_uuid()::text, 'efatura_kontor_100', '100 e-Fatura Kontörü', 'NES Bilgi üzerinden 100 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.',
  'service', 'oneTime', 82800, 'TRY',
  '{}'::jsonb, ARRAY[]::TEXT[], 'published', false,
  NULL, NULL,
  NULL, 61, '{"tr":{"name":"100 e-Fatura Kontörü","description":"NES Bilgi üzerinden 100 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir."},"en":{"name":"100 e-Invoice Credits","description":"100 e-Invoice / e-Archive documents via NES Bilgi. Each sent or received document uses 1 credit; credits are valid for 1 year. Loaded onto your NES account within 1 business day of purchase."},"ru":{"name":"100 кредитов электронных счетов","description":"100 электронных счетов / e-Arşiv через NES Bilgi. Каждый отправленный или полученный документ — 1 кредит, срок действия 1 год. Зачисляются на ваш аккаунт NES в течение 1 рабочего дня после покупки."},"ar":{"name":"100 رصيد فاتورة إلكترونية","description":"100 مستند فاتورة إلكترونية / أرشيف إلكتروني عبر NES Bilgi. كل مستند مُرسل أو مُستلم يستهلك رصيدًا واحدًا، وصلاحية الرصيد سنة واحدة. يُحمَّل على حساب NES الخاص بك خلال يوم عمل واحد من الشراء."},"uz":{"name":"100 ta e-Faktura krediti","description":"NES Bilgi orqali 100 ta e-Faktura / e-Arxiv hujjati. Har bir yuborilgan yoki qabul qilingan hujjat 1 kredit, kredit 1 yil amal qiladi. Xariddan keyin 1 ish kuni ichida NES hisobingizga yuklanadi."}}'::jsonb, 0.10,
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

INSERT INTO "marketplace_addons" (
  "id", "code", "name", "description", "kind", "billing", "priceCents",
  "currency", "grants", "deps", "status", "requiresLicense", "creditKind",
  "creditUnits", "maxQuantity", "sortOrder", "i18n", "commissionRate",
  "createdAt", "updatedAt"
) VALUES (
  gen_random_uuid()::text, 'efatura_kontor_500', '500 e-Fatura Kontörü', 'NES Bilgi üzerinden 500 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.',
  'service', 'oneTime', 262800, 'TRY',
  '{}'::jsonb, ARRAY[]::TEXT[], 'published', false,
  NULL, NULL,
  NULL, 62, '{"tr":{"name":"500 e-Fatura Kontörü","description":"NES Bilgi üzerinden 500 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir."},"en":{"name":"500 e-Invoice Credits","description":"500 e-Invoice / e-Archive documents via NES Bilgi. Each sent or received document uses 1 credit; credits are valid for 1 year. Loaded onto your NES account within 1 business day of purchase."},"ru":{"name":"500 кредитов электронных счетов","description":"500 электронных счетов / e-Arşiv через NES Bilgi. Каждый отправленный или полученный документ — 1 кредит, срок действия 1 год. Зачисляются на ваш аккаунт NES в течение 1 рабочего дня после покупки."},"ar":{"name":"500 رصيد فاتورة إلكترونية","description":"500 مستند فاتورة إلكترونية / أرشيف إلكتروني عبر NES Bilgi. كل مستند مُرسل أو مُستلم يستهلك رصيدًا واحدًا، وصلاحية الرصيد سنة واحدة. يُحمَّل على حساب NES الخاص بك خلال يوم عمل واحد من الشراء."},"uz":{"name":"500 ta e-Faktura krediti","description":"NES Bilgi orqali 500 ta e-Faktura / e-Arxiv hujjati. Har bir yuborilgan yoki qabul qilingan hujjat 1 kredit, kredit 1 yil amal qiladi. Xariddan keyin 1 ish kuni ichida NES hisobingizga yuklanadi."}}'::jsonb, 0.10,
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

INSERT INTO "marketplace_addons" (
  "id", "code", "name", "description", "kind", "billing", "priceCents",
  "currency", "grants", "deps", "status", "requiresLicense", "creditKind",
  "creditUnits", "maxQuantity", "sortOrder", "i18n", "commissionRate",
  "createdAt", "updatedAt"
) VALUES (
  gen_random_uuid()::text, 'efatura_kontor_1000', '1.000 e-Fatura Kontörü', 'NES Bilgi üzerinden 1.000 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.',
  'service', 'oneTime', 442800, 'TRY',
  '{}'::jsonb, ARRAY[]::TEXT[], 'published', false,
  NULL, NULL,
  NULL, 63, '{"tr":{"name":"1.000 e-Fatura Kontörü","description":"NES Bilgi üzerinden 1.000 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir."},"en":{"name":"1.000 e-Invoice Credits","description":"1.000 e-Invoice / e-Archive documents via NES Bilgi. Each sent or received document uses 1 credit; credits are valid for 1 year. Loaded onto your NES account within 1 business day of purchase."},"ru":{"name":"1.000 кредитов электронных счетов","description":"1.000 электронных счетов / e-Arşiv через NES Bilgi. Каждый отправленный или полученный документ — 1 кредит, срок действия 1 год. Зачисляются на ваш аккаунт NES в течение 1 рабочего дня после покупки."},"ar":{"name":"1.000 رصيد فاتورة إلكترونية","description":"1.000 مستند فاتورة إلكترونية / أرشيف إلكتروني عبر NES Bilgi. كل مستند مُرسل أو مُستلم يستهلك رصيدًا واحدًا، وصلاحية الرصيد سنة واحدة. يُحمَّل على حساب NES الخاص بك خلال يوم عمل واحد من الشراء."},"uz":{"name":"1.000 ta e-Faktura krediti","description":"NES Bilgi orqali 1.000 ta e-Faktura / e-Arxiv hujjati. Har bir yuborilgan yoki qabul qilingan hujjat 1 kredit, kredit 1 yil amal qiladi. Xariddan keyin 1 ish kuni ichida NES hisobingizga yuklanadi."}}'::jsonb, 0.10,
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

INSERT INTO "marketplace_addons" (
  "id", "code", "name", "description", "kind", "billing", "priceCents",
  "currency", "grants", "deps", "status", "requiresLicense", "creditKind",
  "creditUnits", "maxQuantity", "sortOrder", "i18n", "commissionRate",
  "createdAt", "updatedAt"
) VALUES (
  gen_random_uuid()::text, 'efatura_kontor_5000', '5.000 e-Fatura Kontörü', 'NES Bilgi üzerinden 5.000 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.',
  'service', 'oneTime', 1548000, 'TRY',
  '{}'::jsonb, ARRAY[]::TEXT[], 'published', false,
  NULL, NULL,
  NULL, 64, '{"tr":{"name":"5.000 e-Fatura Kontörü","description":"NES Bilgi üzerinden 5.000 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir."},"en":{"name":"5.000 e-Invoice Credits","description":"5.000 e-Invoice / e-Archive documents via NES Bilgi. Each sent or received document uses 1 credit; credits are valid for 1 year. Loaded onto your NES account within 1 business day of purchase."},"ru":{"name":"5.000 кредитов электронных счетов","description":"5.000 электронных счетов / e-Arşiv через NES Bilgi. Каждый отправленный или полученный документ — 1 кредит, срок действия 1 год. Зачисляются на ваш аккаунт NES в течение 1 рабочего дня после покупки."},"ar":{"name":"5.000 رصيد فاتورة إلكترونية","description":"5.000 مستند فاتورة إلكترونية / أرشيف إلكتروني عبر NES Bilgi. كل مستند مُرسل أو مُستلم يستهلك رصيدًا واحدًا، وصلاحية الرصيد سنة واحدة. يُحمَّل على حساب NES الخاص بك خلال يوم عمل واحد من الشراء."},"uz":{"name":"5.000 ta e-Faktura krediti","description":"NES Bilgi orqali 5.000 ta e-Faktura / e-Arxiv hujjati. Har bir yuborilgan yoki qabul qilingan hujjat 1 kredit, kredit 1 yil amal qiladi. Xariddan keyin 1 ish kuni ichida NES hisobingizga yuklanadi."}}'::jsonb, 0.10,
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
