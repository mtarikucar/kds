import { productImage } from '../../features/qr-menu/dishInfo';
import type { Category, Product } from '../../types';

export type BoardCategory = Category & { products?: Product[] };

export interface BoardPage {
  category: BoardCategory;
  products: Product[];
  part: number;
  parts: number;
  /** Photo cards, or a plain price list when the dishes have no photos. */
  photos: boolean;
}

export interface BoardOptions {
  portrait: boolean;
  showImages: boolean;
  /** Photo addresses that failed to load: treated as "no photo". */
  broken?: ReadonlySet<string>;
}

const MAX_CARDS = 8;
const MAX_ROWS = { landscape: 14, portrait: 12 };

export const boardPhoto = (p: Product, broken?: ReadonlySet<string>): string | null => {
  const url = productImage(p);
  return url && !broken?.has(url) ? url : null;
};

/**
 * Split the visible categories into screens: a long category is cut into
 * several, so every line is readable from across the room.
 */
export function paginate(
  categories: BoardCategory[],
  { portrait, showImages, broken }: BoardOptions,
): BoardPage[] {
  return categories.flatMap((category) => {
    const products = (category.products ?? []).filter((p) => p.isAvailable !== false);
    const withPhoto = products.filter((p) => boardPhoto(p, broken)).length;
    const photos = showImages && withPhoto > 0 && withPhoto * 2 >= products.length;
    const perPage = photos ? MAX_CARDS : MAX_ROWS[portrait ? 'portrait' : 'landscape'];
    const parts = Math.ceil(products.length / perPage);
    return Array.from({ length: parts }, (_, i) => ({
      category,
      products: products.slice(i * perPage, (i + 1) * perPage),
      part: i + 1,
      parts,
      photos,
    }));
  });
}

/** Columns and rows that fill the screen for this many photo cards. */
export function cardGrid(count: number, portrait: boolean): { cols: number; rows: number } {
  const long = count <= 1 ? 1 : count <= 4 ? 2 : count <= 6 ? 3 : 4;
  if (portrait) return { cols: count <= 2 ? 1 : 2, rows: long };
  return { cols: count === 3 ? 3 : long, rows: count <= 3 ? 1 : 2 };
}

/** A price list goes to two columns only when one no longer fits a TV. */
export function listGrid(count: number, portrait: boolean): { cols: number; rows: number } {
  const cols = portrait || count <= 7 ? 1 : 2;
  return { cols, rows: Math.ceil(count / cols) };
}

/**
 * One size unit in px: a 16:9 TV is 100 x 56.25 of them, an upright screen
 * 56.25 x 100. Computed here because older TV browsers lack CSS min().
 */
export const boardUnit = (width: number, height: number): number =>
  width >= height
    ? Math.min(width / 100, height / 56.25)
    : Math.min(width / 56.25, height / 100);

export interface BoardLinkOptions {
  light: boolean;
  images: boolean;
  seconds: number;
  categories: string[];
}

export const DEFAULT_SECONDS = 12;

export function boardUrl(origin: string, tenantId: string, o: BoardLinkOptions): string {
  const q: string[] = [];
  if (o.light) q.push('theme=light');
  if (!o.images) q.push('images=0');
  if (o.seconds !== DEFAULT_SECONDS) q.push(`seconds=${o.seconds}`);
  if (o.categories.length) q.push(`categories=${o.categories.join(',')}`);
  return `${origin}/menu-board/${tenantId}${q.length ? `?${q.join('&')}` : ''}`;
}
