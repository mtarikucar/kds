import { LICENSE_ADDON_CODE } from "./catalog-validation";

/**
 * Package top-ups sold on the licence (= Başlangıç). Standart = licence +
 * plan_standard; Pro = licence + plan_standard + plan_pro. Immutable codes.
 */
export const STANDARD_ADDON_CODE = "plan_standard";
export const PRO_ADDON_CODE = "plan_pro";

/**
 * The à-la-carte product catalog — the single source of truth shared by the
 * seed (`prisma/seeds/seed-marketplace.ts`), the catalog data migration, and
 * the invariant specs.
 *
 * Sharing matters: a price that exists only in the seed means a fresh
 * developer database and production charge different amounts for the same
 * product, and nothing catches it until a customer complains.
 *
 * Codes are IMMUTABLE and never reused, so rows that already existed keep
 * their original code even where a tidier name suggests itself
 * (`advanced_reports`, not `module_reports`). Retired products are ARCHIVED,
 * never deleted — `TenantAddOn.addOnId` is onDelete: Restrict.
 *
 * Prices are KDV-INCLUSIVE kuruş, per licensing cycle for `annual` rows and
 * flat for `oneTime` rows. They are superadmin-editable at runtime; these are
 * the launch defaults.
 */

export interface AlaCarteProduct {
  code: string;
  /** Fallback name/description — the tr values, used when i18n misses. */
  name: string;
  description: string;
  kind:
    | "license"
    | "module"
    | "integration"
    | "capacity"
    | "credit"
    | "service";
  billing: "annual" | "oneTime";
  priceCents: number;
  grants: Record<string, boolean | number | string[]>;
  deps: string[];
  requiresLicense: boolean;
  creditKind?: "PHOTO" | "VIDEO" | "MODEL3D" | "SMS";
  creditUnits?: number;
  maxQuantity?: number;
  sortOrder: number;
  i18n: Record<string, { name: string; description: string }>;
}

const t = (
  tr: [string, string],
  en: [string, string],
  ru: [string, string],
  ar: [string, string],
  uz: [string, string],
) => ({
  tr: { name: tr[0], description: tr[1] },
  en: { name: en[0], description: en[1] },
  ru: { name: ru[0], description: ru[1] },
  ar: { name: ar[0], description: ar[1] },
  uz: { name: uz[0], description: uz[1] },
});

