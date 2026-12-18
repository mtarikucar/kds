-- @doctor:idempotent verified=marketplace_addons: plain UPDATEs of description/i18n to fixed values on two codes. Re-running converges. Touches no tenant_addons, entitlements or orders.
--
-- Store copy still described the retired free-core model on two cards:
--   extra_branch               — "İlk şube ücretsizdir" -> "İlk şube pakete dahildir"
--   module_personnel_card_shift — pointed at the archived "Personel Yönetimi"
--                                  module and "lisansınız"; personnel now ships
--                                  in the Standart package.
-- Source of truth: src/modules/marketplace/alacarte-catalog.const.ts.

UPDATE "marketplace_addons"
   SET "description" = 'Hesabınıza bir şube daha ekler. İlk şube pakete dahildir. Adet olarak alınabilir.',
       "i18n" = '{"ar": {"name": "فرع إضافي", "description": "يضيف فرعًا آخر إلى حسابك. الفرع الأول مشمول في باقتك."}, "en": {"name": "Extra Branch", "description": "Adds one more branch to your account. The first branch is included in your package."}, "ru": {"name": "Дополнительный филиал", "description": "Добавляет ещё один филиал. Первый филиал входит в пакет."}, "tr": {"name": "Ek Şube", "description": "Hesabınıza bir şube daha ekler. İlk şube pakete dahildir."}, "uz": {"name": "Qo''shimcha filial", "description": "Hisobingizga yana bitta filial qo''shadi. Birinchi filial paketga kiritilgan."}}'::jsonb,
       "updatedAt" = NOW()
 WHERE "code" = 'extra_branch';

UPDATE "marketplace_addons"
   SET "description" = 'Personel giriş-çıkışını RFID kart okutarak damgalar. Ucuz USB kart okuyucularla çalışır; puantaj, mola ve fazla mesai hesabı Standart paketteki personel kayıtlarının üstüne yazılır. Tek seferlik satın alma — yenileme ücreti yoktur, Standart ya da Pro paketiniz aktif olduğu sürece geçerlidir.',
       "i18n" = '{"ar": {"name": "الوردية بالبطاقة", "description": "يسجّل الموظفون الدخول والخروج بتمرير بطاقة RFID. يعمل مع قارئات USB غير المكلفة؛ تُكتب سجلات الحضور والاستراحات والعمل الإضافي فوق سجلات الموظفين في باقة Standart. شراء لمرة واحدة — لا توجد رسوم تجديد، ويظل متاحًا ما دامت باقة Standart أو Pro سارية."}, "en": {"name": "Card Shift", "description": "Staff clock in and out by tapping an RFID card. It works with inexpensive USB readers; attendance, breaks and overtime are written onto the staff records of the Standard package. One-time purchase — there is no renewal fee, and it stays available for as long as your Standard or Pro package is active."}, "ru": {"name": "Смена по карте", "description": "Сотрудники отмечают приход и уход, прикладывая RFID-карту. Работает с недорогими USB-считывателями; учёт времени, перерывы и сверхурочные пишутся поверх записей персонала пакета Standart. Разовая покупка — плата за продление отсутствует, доступ сохраняется, пока действует ваш пакет Standart или Pro."}, "tr": {"name": "Kartlı Vardiya", "description": "Personel giriş-çıkışını RFID kart okutarak damgalar. Ucuz USB kart okuyucularla çalışır; puantaj, mola ve fazla mesai hesabı Standart paketteki personel kayıtlarının üstüne yazılır. Tek seferlik satın alma — yenileme ücreti yoktur, Standart ya da Pro paketiniz aktif olduğu sürece geçerlidir."}, "uz": {"name": "Karta bilan smena", "description": "Xodimlar RFID kartani o''qitib kelish-ketishni qayd etadi. Arzon USB o''quvchilar bilan ishlaydi; davomat, tanaffus va qo''shimcha ish vaqti Standart paketdagi xodimlar yozuvlari ustiga yoziladi. Bir martalik xarid — yangilash to''lovi yo''q, Standart yoki Pro paketingiz faol bo''lgunicha amal qiladi."}}'::jsonb,
       "updatedAt" = NOW()
 WHERE "code" = 'module_personnel_card_shift';

