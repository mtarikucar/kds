/**
 * Index metadata for the ported /tr/ozellikler and /tr/cozumler pages.
 *
 * `hasDeepDive` marks the slugs with real long-form copy in ./modules.ts. The
 * other eight modules only ever rendered a thin page derived from their own
 * tagline in the SPA, and a thin page is worse than no page: it competes with
 * the real ones for the same queries and gives a crawler nothing to rank. They
 * are listed on the index and link to the homepage section instead.
 */

/**
 * Whether a module comes with every package (Başlangıç and up, ₺420/ay) or
 * only with a higher package / a paid add-on. There is no free package since
 * 18 Dec 2026: new accounts get a 14-day Pro trial, then buy a package.
 *
 * Derived from backend/src/modules/entitlements/free-baseline.const.ts (the
 * Başlangıç scope: posAccess, kdsIntegration, customBranding, multiLocation)
 * and backend/src/modules/marketplace/alacarte-catalog.const.ts. Deep-dive
 * pages sold several paid modules without saying so — the reports page is the
 * clearest case: every /reports/* route carries
 * `@RequiresFeature(ADVANCED_REPORTS)`, which since 18 Dec 2026 comes with the
 * Standart package (₺5.900/yr); stock, delivery and AI come with Pro (₺9.900/yr).
 *
 * Keep this in step with the catalogue. A module that moves into Başlangıç
 * should be changed here in the same commit.
 */
export type Pricing =
  | { kind: 'included' }
  | { kind: 'paid'; priceLabel: string };

export interface ModuleMeta {
  slug: string;
  /** The page's title in search results: what people type, not our module name. */
  searchTitle: string;
  pricing: Pricing;
  /** Excluded from the index and from the sitemap; see the entry's comment. */
  hidden?: boolean;
  title: string;
  tagline: string;
  hasDeepDive: boolean;
  /** Where a module already has a better dedicated page, point at it. */
  redirectTo?: string;
}

export const MODULES: ModuleMeta[] = [
  {
    slug: 'qr-menu',
    searchTitle: 'QR Menü ve Karekod Menü',
    pricing: { kind: 'included' },
    title: 'QR Menü',
    tagline: 'Kağıt menü masrafına elveda.',
    hasDeepDive: true,
    redirectTo: '/qr-menu',
  },
  {
    slug: 'pos-odeme',
    searchTitle: 'Restoran POS ve Adisyon Programı',
    pricing: { kind: 'included' },
    title: 'POS & Ödeme',
    tagline: 'Saniyeler içinde satış, hesap ve ödeme.',
    hasDeepDive: true,
  },
  {
    slug: 'masa-siparis',
    searchTitle: 'Masa Takip ve Sipariş Programı',
    pricing: { kind: 'included' },
    title: 'Masa & Sipariş',
    tagline: 'Kat planında canlı masa yönetimi.',
    hasDeepDive: true,
  },
  {
    slug: 'rezervasyon',
    searchTitle: 'Restoran Rezervasyon Programı',
    pricing: { kind: 'paid', priceLabel: 'Standart pakette · ₺5.900/yıl (aylık ₺590)' },
    title: 'Rezervasyon',
    tagline: 'Boş masa kalmasın, çifte rezervasyon olmasın.',
    hasDeepDive: true,
  },
  {
    slug: 'garson-cagri',
    searchTitle: 'Garson Çağırma ve Masadan Ödeme',
    pricing: { kind: 'included' },
    title: 'Garson Çağrı & Self-Pay',
    tagline: 'Masadan çağır, masadan öde.',
    hasDeepDive: true,
  },
  {
    slug: 'mutfak-ekrani-kds',
    searchTitle: 'Mutfak Ekranı (KDS) Programı',
    pricing: { kind: 'included' },
    title: 'Mutfak Ekranı (KDS)',
    tagline: 'Mutfakta sipariş kaosuna son.',
    hasDeepDive: true,
  },
  {
    slug: 'stok-envanter',
    searchTitle: 'Restoran Stok ve Reçete Programı',
    pricing: { kind: 'paid', priceLabel: 'Pro pakette · ₺9.900/yıl (aylık ₺990)' },
    title: 'Stok & Envanter',
    tagline: 'Reçeteyle otomatik stok düşümü.',
    hasDeepDive: true,
  },
  {
    slug: 'raporlar',
    searchTitle: 'Restoran Satış ve Gün Sonu Raporları',
    pricing: { kind: 'paid', priceLabel: 'Standart pakette · ₺5.900/yıl (aylık ₺590)' },
    title: 'Raporlar & Analiz',
    tagline: 'Rakamları gör, kararı hızlı ver.',
    hasDeepDive: true,
  },
  // `analitik` ("Analitik & Isı Haritası") is deliberately absent.
  //
  // The 985 words written for it are entirely about a table-occupancy heat map
  // fed by edge camera devices. That whole suite ships inert behind
  // CAMERA_ANALYTICS_ENABLED, which is set in no environment file, and
  // camera-analytics.gate.ts makes its endpoints answer 404 in production.
  //
  // The copy still exists at frontend/src/marketing/data/moduleContent.generated.ts.
  // Port it back and re-add the entry here in the same change that enables the
  // flag — never earlier to fill a gap on the index page.
  {
    slug: 'personel',
    searchTitle: 'Restoran Personel ve Vardiya Programı',
    pricing: { kind: 'paid', priceLabel: 'Standart pakette · ₺5.900/yıl (aylık ₺590)' },
    title: 'Personel Yönetimi',
    tagline: 'Vardiya, mesai ve performans tek yerde.',
    hasDeepDive: true,
  },
  {
    slug: 'musteri-sadakat',
    searchTitle: 'Restoran Sadakat Programı',
    pricing: { kind: 'included' },
    title: 'Müşteri & Sadakat',
    tagline: 'Gelen müşteri geri gelsin.',
    hasDeepDive: true,
  },
  {
    slug: 'coklu-sube',
    searchTitle: 'Çok Şubeli Restoran Programı',
    pricing: { kind: 'included' },
    title: 'Çoklu Şube',
    tagline: 'Tüm şubeler, tek hesap.',
    hasDeepDive: true,
  },
  {
    slug: 'entegrasyonlar',
    searchTitle: 'Yemek Platformu ve e-Fatura Entegrasyonları',
    pricing: { kind: 'paid', priceLabel: 'Pro pakette · ₺9.900/yıl (aylık ₺990)' },
    title: 'Entegrasyonlar',
    tagline: 'Tüm sipariş kanalları tek panelde.',
    hasDeepDive: true,
  },
  {
    slug: 'e-fatura',
    searchTitle: 'Restoran e-Fatura ve e-Arşiv',
    pricing: { kind: 'paid', priceLabel: 'sağlayıcı hesabınıza bağlıdır' },
    title: 'e-Fatura & e-Dönüşüm',
    tagline: 'Ödemeden faturaya kesintisiz.',
    hasDeepDive: true,
  },
  {
    slug: 'donanim',
    searchTitle: 'Restoran Yazıcı, Tablet ve Donanım',
    pricing: { kind: 'paid', priceLabel: 'donanıma göre' },
    title: 'Donanım & Cihaz Ağı',
    tagline: 'Yazıcı, tablet ve cihazlar tek ağda.',
    hasDeepDive: true,
  },
  {
    slug: 'marketplace',
    searchTitle: 'Restoran Programı Eklentileri',
    pricing: { kind: 'paid', priceLabel: 'kaleme göre' },
    title: 'Marketplace & Eklentiler',
    tagline: 'İhtiyacın kadar özellik, tek tıkla.',
    hasDeepDive: true,
  },
  {
    slug: 'guvenlik',
    searchTitle: 'Veri Güvenliği ve KVKK',
    pricing: { kind: 'included' },
    title: 'Güvenlik & Uyum',
    tagline: 'Verileriniz şifreli, süreçleriniz KVKK uyumlu.',
    hasDeepDive: true,
  },
];

