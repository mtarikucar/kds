/**
 * The public pages of the SPA that people find through a search engine or an
 * AI answer, with the title and description each one is listed under.
 *
 * One list for three readers: the page itself (`usePageTitle`), the build step
 * that writes each page out as finished HTML (`scripts/prerender.mjs`) and the
 * tests that keep nginx.conf in step. The content pages under /tr belong to
 * the `landing` app and carry their own metadata.
 */
export interface PublicPage {
  path: string;
  /** File under dist/prerender that nginx serves for `path`. */
  file: string;
  title: string;
  description: string;
}

export const PUBLIC_PAGES: PublicPage[] = [
  {
    path: '/',
    file: 'home.html',
    title: 'Restoran ve Kafe Adisyon Programı, QR Menü | HummyTummy',
    description:
      'HummyTummy, restoran ve kafeler için bulut tabanlı adisyon programı: kasa, mutfak ekranı, QR menü, masa planı ve raporlar tek sistemde. 14 gün ücretsiz, kredi kartı istenmez.',
  },
  {
    path: '/fiyatlandirma',
    file: 'fiyatlandirma.html',
    title: 'Adisyon Programı Fiyatları ve Paketler | HummyTummy',
    description:
      'HummyTummy Başlangıç, Standart ve Pro paketlerinin yıllık ve aylık fiyatları, içindekiler ve ek modüller. Fiyatlara KDV dahildir, 14 gün ücretsiz deneme vardır.',
  },
  {
    path: '/entegrasyonlar',
    file: 'entegrasyonlar.html',
    title: 'Restoran Programı Entegrasyonları: e-Fatura, Ödeme, Teslimat | HummyTummy',
    description:
      'HummyTummy’nin çalışan entegrasyonları ve ön kayda açık olanlar: e-Fatura ve e-Arşiv sağlayıcıları, ödeme, yazarkasa, kurye ve yemek platformları, her birinin güncel durumuyla.',
  },
  {
    path: '/kurumsal',
    file: 'kurumsal.html',
    title: 'Hakkımızda | HummyTummy Restoran Yönetim Sistemi',
    description:
      'HummyTummy’yi kim yapıyor, nasıl çalışıyor: Türkiye’de geliştirilen bulut tabanlı restoran yönetim sistemi ve arkasındaki ilkeler.',
  },
  {
    path: '/privacy',
    file: 'privacy.html',
    title: 'Gizlilik Politikası | HummyTummy',
    description: 'HummyTummy hangi kişisel verileri topluyor, nasıl kullanıyor ve nasıl koruyor.',
  },
  {
    path: '/terms',
    file: 'terms.html',
    title: 'Kullanım Şartları | HummyTummy',
    description: 'HummyTummy restoran yönetim sisteminin kullanım şartları.',
  },
  {
    path: '/legal/kvkk',
    file: 'legal-kvkk.html',
    title: 'KVKK Aydınlatma Metni | HummyTummy',
    description: 'HummyTummy’nin 6698 sayılı Kanun kapsamındaki kişisel verilerin korunması aydınlatma metni.',
  },
  {
    path: '/legal/distance-sales',
    file: 'legal-distance-sales.html',
    title: 'Mesafeli Satış Sözleşmesi | HummyTummy',
    description: 'HummyTummy paket ve modül satın alımlarında geçerli mesafeli satış sözleşmesi.',
  },
  {
    path: '/legal/refund-policy',
    file: 'legal-refund-policy.html',
    title: 'İade Politikası | HummyTummy',
    description: 'HummyTummy paket ve modül satın alımlarında iptal ve iade koşulları.',
  },
];

export const publicPage = (path: string): PublicPage | undefined =>
  PUBLIC_PAGES.find((p) => p.path === path);
