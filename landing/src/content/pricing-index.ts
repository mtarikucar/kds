/**
 * Sourced price index for /tr/restoran-yazilimi-fiyatlari.
 *
 * WHY THIS EXISTS. Turkish restaurant-software comparisons routinely run to
 * thousands of words without a single ₺ figure, and the ones that do quote
 * numbers mix VAT-inclusive and VAT-exclusive prices without saying which is
 * which. A dated table where every row names its source and its VAT basis is a
 * position nobody in this market holds.
 *
 * RULES FOR EDITING. These are not style preferences; publishing a competitor's
 * price wrongly is a real harm and an easy lawsuit.
 *
 *   1. Every row is read off the vendor's own page. Never a blog, never a
 *      listicle, never a search-result snippet, never another comparison.
 *   2. `priceText` is what the page says, verbatim, including "+KDV" and any
 *      strike-through/discount framing.
 *   3. `vat` is never guessed. If the page does not state it, it is 'unstated'
 *      and the table says so in words.
 *   4. Foreign-currency prices stay in their currency. Converting them would
 *      bake in an exchange rate that is wrong within days and would make us the
 *      source of a number the vendor never published.
 *   5. `capturedAt` is the day the page was actually read.
 *
 * STALENESS. scripts/pricing-freshness.mjs fails the build when a row is older
 * than MAX_AGE_DAYS. A price index that silently rots is worse than none: it
 * keeps its authority while losing its accuracy.
 */

export const MAX_AGE_DAYS = 120;

export type VatBasis = 'included' | 'excluded' | 'unstated';
export type Period = 'monthly' | 'yearly' | 'one-time';

export interface PriceRow {
  vendor: string;
  plan: string;
  priceText: string;
  currency: 'TRY' | 'USD' | 'EUR';
  period: Period;
  vat: VatBasis;
  /** What the price does and does not cover, stated plainly. */
  note?: string;
  sourceUrl: string;
  capturedAt: string;
}