export interface SectorMeta {
  slug: string;
  /** The page's title in search results. */
  searchTitle: string;
  title: string;
  emoji: string;
  moduleSlugs: string[];
}

export const SECTORS: SectorMeta[] = [
  {
    slug: 'restoran',
    searchTitle: 'Restoran Adisyon Programı',
    title: 'Restoran',
    emoji: '🍽️',
    moduleSlugs: ['masa-siparis', 'pos-odeme', 'mutfak-ekrani-kds', 'qr-menu', 'stok-envanter', 'rezervasyon'],
  },
  {
    slug: 'kafe',
    searchTitle: 'Kafe Adisyon Programı',
    title: 'Kafe',
    emoji: '☕',
    moduleSlugs: ['qr-menu', 'pos-odeme', 'musteri-sadakat', 'stok-envanter', 'mutfak-ekrani-kds', 'entegrasyonlar'],
  },
  {
    slug: 'bar',
    searchTitle: 'Bar Adisyon Programı',
    title: 'Bar',
    emoji: '🍸',
    moduleSlugs: ['pos-odeme', 'masa-siparis', 'stok-envanter', 'personel', 'garson-cagri'],
  },
  {
    slug: 'pastane',
    searchTitle: 'Pastane ve Fırın Programı',
    title: 'Pastane & Fırın',
    emoji: '🥐',
    moduleSlugs: ['stok-envanter', 'qr-menu', 'pos-odeme', 'e-fatura', 'raporlar'],
  },
  {
    slug: 'fast-food',
    searchTitle: 'Fast Food Kasa ve Sipariş Programı',
    title: 'Fast Food',
    emoji: '🍟',
    moduleSlugs: ['qr-menu', 'mutfak-ekrani-kds', 'pos-odeme', 'garson-cagri', 'entegrasyonlar'],
  },
  {
    slug: 'pizza',
    searchTitle: 'Pizzacı Programı',
    title: 'Pizza',
    emoji: '🍕',
    moduleSlugs: ['entegrasyonlar', 'mutfak-ekrani-kds', 'qr-menu', 'stok-envanter', 'pos-odeme'],
  },
  {
    slug: 'burger',
    searchTitle: 'Burgerci Programı',
    title: 'Burger',
    emoji: '🍔',
    moduleSlugs: ['pos-odeme', 'mutfak-ekrani-kds', 'qr-menu', 'entegrasyonlar', 'coklu-sube'],
  },
  {
    slug: 'subeli',
    searchTitle: 'Zincir Restoran Programı',
    title: 'Şubeli & Zincir',
    emoji: '🏙️',
    moduleSlugs: ['coklu-sube', 'raporlar', 'donanim', 'entegrasyonlar', 'personel'],
  },
  {
    slug: 'bulut-mutfak',
    searchTitle: 'Bulut Mutfak Programı',
    title: 'Bulut Mutfak',
    emoji: '🛵',
    moduleSlugs: ['entegrasyonlar', 'mutfak-ekrani-kds', 'stok-envanter', 'raporlar'],
  },
];
