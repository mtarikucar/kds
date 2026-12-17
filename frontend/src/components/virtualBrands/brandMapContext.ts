import { createContext, useContext } from 'react';

type BrandRef = { id: string; name: string; color: string | null };

/**
 * categoryId -> virtual brand, provided by pages that know the menu (the
 * kitchen display). Empty by default, so cards render no brand tag.
 */
export const BrandMapContext = createContext<Map<string, BrandRef>>(new Map());

export const useBrandMap = () => useContext(BrandMapContext);

type ItemLike = { product?: { categoryId?: string | null } | null };

/**
 * Brands of an order, from the categories of its items. Empty when the
 * business runs no virtual brands.
 */
export function brandsOfItems(
  items: ItemLike[] | undefined,
  categoryBrand: Map<string, BrandRef>,
): BrandRef[] {
  const out = new Map<string, BrandRef>();
  for (const it of items ?? []) {
    const cid = it.product?.categoryId;
    const b = cid ? categoryBrand.get(cid) : undefined;
    if (b) out.set(b.id, b);
  }
  return [...out.values()];
}
