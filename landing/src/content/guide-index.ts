/**
 * The Turkish guides, as listed on /tr/rehber, in the footer and in the
 * sitemap. The text of the first five is in ./guides.ts and drawn by
 * app/[locale]/[guide]; the rest have pages of their own.
 *
 * `updated` is the day the text was last checked against its sources. It is
 * shown on the page and sent to search engines, so it moves only when someone
 * has really read the page again.
 */
export interface GuideMeta {
  slug: string;
  title: string;
  summary: string;
  updated: string;
}

export const GUIDES: GuideMeta[] = [
  {
    slug: 'adisyon-programi',
    title: 'Adisyon programı nedir, nasıl seçilir?',
    summary: 'Ne işe yarar, yazarkasadan farkı nedir, kaça mal olur ve denerken neye bakılır.',
    updated: '2026-12-24',
  },
  {
    slug: 'menude-alerjen-icindekiler-zorunlu-mu',
    title: 'Menüde alerjen, içindekiler ve kalori yazmak zorunlu mu?',
    summary: 'Hangi bilgi, hangi işletme için, hangi tarihte zorunlu. İçindekiler için son gün 31 Aralık 2026.',
    updated: '2026-12-24',
  },
  {
    slug: 'kuver-servis-ucreti-yasak-mi',
    title: 'Kuver ve servis ücreti yasak mı?',
    summary: '30 Ocak 2026’da değişen Fiyat Etiketi Yönetmeliği ne diyor, bahşiş ve menü için ne değişti.',
    updated: '2026-12-24',
  },
  {
    slug: 'paket-servis-programi',
    title: 'Paket servis programı ne yapmalı?',
    summary: 'Telefon, kendi siteniz ve yemek platformlarından gelen siparişi tek yerde toplamanın yolları.',
    updated: '2026-12-24',
  },
  {
    slug: 'restoran-maliyet-hesaplama',
    title: 'Yemek maliyeti nasıl hesaplanır?',
    summary: 'Porsiyon maliyeti, maliyet oranı ve satış fiyatı formülleri, sayfada çalışan hesaplayıcıyla.',
    updated: '2026-12-24',
  },
];

export const OTHER_GUIDES: GuideMeta[] = [
  {
    slug: 'e-adisyon-zorunlu-mu',
    title: 'e-Adisyon zorunlu mu?',
    summary: 'Tebliğ ve GİB duyurularına dayanan, tarihli cevap.',
    updated: '2026-08-25',
  },
  {
    slug: 'restoran-yazilimi-fiyatlari',
    title: 'Restoran yazılımı fiyatları',
    summary: 'Üreticilerin kendi sayfalarından okunmuş fiyatlar, KDV esası ve okunma tarihiyle.',
    updated: '2026-12-18',
  },
  {
    slug: 'karekod-rehberi',
    title: 'Karekod rehberi',
    summary: 'Karekod menü, e-Belge karekodu ve TR Karekod arasındaki farklar.',
    updated: '2026-12-24',
  },
];