// Menulux was removed on 2026-12-17: its POS and QR-menu price sections no
// longer show any figure, only "Teklif Al" / "Detaylı Bilgi" buttons. Re-add it
// only if the vendor's own page publishes plan prices again.
export const ROWS: PriceRow[] = [
  // ---------------------------------------------------------------- Adisyo
  {
    vendor: 'Adisyo',
    plan: 'Lite — yıllık peşin',
    priceText: 'Yıllık ₺12.500 + KDV · yıllık peşin',
    currency: 'TRY',
    period: 'yearly',
    vat: 'excluded',
    note: '1-3 personel. Adisyon ve masa yönetimi. QR menü bu pakete dahil değil; ayrı ek modül olarak ücretlendiriliyor. Sayfada "Yılda ₺2.500 tasarruf" yazıyor.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Standart — yıllık peşin',
    priceText: 'Yıllık ₺18.500 + KDV · yıllık peşin',
    currency: 'TRY',
    period: 'yearly',
    vat: 'excluded',
    note: '4-7 personel. Sayfada "en çok tercih edilen" olarak işaretli. Mutfak ekranı, stok & reçete ve kuver & garsoniye modülleri bu pakette.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Pro — yıllık peşin',
    priceText: 'Yıllık ₺25.800 + KDV · yıllık peşin',
    currency: 'TRY',
    period: 'yearly',
    vat: 'excluded',
    note: 'Personel sınırı yok ("Çok personel"). Müşteri sadakat, otel yönetim, rapor sihirbazı ve maliyet-karlılık modülleri bu pakette.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Lite — aylık ödeme',
    priceText: '₺1.250/ay + KDV · aylık',
    currency: 'TRY',
    period: 'monthly',
    vat: 'excluded',
    note: '1-3 personel. Aylık kartlar artık açıkça "+ KDV" yazıyor.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Standart — aylık ödeme',
    priceText: '₺1.850/ay + KDV · aylık',
    currency: 'TRY',
    period: 'monthly',
    vat: 'excluded',
    note: '4-7 personel.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Pro — aylık ödeme',
    priceText: '₺2.580/ay + KDV · aylık',
    currency: 'TRY',
    period: 'monthly',
    vat: 'excluded',
    note: 'Personel sınırı yok ("Çok personel").',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Ek modül — QR Menü Entegrasyonu',
    priceText: '+₺546/ay',
    currency: 'TRY',
    period: 'monthly',
    vat: 'unstated',
    note: 'Paket ücretinin üstüne eklenir. QR menü hiçbir pakete dahil değil. Ek modül kartlarında KDV ifadesi yok.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Ek modül — Paket Sipariş Entegrasyonları',
    priceText: '+₺225/ay’dan',
    currency: 'TRY',
    period: 'monthly',
    vat: 'unstated',
    note: 'Yemek platformu entegrasyonları; paket ücretinin üstüne eklenir. Uber Eats (Trendyol Go + Getir) +₺325/ay, diğer platformlar +₺225/ay. KDV ifadesi yok.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Ek modül — Yazar Kasa Entegrasyonu',
    priceText: '+₺565/ay',
    currency: 'TRY',
    period: 'monthly',
    vat: 'unstated',
    note: 'KDV ifadesi yok.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Ek modül — Veri Aktarımı & API',
    priceText: '+₺565/ay',
    currency: 'TRY',
    period: 'monthly',
    vat: 'unstated',
    note: 'API erişimi ayrı ücretli. KDV ifadesi yok.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Adisyo',
    plan: 'Ek modül — Kiosk Yazılımı',
    priceText: '+₺2.500/ay',
    currency: 'TRY',
    period: 'monthly',
    vat: 'unstated',
    note: 'KDV ifadesi yok.',
    sourceUrl: 'https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari',
    capturedAt: '2026-12-17',
  },

  // ---------------------------------------------------------------- Simpra
  {
    vendor: 'Simpra',
    plan: 'Simpra POS — aylık (tek plan)',
    priceText: '1.550₺ +KDV',
    currency: 'TRY',
    period: 'monthly',
    vat: 'excluded',
    note: 'Kademe yok, tek plan. Aylık ve yıllık sekmelerin özellik listeleri birebir aynı.',
    sourceUrl: 'https://simprasuite.com.tr/restoran-otomasyonu/pos-sistemi/fiyatlar/',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'Simpra',
    plan: 'Simpra POS — yıllık (tek plan)',
    priceText: '15.500₺ +KDV',
    currency: 'TRY',
    period: 'yearly',
    vat: 'excluded',
    note: 'Sayfada yıllık ödemede "%16 indirim!" rozeti var.',
    sourceUrl: 'https://simprasuite.com.tr/restoran-otomasyonu/pos-sistemi/fiyatlar/',
    capturedAt: '2026-12-17',
  },

  // -------------------------------------------------------------- robotPOS
  {
    vendor: 'robotPOS',
    plan: 'air-POS — Ana Kullanıcı Lisansı',
    priceText: '$1,950',
    currency: 'USD',
    period: 'one-time',
    vat: 'excluded',
    note: 'Terminal başına, tek seferlik liste fiyatı. Aylık kullanım, kurulum ve destek için sayfa "Infinia ile aynı fiyat politikası"na yönlendiriyor; o bedeller bu sayfada yok. Fiyatlar dolar cinsinden; kur riski alıcıda.',
    sourceUrl: 'https://www.robotpos.com/fiyatlandirma',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'robotPOS',
    plan: 'air-POS — Ek Kullanıcı Terminal Lisansı',
    priceText: '$750',
    currency: 'USD',
    period: 'one-time',
    vat: 'excluded',
    note: 'Her ek terminal için ayrıca, tek seferlik ödenir.',
    sourceUrl: 'https://www.robotpos.com/fiyatlandirma',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'robotPOS',
    plan: 'air-POS — KDS Terminal Lisansı',
    priceText: '$450',
    currency: 'USD',
    period: 'one-time',
    vat: 'excluded',
    note: 'Mutfak ekranı lisansı, tek seferlik; donanım dahil değil.',
    sourceUrl: 'https://www.robotpos.com/fiyatlandirma',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'robotPOS',
    plan: 'air inventory — aylık kullanım',
    priceText: '$45 şube / ay',
    currency: 'USD',
    period: 'monthly',
    vat: 'excluded',
    note: 'Şube başına aylık. Ayrıca $250 tek seferlik kurulum ve devreye alma bedeli var.',
    sourceUrl: 'https://www.robotpos.com/fiyatlandirma',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'robotPOS',
    plan: 'QR Menü — aylık kullanım',
    priceText: '$25 şube / ay',
    currency: 'USD',
    period: 'monthly',
    vat: 'excluded',
    note: 'Şube başına aylık. Lisans ve kurulum ücretsiz.',
    sourceUrl: 'https://www.robotpos.com/fiyatlandirma',
    capturedAt: '2026-12-17',
  },
  {
    vendor: 'robotPOS',
    plan: 'Kiosk Menü — lisans',
    priceText: '$2,950',
    currency: 'USD',
    period: 'one-time',
    vat: 'excluded',
    note: 'Tek seferlik lisans. Ayrıca $15 şube/ay kullanım bedeli.',
    sourceUrl: 'https://www.robotpos.com/fiyatlandirma',
    capturedAt: '2026-12-17',
  },

  // -------------------------------------------------------- Karekod Garson
  {
    vendor: 'Karekod Garson',
    plan: 'Limitsiz Kullanım (tek paket)',
    priceText: '₺750/ay · KDV dahil',
    currency: 'TRY',
    period: 'monthly',
    vat: 'included',
    note: 'Tek paket, tüm modüller dahil. 1, 3, 6 veya 12 aylık dönem seçilebiliyor; yıllık pakette "12 ay öde, 14 ay kullan". Tablet, yazıcı, ÖKC ve e-Fatura entegratörü hizmeti ayrıca tedarik ediliyor.',
    sourceUrl: 'https://karekodgarson.com',
    capturedAt: '2026-12-17',
  },
];

