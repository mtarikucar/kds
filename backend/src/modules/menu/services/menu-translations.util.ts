/**
 * Menu translations: product/category name + description in the other QR
 * menu languages. Stored as JSON on the row:
 *   { "en": { "name": "Lentil soup", "description": "..." }, "ru": {...} }
 * The original (typed) name stays in `name`; a guest whose menu language has
 * no translation simply sees the original.
 */
export const MENU_TRANSLATION_LANGS = ["tr", "en", "ru", "uz", "ar"] as const;
export type MenuTranslationLang = (typeof MENU_TRANSLATION_LANGS)[number];

export interface MenuTextTranslation {
  name?: string;
  description?: string;
}
export type MenuTranslations = Partial<
  Record<MenuTranslationLang, MenuTextTranslation>
>;

const NAME_MAX = 120;
const DESC_MAX = 600;

const clean = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.replace(/\s+/g, " ").trim();
  if (!t) return undefined;
  return t.slice(0, max);
};

/**
 * Keep only known languages and the two text fields, trimmed and capped.
 * Returns null when nothing usable is left (so the column can be cleared).
 */
export function sanitizeMenuTranslations(
  input: unknown,
): MenuTranslations | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out: MenuTranslations = {};
  for (const lang of MENU_TRANSLATION_LANGS) {
    const entry = (input as Record<string, unknown>)[lang];
    if (!entry || typeof entry !== "object") continue;
    const name = clean((entry as any).name, NAME_MAX);
    const description = clean((entry as any).description, DESC_MAX);
    if (!name && !description) continue;
    out[lang] = {
      ...(name ? { name } : {}),
      ...(description ? { description } : {}),
    };
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Merge machine translations into what is stored. Existing (possibly hand
 * edited) entries win unless `overwrite` is set.
 */
export function mergeMenuTranslations(
  existing: unknown,
  incoming: MenuTranslations | null,
  overwrite: boolean,
): MenuTranslations | null {
  const base = sanitizeMenuTranslations(existing) ?? {};
  if (!incoming) return Object.keys(base).length ? base : null;
  const out: MenuTranslations = { ...base };
  for (const [lang, entry] of Object.entries(incoming) as [
    MenuTranslationLang,
    MenuTextTranslation,
  ][]) {
    const prev = base[lang] ?? {};
    out[lang] = overwrite
      ? { ...prev, ...entry }
      : {
          ...entry,
          ...(prev.name ? { name: prev.name } : {}),
          ...(prev.description ? { description: prev.description } : {}),
        };
  }
  return sanitizeMenuTranslations(out);
}
