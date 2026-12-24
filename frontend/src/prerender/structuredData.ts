import type { PricingProduct } from '../features/licensing/licensingApi';
import { LICENCE_CODE, PRO_CODE, STANDARD_CODE } from '../features/licensing/PackageCards';
import { FAQ } from '../marketing/data/faq';
import { publicPage } from '../marketing/publicPages';

const SITE = 'https://hummytummy.com';
const ORGANIZATION = { '@id': `${SITE}/#organization` };

/** Every name stands on something a new account can use today. */
const FEATURES = [
  'Adisyon ve kasa',
  'Mutfak ekranı (KDS)',
  'QR menü ve masadan sipariş',
  'Masa ve kat planı',
  'Kendi online sipariş siteniz',
  'İnternet kesintisinde çalışma',
  'Veresiye defteri',
  'Adisyon bölme',
  'Alerjen, içindekiler ve kalori bilgisi',
  'Stok ve reçete maliyeti',
  'Rezervasyon',
  'Personel ve vardiya',
  'Şube yönetimi',
  'Kendi entegratörünüzle e-Fatura ve e-Arşiv',
];

const PACKAGES: [name: string, codes: string[]][] = [
  ['Başlangıç', [LICENCE_CODE]],
  ['Standart', [LICENCE_CODE, STANDARD_CODE]],
  ['Pro', [LICENCE_CODE, STANDARD_CODE, PRO_CODE]],
];

/** Yearly package prices as offers; empty when the catalogue is not known. */
export function packageOffers(products: PricingProduct[]) {
  return PACKAGES.flatMap(([name, codes]) => {
    const rows = codes.map((code) => products.find((p) => p.code === code));
    if (rows.some((r) => !r)) return [];
    const total = rows.reduce((sum, r) => sum + r!.priceCents, 0) / 100;
    return [
      {
        '@type': 'Offer',
        name: `${name} paketi`,
        price: total.toFixed(2),
        priceCurrency: rows[0]!.currency,
        url: `${SITE}/fiyatlandirma`,
        priceSpecification: {
          '@type': 'UnitPriceSpecification',
          price: total.toFixed(2),
          priceCurrency: rows[0]!.currency,
          valueAddedTaxIncluded: true,
          referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'ANN' },
        },
      },
    ];
  });
}

const software = (products: PricingProduct[]) => {
  const offers = packageOffers(products);
  return {
    '@type': 'SoftwareApplication',
    '@id': `${SITE}/#software`,
    name: 'HummyTummy',
    url: `${SITE}/`,
    description: publicPage('/')!.description,
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Restoran adisyon ve yönetim programı',
    operatingSystem: 'Web',
    inLanguage: ['tr', 'en', 'ru', 'uz', 'ar'],
    featureList: FEATURES,
    publisher: ORGANIZATION,
    ...(offers.length ? { offers } : {}),
  };
};

const breadcrumb = (name: string, path: string) => ({
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'HummyTummy', item: `${SITE}/` },
    { '@type': 'ListItem', position: 2, name, item: `${SITE}${path}` },
  ],
});

/** What the page is about, for search and answer engines. No ratings: we have no reviews. */
export function structuredData(path: string, products: PricingProduct[]): object[] {
  switch (path) {
    case '/':
      return [
        {
          '@type': 'WebSite',
          '@id': `${SITE}/#website`,
          url: `${SITE}/`,
          name: 'HummyTummy',
          inLanguage: 'tr',
          publisher: ORGANIZATION,
        },
        software(products),
        {
          '@type': 'FAQPage',
          mainEntity: FAQ.map(({ q, a }) => ({
            '@type': 'Question',
            name: q,
            acceptedAnswer: { '@type': 'Answer', text: a },
          })),
        },
      ];
    case '/fiyatlandirma':
      return [software(products), breadcrumb('Fiyatlar', path)];
    case '/entegrasyonlar':
      return [breadcrumb('Entegrasyonlar', path)];
    case '/kurumsal':
      return [breadcrumb('Kurumsal', path)];
    default:
      return [];
  }
}