/** Our own prices, read off hummytummy.com/fiyatlandirma and its catalog API. KDV dahildir. */
export const OURS: PriceRow[] = [
  {
    vendor: 'HummyTummy',
    plan: 'Başlangıç (POS/adisyon, mutfak ekranı, menü, masa planı, QR menü, kasa, temel raporlar, ekip)',
    priceText: '₺4.200/yıl ya da ₺420/ay',
    currency: 'TRY',
    period: 'yearly',
    vat: 'included',
    note: 'Yeni hesaplarda 14 gün ücretsiz deneme. Kullanıcı, masa, ürün ve sipariş sayısında sınır yok.',
    sourceUrl: 'https://hummytummy.com/fiyatlandirma',
    capturedAt: '2026-12-18',
  },
  {
    vendor: 'HummyTummy',
    plan: 'Standart (gelişmiş raporlar, rezervasyon, personel, e-Fatura bağlantısı, öncelikli destek)',
    priceText: '₺5.900/yıl ya da ₺590/ay',
    currency: 'TRY',
    period: 'yearly',
    vat: 'included',
    note: 'Başlangıç’taki her şey dahil.',
    sourceUrl: 'https://hummytummy.com/fiyatlandirma',
    capturedAt: '2026-12-18',
  },
  {
    vendor: 'HummyTummy',
    plan: 'Pro (Standart + stok ve maliyet, paket servis entegrasyonları, AI menü stüdyosu, müşteri ekranı, API)',
    priceText: '₺9.900/yıl ya da ₺990/ay',
    currency: 'TRY',
    period: 'yearly',
    vat: 'included',
    note: 'Yeni hesaplarda 14 gün ücretsiz deneme. Paket servis platformları her platformun onayıyla açılır.',
    sourceUrl: 'https://hummytummy.com/fiyatlandirma',
    capturedAt: '2026-12-18',
  },
  {
    vendor: 'HummyTummy',
    plan: 'Ek Şube',
    priceText: '₺3.990/yıl ya da ₺400/ay',
    currency: 'TRY',
    period: 'yearly',
    vat: 'included',
    note: 'İlk şube pakete dahildir; bu bedel ikinci ve sonraki her şube içindir.',
    sourceUrl: 'https://hummytummy.com/fiyatlandirma',
    capturedAt: '2026-12-17',
  },
];