export const ALACARTE_CATALOG: AlaCarteProduct[] = [
  // ---------------------------------------------------------------- LICENSE
  {
    code: LICENSE_ADDON_CODE,
    name: "Başlangıç Paketi",
    description:
      "Yıllık Başlangıç paketi: POS ve adisyon, mutfak ekranı, menü, masa ve kat planı, QR menü, kasa, temel raporlar, ekip yönetimi, tüm güncellemeler ve günlük yedekleme. Satın alma tarihi hesabınızın yıl dönümü olur.",
    kind: "license",
    billing: "annual",
    // 18 Dec 2026 (second change that day): the owner dropped the free
    // package. After the 14-day trial the bottom tier is a small paid
    // package, priced under the cheapest rivals (AdisyonPlus 700 TL/mo,
    // Karekod Garson 750 TL/mo) at 420 TL/mo — the figure he named. The
    // licence row IS that package; Standart and Pro are top-ups on it, so the
    // anniversary / renewal / auto-charge machinery is unchanged.
    priceCents: 420_000,
    grants: {
      "feature.license": true,
      // What the panel lock checks. Also granted by the trial and by ops
      // exemptions (override), never by anything else.
      "feature.coreAccess": true,
    },
    deps: [],
    requiresLicense: false,
    sortOrder: 0,
    i18n: t(
      [
        "Başlangıç Paketi",
        "POS ve adisyon, mutfak ekranı, menü, masa ve kat planı, QR menü, kasa, temel raporlar, ekip yönetimi, tüm güncellemeler ve günlük yedekleme. Satın alma tarihi hesabınızın yıl dönümü olur.",
      ],
      [
        "Starter Package",
        "POS and orders, kitchen display, menu, tables and floor plan, QR menu, cash desk, basic reports, team management, all updates and daily backups. Its purchase date becomes your account anniversary.",
      ],
      [
        "Пакет Старт",
        "POS и счета, кухонный экран, меню, столы и план зала, QR-меню, касса, базовые отчёты, управление командой, все обновления и ежедневное резервное копирование. Дата покупки становится годовщиной аккаунта.",
      ],
      [
        "باقة البداية",
        "نقطة البيع والفواتير، شاشة المطبخ، القائمة، الطاولات ومخطط الصالة، قائمة QR، الصندوق، التقارير الأساسية، إدارة الفريق، جميع التحديثات والنسخ الاحتياطي اليومي. يصبح تاريخ الشراء ذكرى حسابك السنوية.",
      ],
      [
        "Boshlang'ich paket",
        "POS va hisob, oshxona ekrani, menyu, stollar va zal rejasi, QR menyu, kassa, asosiy hisobotlar, jamoani boshqarish, barcha yangilanishlar va kunlik zaxira nusxa. Sotib olingan sana hisobingiz yillik sanasi bo'ladi.",
      ],
    ),
  },
  {
    code: STANDARD_ADDON_CODE,
    name: "Standart yükseltmesi",
    description:
      "Başlangıç paketinin üzerine: gelişmiş rapor ve analitik, rezervasyon sistemi, personel yönetimi, öncelikli destek ve kendi e-Fatura entegratörünüzle bağlantı.",
    kind: "module",
    billing: "annual",
    // Başlangıç (4.200) + this (1.700) = Standart 5.900 TL/yr, unchanged
    // from the morning's three-package price.
    priceCents: 170_000,
    grants: {
      "feature.prioritySupport": true,
      // Folds with UNION against fiscal_hugin's ["hugin"].
      "integration.fiscal": ["efatura"],
      "feature.advancedReports": true,
      "feature.reservationSystem": true,
      "feature.personnelManagement": true,
    },
    deps: [],
    requiresLicense: true,
    sortOrder: 1,
    i18n: t(
      [
        "Standart yükseltmesi",
        "Başlangıç paketinin üzerine gelişmiş rapor ve analitik, rezervasyon, personel yönetimi, öncelikli destek ve kendi e-Fatura entegratörünüzle bağlantı.",
      ],
      [
        "Standart upgrade",
        "On top of Starter: advanced reports and analytics, reservations, staff management, priority support and connection to your own e-invoice provider.",
      ],
      [
        "Переход на Standart",
        "Сверх пакета Старт: расширенные отчёты и аналитика, бронирование, управление персоналом, приоритетная поддержка и подключение к вашему провайдеру электронных счетов.",
      ],
      [
        "الترقية إلى Standart",
        "فوق باقة البداية: تقارير وتحليلات متقدمة، الحجوزات، إدارة الموظفين، دعم ذو أولوية والربط بمزوّد الفاتورة الإلكترونية الخاص بك.",
      ],
      [
        "Standart'ga yangilash",
        "Boshlang'ich paket ustiga: kengaytirilgan hisobot va tahlil, rezervatsiya, xodimlarni boshqarish, ustuvor qo'llab-quvvatlash va o'z e-Faktura provayderingizga ulanish.",
      ],
    ),
  },
  {
    code: PRO_ADDON_CODE,
    name: "Pro yükseltmesi",
    description:
      "Standart paketin üzerine: stok ve maliyet yönetimi, paket servis entegrasyonları (Yemeksepeti, Getir, Trendyol Yemek, Migros), AI menü stüdyosu, webhook erişimi ve partner ekran API. Standart paketle birlikte alınır.",
    kind: "module",
    billing: "annual",
    // Başlangıç (4.200) + Standart (1.700) + this (4.000) = Pro 9.900 TL/yr. Sold as a top-up on
    // the licence rather than as a second licence so an upgrade mid-year is
    // just one prorated line, and a downgrade is just not renewing it.
    priceCents: 400_000,
    grants: {
      "feature.inventoryTracking": true,
      "feature.aiContentGeneration": true,
      "feature.apiAccess": true,
      "feature.externalDisplay": true,
      "integration.delivery": [
        "yemeksepeti",
        "getir",
        "trendyol_yemek",
        "migros",
      ],
      "feature.deliveryIntegration": true,
    },
    // Pro sits on Standart: an upgrade from Standart is this one line.
    deps: [STANDARD_ADDON_CODE],
    requiresLicense: true,
    sortOrder: 2,
    i18n: t(
      [
        "Pro yükseltmesi",
        "Standart paketin üzerine stok ve maliyet yönetimi, paket servis entegrasyonları, AI menü stüdyosu, webhook erişimi ve partner ekran API.",
      ],
      [
        "Pro upgrade",
        "On top of Standard: inventory and cost management, delivery platform integrations, AI menu studio, webhook access and partner display API.",
      ],
      [
        "Переход на Pro",
        "Сверх Стандарта: управление запасами и себестоимостью, интеграции служб доставки, AI-студия меню, доступ к вебхукам и API партнёрских экранов.",
      ],
      [
        "الترقية إلى Pro",
        "فوق الباقة القياسية: إدارة المخزون والتكاليف، تكاملات منصات التوصيل، استوديو القائمة بالذكاء الاصطناعي، الوصول إلى الويب هوك وواجهة شاشات الشركاء.",
      ],
      [
        "Pro'ga yangilash",
        "Standart ustiga: ombor va tannarx boshqaruvi, yetkazib berish platformalari integratsiyasi, AI menyu studiyasi, webhook kirishi va hamkor ekran API.",
      ],
    ),
  },

  // ---------------------------------------------------------------- MODULES
  {
    code: "module_personnel_card_shift",
    name: "Kartlı Vardiya",
    description:
      "Personel giriş-çıkışını RFID kart okutarak damgalar. Ucuz USB kart okuyucularla çalışır; puantaj, mola ve fazla mesai hesabı Standart paketteki personel kayıtlarının üstüne yazılır. Tek seferlik satın alma — yenileme ücreti yoktur, Standart ya da Pro paketiniz aktif olduğu sürece geçerlidir.",
    kind: "module",
    // oneTime is legal for a module: catalog-validation.ts pins a cadence only
    // for license/credit/service. The lock is permanent — purchase() leaves
    // currentPeriodEnd NULL, the sweeper only scans `not: null`, and the
    // projector writes validUntil = null.
    billing: "oneTime",
    priceCents: 400_000,
    grants: { "feature.cardShift": true },
    // Personnel management ships inside the Standart top-up.
    deps: [STANDARD_ADDON_CODE],
    requiresLicense: true,
    sortOrder: 18,
    i18n: t(
      [
        "Kartlı Vardiya",
        "Personel giriş-çıkışını RFID kart okutarak damgalar. Ucuz USB kart okuyucularla çalışır; puantaj, mola ve fazla mesai hesabı Standart paketteki personel kayıtlarının üstüne yazılır. Tek seferlik satın alma — yenileme ücreti yoktur, Standart ya da Pro paketiniz aktif olduğu sürece geçerlidir.",
      ],
      [
        "Card Shift",
        "Staff clock in and out by tapping an RFID card. It works with inexpensive USB readers; attendance, breaks and overtime are written onto the staff records of the Standard package. One-time purchase — there is no renewal fee, and it stays available for as long as your Standard or Pro package is active.",
      ],
      [
        "Смена по карте",
        "Сотрудники отмечают приход и уход, прикладывая RFID-карту. Работает с недорогими USB-считывателями; учёт времени, перерывы и сверхурочные пишутся поверх записей персонала пакета Standart. Разовая покупка — плата за продление отсутствует, доступ сохраняется, пока действует ваш пакет Standart или Pro.",
      ],
      [
        "الوردية بالبطاقة",
        "يسجّل الموظفون الدخول والخروج بتمرير بطاقة RFID. يعمل مع قارئات USB غير المكلفة؛ تُكتب سجلات الحضور والاستراحات والعمل الإضافي فوق سجلات الموظفين في باقة Standart. شراء لمرة واحدة — لا توجد رسوم تجديد، ويظل متاحًا ما دامت باقة Standart أو Pro سارية.",
      ],
      [
        "Karta bilan smena",
        "Xodimlar RFID kartani o'qitib kelish-ketishni qayd etadi. Arzon USB o'quvchilar bilan ishlaydi; davomat, tanaffus va qo'shimcha ish vaqti Standart paketdagi xodimlar yozuvlari ustiga yoziladi. Bir martalik xarid — yangilash to'lovi yo'q, Standart yoki Pro paketingiz faol bo'lgunicha amal qiladi.",
      ],
    ),
  },
  // `priority_support` (₺1.990) lived here until v3.6.7. It is now part of the
  // licence, which grants `feature.prioritySupport` directly.

  // ----------------------------------------------------------- INTEGRATIONS
  // `fiscal_efatura` (₺1.990) lived here until v3.6.7. It is now part of the
  // licence, which grants `integration.fiscal: ["efatura"]` directly. That
  // grant folds with UNION, so `fiscal_hugin` below still adds "hugin"
  // alongside it rather than replacing it.
  {
    code: "fiscal_hugin",
    name: "ÖKC / Yazarkasa (Hugin)",
    description:
      "Hugin yazarkasa ile entegre fiş kesimi ve mali rapor senkronizasyonu.",
    kind: "integration",
    billing: "annual",
    priceCents: 299_000,
    grants: { "integration.fiscal": ["hugin"] },
    // The pre-3.3 catalog gated this on `plan:PRO`. Plans are retired, so the
    // dep is cleared — leaving it would 400 every purchase the moment
    // Tenant.currentPlanId goes null.
    deps: [],
    requiresLicense: true,
    sortOrder: 24,
    i18n: t(
      [
        "ÖKC / Yazarkasa (Hugin)",
        "Hugin yazarkasa ile entegre fiş kesimi ve mali rapor senkronizasyonu.",
      ],
      [
        "Fiscal Printer (Hugin)",
        "Integrated receipt printing and fiscal report sync with a Hugin device.",
      ],
      [
        "Фискальный регистратор (Hugin)",
        "Интегрированная печать чеков и синхронизация фискальных отчётов с Hugin.",
      ],
      [
        "الطابعة الضريبية (Hugin)",
        "طباعة إيصالات متكاملة ومزامنة التقارير الضريبية مع جهاز Hugin.",
      ],
      [
        "Fiskal printer (Hugin)",
        "Hugin qurilmasi bilan integratsiyalashgan chek chiqarish va fiskal hisobot sinxronizatsiyasi.",
      ],
    ),
  },
  {
    code: "caller_id_integration",
    name: "Çağrı-ID Entegrasyonu",
    description:
      "Gelen telefon çağrılarında müşteriyi otomatik tanıma ve tek tıkla sipariş açma. Bulut santral (Netgsm, Verimor, 3CX vb.) gerekir; USB arayan numara cihazları desteklenmez.",
    kind: "integration",
    billing: "annual",
    priceCents: 149_000,
    grants: { "integration.caller": ["generic"] },
    deps: [],
    requiresLicense: true,
    sortOrder: 25,
    i18n: t(
      [
        "Çağrı-ID Entegrasyonu",
        "Gelen çağrılarda müşteriyi otomatik tanıyın, tek tıkla sipariş açın. Bulut santral (Netgsm, Verimor, 3CX vb.) gerekir; USB arayan numara cihazları desteklenmez.",
      ],
      [
        "Caller-ID Integration",
        "Recognise the customer on an incoming call and open an order in one click. Requires a cloud PBX (Netgsm, Verimor, 3CX etc.); USB caller-ID boxes are not supported.",
      ],
      [
        "Интеграция Caller-ID",
        "Автоматическое распознавание клиента при входящем звонке и заказ в один клик. Нужна облачная АТС (Netgsm, Verimor, 3CX и др.); USB-определители номера не поддерживаются.",
      ],
      [
        "تكامل معرّف المتصل",
        "التعرف تلقائيًا على العميل عند المكالمة الواردة وفتح طلب بنقرة واحدة. يتطلب سنترالًا سحابيًا (Netgsm أو Verimor أو 3CX وغيرها)؛ أجهزة معرّف المتصل عبر USB غير مدعومة.",
      ],
      [
        "Caller-ID integratsiyasi",
        "Kiruvchi qo'ng'iroqda mijozni avtomatik aniqlang va bir bosishda buyurtma oching. Bulutli ATS (Netgsm, Verimor, 3CX va h.k.) kerak; USB caller-ID qurilmalari qo'llab-quvvatlanmaydi.",
      ],
    ),
  },
  {
    code: "custom_domain",
    name: "Kendi Alan Adı",
    description:
      "QR menünüz ve online sipariş siteniz kendi alan adınızda açılır (ör. menu.restoraniniz.com). SSL sertifikası otomatik; alan adını siz alırsınız, bağlantı ayarını panel adım adım gösterir.",
    kind: "module",
    billing: "annual",
    // 19 Dec 2026: the owner made the own domain a paid extra. Each domain
    // is a Cloudflare for SaaS hostname (100 free to us, then billed), so it
    // is sold per restaurant rather than bundled. Price is my pick, under the
    // Caller-ID add-on; superadmin-editable.
    priceCents: 120_000,
    grants: { "feature.customDomain": true },
    deps: [],
    requiresLicense: true,
    sortOrder: 27,
    i18n: t(
      [
        "Kendi Alan Adı",
        "QR menünüz ve online sipariş siteniz kendi alan adınızda açılır (ör. menu.restoraniniz.com). SSL otomatik; bağlantı ayarını panel adım adım gösterir.",
      ],
      [
        "Own Domain",
        "Your QR menu and online ordering site open on your own domain (e.g. menu.yourrestaurant.com). SSL is automatic; the panel walks you through the DNS setup.",
      ],
      [
        "Собственный домен",
        "QR-меню и сайт онлайн-заказов открываются на вашем домене (например, menu.vashrestoran.com). SSL автоматически; панель пошагово покажет настройку DNS.",
      ],
      [
        "نطاق خاص",
        "تفتح قائمة QR وموقع الطلب عبر الإنترنت على نطاقك الخاص (مثل menu.restaurant.com). شهادة SSL تلقائية؛ وتعرض اللوحة إعداد DNS خطوة بخطوة.",
      ],
      [
        "O'z domeni",
        "QR menyu va onlayn buyurtma saytingiz o'z domeningizda ochiladi (masalan, menu.restoraningiz.com). SSL avtomatik; panel DNS sozlamasini bosqichma-bosqich ko'rsatadi.",
      ],
    ),
  },
  {
    code: "domain_registration",
    name: "Alan Adı (yıllık)",
    description:
      "Kendi alan adınızı panelden arayıp satın alın (.com, .net, .org, .xyz, .app). Kayıt, DNS ve SSL otomatik yapılır; QR menünüz ve sipariş siteniz doğrudan bu adreste açılır. Kendi Alan Adı eki gerekir.",
    kind: "module",
    billing: "annual",
    // 20 Dec 2026: the owner asked for domain purchase as a paid extra.
    // Registered at cost through Cloudflare Registrar ($5-15/yr for the
    // offered extensions, charged to us only after the customer pays).
    // Price is my pick; superadmin-editable.
    priceCents: 99_000,
    grants: { "feature.registeredDomain": true },
    deps: ["custom_domain"],
    requiresLicense: true,
    maxQuantity: 1,
    sortOrder: 28,
    i18n: t(
      [
        "Alan Adı (yıllık)",
        "Kendi alan adınızı panelden arayıp satın alın (.com, .net, .org, .xyz, .app). Kayıt, DNS ve SSL otomatik; QR menünüz ve sipariş siteniz doğrudan bu adreste açılır. Kendi Alan Adı eki gerekir.",
      ],
      [
        "Domain Name (yearly)",
        "Search and buy your own domain from the panel (.com, .net, .org, .xyz, .app). Registration, DNS and SSL are automatic; your QR menu and order site open right on it. Requires the Own Domain add-on.",
      ],
      [
        "Доменное имя (годовое)",
        "Найдите и купите свой домен прямо в панели (.com, .net, .org, .xyz, .app). Регистрация, DNS и SSL автоматически; QR-меню и сайт заказов открываются на нём. Нужно дополнение «Собственный домен».",
      ],
      [
        "اسم نطاق (سنوي)",
        "ابحث عن نطاقك واشتره من اللوحة (.com و.net و.org و.xyz و.app). التسجيل وDNS وSSL تلقائية؛ وتفتح قائمة QR وموقع الطلب عليه مباشرة. يتطلب إضافة النطاق الخاص.",
      ],
      [
        "Domen nomi (yillik)",
        "O'z domeningizni paneldan qidirib sotib oling (.com, .net, .org, .xyz, .app). Ro'yxatdan o'tkazish, DNS va SSL avtomatik; QR menyu va buyurtma saytingiz shu manzilda ochiladi. O'z domeni qo'shimchasi kerak.",
      ],
    ),
  },
  {
    code: "sms_integration",
    name: "SMS Bildirimleri",
    description:
      "Sipariş ve rezervasyon SMS'leri. Gönderimler kontörle harcanır.",
    kind: "integration",
    billing: "annual",
    priceCents: 99_000,
    grants: { "integration.sms": ["*"] },
    deps: [],
    requiresLicense: true,
    sortOrder: 26,
    i18n: t(
      [
        "SMS Bildirimleri",
        "Sipariş ve rezervasyon SMS'leri. Gönderimler kontörle harcanır.",
      ],
      [
        "SMS Notifications",
        "Order and reservation SMS. Each send is paid for with credits.",
      ],
      [
        "SMS-уведомления",
        "SMS о заказах и бронях. Каждая отправка расходует кредиты.",
      ],
      [
        "إشعارات الرسائل القصيرة",
        "رسائل الطلبات والحجوزات. تُخصم كل رسالة من الرصيد.",
      ],
      [
        "SMS bildirishnomalari",
        "Buyurtma va rezervatsiya SMS'lari. Har bir yuborish kredit hisobidan yechiladi.",
      ],
    ),
  },

  // -------------------------------------------------------------- CAPACITY
  {
    code: "extra_branch",
    name: "Ek Şube",
    description:
      "Hesabınıza bir şube daha ekler. İlk şube pakete dahildir. Adet olarak alınabilir.",
    kind: "capacity",
    billing: "annual",
    priceCents: 399_000,
    grants: { "limit.maxBranches": 1, "feature.multiLocation": true },
    deps: [],
    requiresLicense: true,
    maxQuantity: 100,
    sortOrder: 30,
    i18n: t(
      ["Ek Şube", "Hesabınıza bir şube daha ekler. İlk şube pakete dahildir."],
      [
        "Extra Branch",
        "Adds one more branch to your account. The first branch is included in your package.",
      ],
      [
        "Дополнительный филиал",
        "Добавляет ещё один филиал. Первый филиал входит в пакет.",
      ],
      ["فرع إضافي", "يضيف فرعًا آخر إلى حسابك. الفرع الأول مشمول في باقتك."],
      [
        "Qo'shimcha filial",
        "Hisobingizga yana bitta filial qo'shadi. Birinchi filial paketga kiritilgan.",
      ],
    ),
  },

  // --------------------------------------------------------------- CREDITS
  {
    code: "credit_ai_photo_100",
    name: "100 AI Görsel Kontörü",
    description:
      "100 adet yapay zekâ ürün görseli üretim hakkı. Süresi yoktur, tükenene kadar geçerlidir.",
    kind: "credit",
    billing: "oneTime",
    priceCents: 69_000,
    grants: {},
    deps: [PRO_ADDON_CODE],
    requiresLicense: false,
    creditKind: "PHOTO",
    creditUnits: 100,
    sortOrder: 40,
    i18n: t(
      [
        "100 AI Görsel Kontörü",
        "100 adet yapay zekâ görsel üretimi. Süresiz — tükenene kadar geçerli.",
      ],
      [
        "100 AI Image Credits",
        "100 AI image generations. No expiry — valid until consumed.",
      ],
      [
        "100 кредитов AI-изображений",
        "100 генераций изображений ИИ. Без срока — действуют до израсходования.",
      ],
      [
        "100 رصيد صور بالذكاء الاصطناعي",
        "100 عملية إنشاء صورة. بلا انتهاء صلاحية — صالحة حتى النفاد.",
      ],
      [
        "100 ta AI rasm krediti",
        "100 ta AI rasm yaratish. Muddatsiz — tugaguncha amal qiladi.",
      ],
    ),
  },
  {
    code: "credit_ai_video_20",
    name: "20 AI Video Kontörü",
    description:
      "20 adet yapay zekâ ürün videosu üretim hakkı. Süresi yoktur, tükenene kadar geçerlidir.",
    kind: "credit",
    billing: "oneTime",
    priceCents: 89_000,
    grants: {},
    deps: [PRO_ADDON_CODE],
    requiresLicense: false,
    creditKind: "VIDEO",
    creditUnits: 20,
    sortOrder: 41,
    i18n: t(
      [
        "20 AI Video Kontörü",
        "20 adet yapay zekâ video üretimi. Süresiz — tükenene kadar geçerli.",
      ],
      [
        "20 AI Video Credits",
        "20 AI video generations. No expiry — valid until consumed.",
      ],
      [
        "20 кредитов AI-видео",
        "20 генераций видео ИИ. Без срока — действуют до израсходования.",
      ],
      [
        "20 رصيد فيديو بالذكاء الاصطناعي",
        "20 عملية إنشاء فيديو. بلا انتهاء صلاحية — صالحة حتى النفاد.",
      ],
      [
        "20 ta AI video krediti",
        "20 ta AI video yaratish. Muddatsiz — tugaguncha amal qiladi.",
      ],
    ),
  },
  {
    code: "credit_ai_3d_10",
    name: "10 AI 3D Model Kontörü",
    description:
      "10 adet yapay zekâ 3D ürün modeli üretim hakkı. Süresi yoktur, tükenene kadar geçerlidir.",
    kind: "credit",
    billing: "oneTime",
    priceCents: 79_000,
    grants: {},
    deps: [PRO_ADDON_CODE],
    requiresLicense: false,
    creditKind: "MODEL3D",
    creditUnits: 10,
    sortOrder: 42,
    i18n: t(
      [
        "10 AI 3D Model Kontörü",
        "10 adet yapay zekâ 3D model üretimi. Süresiz — tükenene kadar geçerli.",
      ],
      [
        "10 AI 3D Model Credits",
        "10 AI 3D model generations. No expiry — valid until consumed.",
      ],
      [
        "10 кредитов AI 3D-моделей",
        "10 генераций 3D-моделей ИИ. Без срока — действуют до израсходования.",
      ],
      [
        "10 رصيد نموذج ثلاثي الأبعاد",
        "10 عمليات إنشاء نموذج ثلاثي الأبعاد. بلا انتهاء صلاحية — صالحة حتى النفاد.",
      ],
      [
        "10 ta AI 3D model krediti",
        "10 ta AI 3D model yaratish. Muddatsiz — tugaguncha amal qiladi.",
      ],
    ),
  },
  {
    code: "credit_sms_500",
    name: "500 SMS Kontörü",
    description:
      "500 adet SMS gönderim hakkı. Süresi yoktur, tükenene kadar geçerlidir.",
    kind: "credit",
    billing: "oneTime",
    priceCents: 49_000,
    grants: {},
    deps: ["sms_integration"],
    requiresLicense: false,
    creditKind: "SMS",
    creditUnits: 500,
    sortOrder: 43,
    i18n: t(
      [
        "500 SMS Kontörü",
        "500 adet SMS gönderimi. Süresiz — tükenene kadar geçerli.",
      ],
      ["500 SMS Credits", "500 SMS sends. No expiry — valid until consumed."],
      [
        "500 SMS-кредитов",
        "500 отправок SMS. Без срока — действуют до израсходования.",
      ],
      [
        "500 رصيد رسائل قصيرة",
        "500 عملية إرسال رسالة. بلا انتهاء صلاحية — صالحة حتى النفاد.",
      ],
      [
        "500 ta SMS krediti",
        "500 ta SMS yuborish. Muddatsiz — tugaguncha amal qiladi.",
      ],
    ),
  },

  // --------------------------------------------------------------- SERVICE
  // NES e-Fatura kontör packs (19 Dec 2026). Credits live at NES, not here:
  // a purchase emails ops (EfaturaKontorOrderService) to load them onto the
  // restaurant's NES account. kind 'service' so the same pack can be bought
  // again (the duplicate guard skips services).
  {
    code: "efatura_kontor_100",
    name: "100 e-Fatura Kontörü",
    description:
      "NES Bilgi üzerinden 100 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.",
    kind: "service",
    billing: "oneTime",
    priceCents: 82_800,
    grants: {},
    deps: [],
    requiresLicense: false,
    sortOrder: 61,
    i18n: t(
      [
        "100 e-Fatura Kontörü",
        "NES Bilgi üzerinden 100 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.",
      ],
      [
        "100 e-Invoice Credits",
        "100 e-Invoice / e-Archive documents via NES Bilgi. Each sent or received document uses 1 credit; credits are valid for 1 year. Loaded onto your NES account within 1 business day of purchase.",
      ],
      [
        "100 кредитов электронных счетов",
        "100 электронных счетов / e-Arşiv через NES Bilgi. Каждый отправленный или полученный документ — 1 кредит, срок действия 1 год. Зачисляются на ваш аккаунт NES в течение 1 рабочего дня после покупки.",
      ],
      [
        "100 رصيد فاتورة إلكترونية",
        "100 مستند فاتورة إلكترونية / أرشيف إلكتروني عبر NES Bilgi. كل مستند مُرسل أو مُستلم يستهلك رصيدًا واحدًا، وصلاحية الرصيد سنة واحدة. يُحمَّل على حساب NES الخاص بك خلال يوم عمل واحد من الشراء.",
      ],
      [
        "100 ta e-Faktura krediti",
        "NES Bilgi orqali 100 ta e-Faktura / e-Arxiv hujjati. Har bir yuborilgan yoki qabul qilingan hujjat 1 kredit, kredit 1 yil amal qiladi. Xariddan keyin 1 ish kuni ichida NES hisobingizga yuklanadi.",
      ],
    ),
  },
  {
    code: "efatura_kontor_500",
    name: "500 e-Fatura Kontörü",
    description:
      "NES Bilgi üzerinden 500 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.",
    kind: "service",
    billing: "oneTime",
    priceCents: 262_800,
    grants: {},
    deps: [],
    requiresLicense: false,
    sortOrder: 62,
    i18n: t(
      [
        "500 e-Fatura Kontörü",
        "NES Bilgi üzerinden 500 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.",
      ],
      [
        "500 e-Invoice Credits",
        "500 e-Invoice / e-Archive documents via NES Bilgi. Each sent or received document uses 1 credit; credits are valid for 1 year. Loaded onto your NES account within 1 business day of purchase.",
      ],
      [
        "500 кредитов электронных счетов",
        "500 электронных счетов / e-Arşiv через NES Bilgi. Каждый отправленный или полученный документ — 1 кредит, срок действия 1 год. Зачисляются на ваш аккаунт NES в течение 1 рабочего дня после покупки.",
      ],
      [
        "500 رصيد فاتورة إلكترونية",
        "500 مستند فاتورة إلكترونية / أرشيف إلكتروني عبر NES Bilgi. كل مستند مُرسل أو مُستلم يستهلك رصيدًا واحدًا، وصلاحية الرصيد سنة واحدة. يُحمَّل على حساب NES الخاص بك خلال يوم عمل واحد من الشراء.",
      ],
      [
        "500 ta e-Faktura krediti",
        "NES Bilgi orqali 500 ta e-Faktura / e-Arxiv hujjati. Har bir yuborilgan yoki qabul qilingan hujjat 1 kredit, kredit 1 yil amal qiladi. Xariddan keyin 1 ish kuni ichida NES hisobingizga yuklanadi.",
      ],
    ),
  },
  {
    code: "efatura_kontor_1000",
    name: "1.000 e-Fatura Kontörü",
    description:
      "NES Bilgi üzerinden 1.000 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.",
    kind: "service",
    billing: "oneTime",
    priceCents: 442_800,
    grants: {},
    deps: [],
    requiresLicense: false,
    sortOrder: 63,
    i18n: t(
      [
        "1.000 e-Fatura Kontörü",
        "NES Bilgi üzerinden 1.000 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.",
      ],
      [
        "1.000 e-Invoice Credits",
        "1.000 e-Invoice / e-Archive documents via NES Bilgi. Each sent or received document uses 1 credit; credits are valid for 1 year. Loaded onto your NES account within 1 business day of purchase.",
      ],
      [
        "1.000 кредитов электронных счетов",
        "1.000 электронных счетов / e-Arşiv через NES Bilgi. Каждый отправленный или полученный документ — 1 кредит, срок действия 1 год. Зачисляются на ваш аккаунт NES в течение 1 рабочего дня после покупки.",
      ],
      [
        "1.000 رصيد فاتورة إلكترونية",
        "1.000 مستند فاتورة إلكترونية / أرشيف إلكتروني عبر NES Bilgi. كل مستند مُرسل أو مُستلم يستهلك رصيدًا واحدًا، وصلاحية الرصيد سنة واحدة. يُحمَّل على حساب NES الخاص بك خلال يوم عمل واحد من الشراء.",
      ],
      [
        "1.000 ta e-Faktura krediti",
        "NES Bilgi orqali 1.000 ta e-Faktura / e-Arxiv hujjati. Har bir yuborilgan yoki qabul qilingan hujjat 1 kredit, kredit 1 yil amal qiladi. Xariddan keyin 1 ish kuni ichida NES hisobingizga yuklanadi.",
      ],
    ),
  },
  {
    code: "efatura_kontor_5000",
    name: "5.000 e-Fatura Kontörü",
    description:
      "NES Bilgi üzerinden 5.000 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.",
    kind: "service",
    billing: "oneTime",
    priceCents: 1_548_000,
    grants: {},
    deps: [],
    requiresLicense: false,
    sortOrder: 64,
    i18n: t(
      [
        "5.000 e-Fatura Kontörü",
        "NES Bilgi üzerinden 5.000 e-Fatura / e-Arşiv belgesi. Gönderilen ya da alınan her belge 1 kontördür, kontör 1 yıl geçerlidir. Satın alımdan sonra en geç 1 iş günü içinde NES hesabınıza yüklenir.",
      ],
      [
        "5.000 e-Invoice Credits",
        "5.000 e-Invoice / e-Archive documents via NES Bilgi. Each sent or received document uses 1 credit; credits are valid for 1 year. Loaded onto your NES account within 1 business day of purchase.",
      ],
      [
        "5.000 кредитов электронных счетов",
        "5.000 электронных счетов / e-Arşiv через NES Bilgi. Каждый отправленный или полученный документ — 1 кредит, срок действия 1 год. Зачисляются на ваш аккаунт NES в течение 1 рабочего дня после покупки.",
      ],
      [
        "5.000 رصيد فاتورة إلكترونية",
        "5.000 مستند فاتورة إلكترونية / أرشيف إلكتروني عبر NES Bilgi. كل مستند مُرسل أو مُستلم يستهلك رصيدًا واحدًا، وصلاحية الرصيد سنة واحدة. يُحمَّل على حساب NES الخاص بك خلال يوم عمل واحد من الشراء.",
      ],
      [
        "5.000 ta e-Faktura krediti",
        "NES Bilgi orqali 5.000 ta e-Faktura / e-Arxiv hujjati. Har bir yuborilgan yoki qabul qilingan hujjat 1 kredit, kredit 1 yil amal qiladi. Xariddan keyin 1 ish kuni ichida NES hisobingizga yuklanadi.",
      ],
    ),
  },
  {
    code: "onsite_install_full",
    name: "Yerinde Kurulum & Eğitim",
    description:
      "Tam gün yerinde kurulum, cihaz devreye alma ve personel eğitimi. Tek seferlik hizmet.",
    kind: "service",
    billing: "oneTime",
    priceCents: 750_000,
    grants: {},
    deps: [],
    requiresLicense: false,
    sortOrder: 50,
    i18n: t(
      [
        "Yerinde Kurulum & Eğitim",
        "Tam gün yerinde kurulum, cihaz devreye alma ve personel eğitimi.",
      ],
      [
        "On-site Installation & Training",
        "A full day of on-site installation, device commissioning and staff training.",
      ],
      [
        "Установка и обучение на месте",
        "Полный день установки на месте, ввода устройств в эксплуатацию и обучения персонала.",
      ],
      [
        "التركيب والتدريب في الموقع",
        "يوم كامل من التركيب في الموقع وتشغيل الأجهزة وتدريب الموظفين.",
      ],
      [
        "Joyida o'rnatish va o'qitish",
        "To'liq kunlik joyida o'rnatish, qurilmalarni ishga tushirish va xodimlarni o'qitish.",
      ],
    ),
  },
];

