import type { CartItem, Product } from '../../types';

/** The 14 allergens food law lists; same codes as the backend's menu-info.const. */
export const ALLERGEN_CODES = [
  'GLUTEN',
  'MILK',
  'EGGS',
  'NUTS',
  'PEANUTS',
  'SESAME',
  'SOY',
  'FISH',
  'CRUSTACEANS',
  'MOLLUSCS',
  'CELERY',
  'MUSTARD',
  'SULPHITES',
  'LUPIN',
] as const;
export type AllergenCode = (typeof ALLERGEN_CODES)[number];

export const DIETARY_TAGS = ['VEGETARIAN', 'VEGAN', 'SPICY'] as const;
export type DietaryTag = (typeof DIETARY_TAGS)[number];

/** What a guest can ask the menu to leave out. */
export type AvoidCode = AllergenCode | 'ALCOHOL' | 'PORK';

export const productImage = (p: Product): string | null => p.images?.[0]?.url || p.image || null;

/** The guest has to choose something before this can go in the cart. */
export const needsChoices = (p: Product): boolean =>
  p.productType === 'COMBO' ||
  !!p.modifierGroups?.some((g) => g.isRequired || (g.minSelections ?? 0) > 0);

/** Any options at all: a tap on + still adds it plain, but the sheet matters. */
export const hasOptions = (p: Product): boolean =>
  p.productType === 'COMBO' || !!p.modifierGroups?.length;

/** Cart line that the +/- on a menu row controls: the dish exactly as listed. */
export const plainCartLine = (items: CartItem[], productId: string): CartItem | undefined =>
  items.find(
    (i) =>
      i.product.id === productId && !i.modifiers?.length && !i.notes && !i.comboSelections?.length,
  );

export type AvoidVerdict = 'safe' | 'contains' | 'unknown';

/** Unknown is never folded into safe: silence about allergens is not a "no". */
export function checkAvoid(p: Product, avoid: AvoidCode[]): AvoidVerdict {
  if (!avoid.length) return 'safe';
  if (avoid.includes('ALCOHOL') && p.containsAlcohol) return 'contains';
  if (avoid.includes('PORK') && p.containsPork) return 'contains';
  if (avoid.some((code) => p.allergens?.includes(code))) return 'contains';
  const asksAllergen = avoid.some((c) => c !== 'ALCOHOL' && c !== 'PORK');
  if ((asksAllergen && !p.allergensReviewed) || (!asksAllergen && !hasGuestInfo(p))) {
    return 'unknown';
  }
  return 'safe';
}

/** The restaurant has filled in at least something about this dish. */
export const hasGuestInfo = (p: Product): boolean =>
  !!(p.allergensReviewed || p.allergens?.length || p.containsAlcohol || p.containsPork);

/**
 * Search key: case and accents out of the way, Turkish letters included, so
 * "sis kofte" finds "Şiş Köfte" and "IZGARA" finds "ızgara".
 */
export function foldText(text: string | null | undefined): string {
  return (text ?? '')
    .replace(/[İIı]/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function matchesSearch(p: Product, query: string): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = foldText([p.name, p.description, p.ingredients].filter(Boolean).join(' '));
  return words.every((w) => hay.includes(w));
}

/**
 * "Anything missing?" in the cart: up to six one-tap dishes from the
 * restaurant's own collections that are not in the cart yet. Without a
 * collection there is no honest basis for a suggestion, so none is made.
 */
export function cartSuggestions(
  products: Product[],
  collections: { productIds: string[] }[] | undefined,
  items: CartItem[],
): Product[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const taken = new Set(items.map((i) => i.product.id));
  const ids = new Set((collections ?? []).flatMap((c) => c.productIds));
  return [...ids]
    .flatMap((id) => byId.get(id) ?? [])
    .filter((p) => !taken.has(p.id) && !needsChoices(p) && !p.soldByWeight)
    .slice(0, 6);
}