export const FAQ: { q: string; a: string }[] = [
  {
    q: 'Restoran adisyon programı fiyatları ne kadar?',
    a: '17 Aralık 2026’da satıcıların kendi sayfalarından okunan yayınlanmış fiyatlar şöyle: Adisyo yıllık ₺12.500–₺25.800 + KDV (aylık ödemede ₺1.250–₺2.580/ay + KDV), Simpra yıllık 15.500₺ + KDV ya da aylık 1.550₺ + KDV, Karekod Garson ₺750/ay KDV dahil, robotPOS terminal başına tek seferlik $1,950 lisans artı modül başına aylık dolar bedeli (KDV hariç). Menulux fiyat sayfasında artık rakam yayınlamıyor, teklif istiyor; bu yüzden tabloda yer almıyor. HummyTummy’de üç paket vardır, fiyatlar KDV dahildir: Başlangıç ₺4.200/yıl (aylık ₺420), Standart ₺5.900/yıl (aylık ₺590) ve Pro ₺9.900/yıl (aylık ₺990). Aylık ödemede kayıtlı karttan her ay çekilir; yeni hesaplar Pro’yu 14 gün ücretsiz dener.',
  },
  {
    q: 'Bu fiyatlar KDV dahil mi?',
    a: 'Satıcıya göre değişiyor ve karşılaştırmayı en çok bozan nokta bu. Adisyo aylık ve yıllık paket kartlarında, Simpra da fiyatlarında açıkça "+ KDV" yazıyor; robotPOS fiyatlarının KDV hariç olduğunu belirtiyor. Adisyo’nun ek modül kartlarında ise KDV ifadesi yok. Karekod Garson fiyatını KDV dahil yayınlıyor. HummyTummy fiyatları KDV dahildir. Tabloda her satırın hangi esasa göre yayınlandığını ayrıca yazdık; belirtilmemişse "belirtilmemiş" diyoruz, tahmin etmiyoruz.',
  },
  {
    q: 'Neden bazı fiyatlar dolar?',
    a: 'robotPOS fiyatlarını dolar cinsinden yayınlıyor. Bu rakamları liraya çevirmedik: çevirmek, satıcının hiç yayınlamadığı bir rakamı bize ait hâle getirir ve kur birkaç gün içinde değişir. Dolar fiyatlarda kur riski alıcıdadır.',
  },
  {
    q: 'QR menü fiyata dahil mi?',
    a: 'Satıcıya göre değişir. Adisyo’da QR menü hiçbir pakete dahil değil, +₺546/ay ek modül olarak satılıyor (KDV belirtilmemiş). robotPOS’ta $25 şube/ay. Karekod Garson’da QR menü ₺750/ay’lık tek paketin içinde. HummyTummy’de QR menü her pakette vardır; en düşük paket Başlangıç aylık ₺420 (KDV dahil).',
  },
  {
    q: 'Bu liste ne sıklıkla güncelleniyor?',
    a: 'Her satırın yanında o fiyatın satıcının sayfasından okunduğu tarih yazıyor. Yayın sürecimiz, satırlar belirlenen tazelik penceresini aştığında derlemeyi durdurur; yani bu sayfa sessizce eskiyemez. Fiyatını artık yayınlamayan bir satıcıyı eski rakamıyla tutmuyoruz, listeden çıkarıyoruz. Yine de nihai fiyat için satıcının kendi sayfasına bakın — bağlantılar tabloda.',
  },
];