/**
 * Products retired by the à-la-carte model. ARCHIVED, never deleted:
 * `MarketplaceAddOn.code` may not be reused and `TenantAddOn.addOnId` is
 * onDelete: Restrict, so a delete would either orphan or fail.
 *
 * The first three granted `limit.kdsScreens` / `limit.kdsStations` /
 * `limit.tablets` — keys no enforcement code has ever read. They were sold and
 * enforced nothing; à-la-carte drops device capacity pricing entirely.
 *
 * `priority_support` and `fiscal_efatura` were retired by the v3.6.7
 * repricing: their grants moved INTO the licence rather than disappearing, so
 * a tenant who already owns either keeps the capability twice over (their own
 * archived row still grants it, and the licence now grants it too — both fold
 * idempotently). Nobody loses access; they simply stop being separately
 * purchasable.
 */
export const RETIRED_ADDON_CODES = [
  "kds_extra_screen",
  "kds_extra_station",
  "extra_tablet",
  "priority_support",
  "fiscal_efatura",
  // v3.6.8: the three per-platform delivery SKUs folded into the single
  // `delivery_platforms` package. ARCHIVED, never deleted — `code` is not
  // reusable and TenantAddOn.addOnId is onDelete: Restrict. The projector
  // reads TenantAddOn without consulting the catalog row's status, so an
  // existing owner keeps the grant mid-cycle; the migration additionally
  // MOVES ownership onto the package row so the renewal invoice does not
  // silently lose the line at the anniversary.
  "delivery_yemeksepeti",
  "delivery_getir",
  "delivery_trendyol_yemek",
  // v4.19 three-package model: these are now part of Standart (licence) or
  // Pro (plan_pro) and no longer sold one by one. Existing rows keep granting.
  "advanced_reports",
  "module_inventory",
  "module_reservations",
  "module_personnel",
  "module_ai_studio",
  "api_access",
  "module_external_display",
  "delivery_platforms",
] as const;

export const ALACARTE_CATALOG_BY_CODE: ReadonlyMap<string, AlaCarteProduct> =
  new Map(ALACARTE_CATALOG.map((p) => [p.code, p]));
