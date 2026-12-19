/**
 * Pick a product's / category's name and description in the guest's menu
 * language. Translations come from the public menu as
 *   translations: { en: { name, description }, ru: {...} }
 * and fall back to the original text when a language has none.
 */
export type MenuTextTranslations = Record<
  string,
  { name?: string; description?: string } | undefined
> | null;

interface Translatable {
  name: string;
  description?: string | null;
  translations?: MenuTextTranslations;
}

export function baseLang(lang: string | undefined | null): string {
  return (lang || '').toLowerCase().split(/[-_]/)[0];
}

export function localizeItem<T extends Translatable>(item: T, lang: string): T {
  const tr = item.translations?.[baseLang(lang)];
  if (!tr || (!tr.name && !tr.description)) return item;
  return {
    ...item,
    name: tr.name || item.name,
    description: tr.description || item.description,
  };
}

interface MenuLike {
  categories?: Array<
    Translatable & { products?: Array<Translatable & Record<string, unknown>> }
  >;
}

/** Localised copy of the whole public menu (categories and their products). */
export function localizeMenu<T extends MenuLike>(menu: T, lang: string): T {
  if (!menu?.categories) return menu;
  return {
    ...menu,
    categories: menu.categories.map((c) => ({
      ...localizeItem(c, lang),
      products: (c.products ?? []).map((p) => localizeItem(p, lang)),
    })),
  };
}
