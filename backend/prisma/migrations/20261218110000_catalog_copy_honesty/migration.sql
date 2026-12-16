-- Catalog copy honesty: three à-la-carte products described features that
-- do not exist. Text-only — grants, price and status are untouched.
--   api_access:            there are no tenant-created REST API keys; the module
--                          opens outgoing webhooks only.
--   sms_integration:       there is no campaign / bulk SMS; only order and
--                          reservation messages are sent.
--   caller_id_integration: works only through a cloud PBX webhook (Netgsm,
--                          Verimor, 3CX…); USB caller-ID boxes have no driver.
-- The text equals src/modules/marketplace/alacarte-catalog.const.ts.

UPDATE "marketplace_addons"
   SET "description" = 'Siparişler ve olaylar giden webhook''larla kendi sisteminize anlık iletilir.',
       "i18n" = '{"tr": {"name": "API & Webhook Erişimi", "description": "Siparişler ve olaylar giden webhook''larla kendi sisteminize anlık iletilir."}, "en": {"name": "API & Webhook Access", "description": "Orders and events are pushed to your own system in real time via outbound webhooks."}, "ru": {"name": "Доступ к API и вебхукам", "description": "Заказы и события в реальном времени передаются в вашу систему через исходящие вебхуки."}, "ar": {"name": "الوصول إلى API والويب هوك", "description": "تُرسَل الطلبات والأحداث إلى نظامك الخاص فورًا عبر خطافات الويب الصادرة."}, "uz": {"name": "API va Webhook kirishi", "description": "Buyurtmalar va hodisalar chiquvchi webhook''lar orqali o''z tizimingizga darhol yuboriladi."}}'::jsonb,
       "updatedAt" = NOW()
 WHERE "code" = 'api_access';

UPDATE "marketplace_addons"
   SET "description" = 'Sipariş ve rezervasyon SMS''leri. Gönderimler kontörle harcanır.',
       "i18n" = '{"tr": {"name": "SMS Bildirimleri", "description": "Sipariş ve rezervasyon SMS''leri. Gönderimler kontörle harcanır."}, "en": {"name": "SMS Notifications", "description": "Order and reservation SMS. Each send is paid for with credits."}, "ru": {"name": "SMS-уведомления", "description": "SMS о заказах и бронях. Каждая отправка расходует кредиты."}, "ar": {"name": "إشعارات الرسائل القصيرة", "description": "رسائل الطلبات والحجوزات. تُخصم كل رسالة من الرصيد."}, "uz": {"name": "SMS bildirishnomalari", "description": "Buyurtma va rezervatsiya SMS''lari. Har bir yuborish kredit hisobidan yechiladi."}}'::jsonb,
       "updatedAt" = NOW()
 WHERE "code" = 'sms_integration';

UPDATE "marketplace_addons"
   SET "description" = 'Gelen telefon çağrılarında müşteriyi otomatik tanıma ve tek tıkla sipariş açma. Bulut santral (Netgsm, Verimor, 3CX vb.) gerekir; USB arayan numara cihazları desteklenmez.',
       "i18n" = '{"tr": {"name": "Çağrı-ID Entegrasyonu", "description": "Gelen çağrılarda müşteriyi otomatik tanıyın, tek tıkla sipariş açın. Bulut santral (Netgsm, Verimor, 3CX vb.) gerekir; USB arayan numara cihazları desteklenmez."}, "en": {"name": "Caller-ID Integration", "description": "Recognise the customer on an incoming call and open an order in one click. Requires a cloud PBX (Netgsm, Verimor, 3CX etc.); USB caller-ID boxes are not supported."}, "ru": {"name": "Интеграция Caller-ID", "description": "Автоматическое распознавание клиента при входящем звонке и заказ в один клик. Нужна облачная АТС (Netgsm, Verimor, 3CX и др.); USB-определители номера не поддерживаются."}, "ar": {"name": "تكامل معرّف المتصل", "description": "التعرف تلقائيًا على العميل عند المكالمة الواردة وفتح طلب بنقرة واحدة. يتطلب سنترالًا سحابيًا (Netgsm أو Verimor أو 3CX وغيرها)؛ أجهزة معرّف المتصل عبر USB غير مدعومة."}, "uz": {"name": "Caller-ID integratsiyasi", "description": "Kiruvchi qo''ng''iroqda mijozni avtomatik aniqlang va bir bosishda buyurtma oching. Bulutli ATS (Netgsm, Verimor, 3CX va h.k.) kerak; USB caller-ID qurilmalari qo''llab-quvvatlanmaydi."}}'::jsonb,
       "updatedAt" = NOW()
 WHERE "code" = 'caller_id_integration';
