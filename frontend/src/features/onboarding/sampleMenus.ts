import type { MenuImportDraft } from '../menu/menuApi';

/**
 * Starter menus for quick setup (offered only while the menu is still empty,
 * so a second run can never duplicate items). They exist so a brand-new owner can place a
 * test order in the first minutes, before typing in their real menu; every
 * name and price is meant to be edited (or deleted) afterwards.
 *
 * Prices are rough Turkish lira figures for late 2026. Names come in
 * Turkish and English; other UI languages get the English names.
 */
export type BusinessType = 'cafe' | 'restaurant' | 'fastfood' | 'kebab' | 'bakery' | 'bar';

export const BUSINESS_TYPES: BusinessType[] = [
  'cafe',
  'restaurant',
  'fastfood',
  'kebab',
  'bakery',
  'bar',
];

/** Sensible default table count per type (0 = takeaway only). */
export const DEFAULT_TABLES: Record<BusinessType, number> = {
  cafe: 8,
  restaurant: 12,
  fastfood: 6,
  kebab: 10,
  bakery: 4,
  bar: 10,
};

type Item = [tr: string, en: string, price: number];
type Cat = { tr: string; en: string; items: Item[] };

const MENUS: Record<BusinessType, Cat[]> = {
  cafe: [
    {
      tr: 'Sıcak İçecekler',
      en: 'Hot Drinks',
      items: [
        ['Çay', 'Tea', 25],
        ['Türk Kahvesi', 'Turkish Coffee', 90],
        ['Americano', 'Americano', 120],
        ['Latte', 'Latte', 140],
      ],
    },
    {
      tr: 'Soğuk İçecekler',
      en: 'Cold Drinks',
      items: [
        ['Ice Latte', 'Iced Latte', 150],
        ['Limonata', 'Lemonade', 110],
        ['Su', 'Water', 20],
      ],
    },
    {
      tr: 'Tatlılar',
      en: 'Desserts',
      items: [
        ['Cheesecake', 'Cheesecake', 180],
        ['Brownie', 'Brownie', 150],
      ],
    },
  ],
  restaurant: [
    {
      tr: 'Başlangıçlar',
      en: 'Starters',
      items: [
        ['Mercimek Çorbası', 'Lentil Soup', 120],
        ['Humus', 'Hummus', 140],
      ],
    },
    {
      tr: 'Ana Yemekler',
      en: 'Mains',
      items: [
        ['Izgara Köfte', 'Grilled Meatballs', 380],
        ['Tavuk Şiş', 'Chicken Skewer', 340],
        ['Mantı', 'Turkish Dumplings', 300],
      ],
    },
    {
      tr: 'İçecekler',
      en: 'Drinks',
      items: [
        ['Ayran', 'Ayran', 50],
        ['Kola', 'Cola', 70],
        ['Su', 'Water', 20],
      ],
    },
  ],
  fastfood: [
    {
      tr: 'Burgerler',
      en: 'Burgers',
      items: [
        ['Klasik Burger', 'Classic Burger', 320],
        ['Cheeseburger', 'Cheeseburger', 350],
        ['Tavuk Burger', 'Chicken Burger', 290],
      ],
    },
    {
      tr: 'Yan Ürünler',
      en: 'Sides',
      items: [
        ['Patates Kızartması', 'French Fries', 110],
        ['Soğan Halkası', 'Onion Rings', 120],
      ],
    },
    {
      tr: 'İçecekler',
      en: 'Drinks',
      items: [
        ['Kola', 'Cola', 70],
        ['Ayran', 'Ayran', 50],
      ],
    },
  ],
  kebab: [
    {
      tr: 'Kebaplar',
      en: 'Kebabs',
      items: [
        ['Adana Kebap', 'Adana Kebab', 420],
        ['Urfa Kebap', 'Urfa Kebab', 420],
        ['Tavuk Şiş', 'Chicken Skewer', 340],
      ],
    },
    {
      tr: 'Pide & Lahmacun',
      en: 'Pide & Lahmacun',
      items: [
        ['Lahmacun', 'Lahmacun', 110],
        ['Kıymalı Pide', 'Minced Meat Pide', 260],
      ],
    },
    {
      tr: 'İçecekler',
      en: 'Drinks',
      items: [
        ['Ayran', 'Ayran', 50],
        ['Şalgam', 'Turnip Juice', 50],
        ['Kola', 'Cola', 70],
      ],
    },
  ],
  bakery: [
    {
      tr: 'Pastalar',
      en: 'Cakes',
      items: [
        ['Dilim Pasta', 'Slice of Cake', 160],
        ['Profiterol', 'Profiteroles', 170],
      ],
    },
    {
      tr: 'Unlu Mamuller',
      en: 'Pastries',
      items: [
        ['Simit', 'Simit', 25],
        ['Poğaça', 'Pogaca', 35],
        ['Kruvasan', 'Croissant', 80],
      ],
    },
    {
      tr: 'İçecekler',
      en: 'Drinks',
      items: [
        ['Çay', 'Tea', 25],
        ['Türk Kahvesi', 'Turkish Coffee', 90],
      ],
    },
  ],
  bar: [
    {
      tr: 'Biralar',
      en: 'Beers',
      items: [
        ['Fıçı Bira 50 cl', 'Draught Beer 50 cl', 220],
        ['Şişe Bira', 'Bottled Beer', 200],
      ],
    },
    {
      tr: 'Kokteyller',
      en: 'Cocktails',
      items: [
        ['Mojito', 'Mojito', 420],
        ['Aperol Spritz', 'Aperol Spritz', 450],
      ],
    },
    {
      tr: 'Atıştırmalıklar',
      en: 'Snacks',
      items: [
        ['Patates Kızartması', 'French Fries', 140],
        ['Çerez Tabağı', 'Nut Platter', 180],
      ],
    },
  ],
};

export function sampleMenuFor(type: BusinessType, language: string): MenuImportDraft {
  const tr = language.startsWith('tr');
  return {
    categories: MENUS[type].map((c) => ({
      name: tr ? c.tr : c.en,
      products: c.items.map(([nameTr, nameEn, price]) => ({
        name: tr ? nameTr : nameEn,
        price,
      })),
    })),
  };
}

export function sampleProductCount(type: BusinessType): number {
  return MENUS[type].reduce((n, c) => n + c.items.length, 0);
}
