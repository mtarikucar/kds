/**
 * The 14 allergen groups Turkish food law (Türk Gıda Kodeksi, Gıda Etiketleme
 * ve Tüketicileri Bilgilendirme Yönetmeliği, Ek-1) makes restaurants declare
 * next to the food name. Codes are stored on Product.allergens; the wording
 * lives in the SPA locale files.
 */
export const ALLERGEN_CODES = [
  "GLUTEN",
  "CRUSTACEANS",
  "EGGS",
  "FISH",
  "PEANUTS",
  "SOY",
  "MILK",
  "NUTS",
  "CELERY",
  "MUSTARD",
  "SESAME",
  "SULPHITES",
  "LUPIN",
  "MOLLUSCS",
] as const;

/** Optional badges the restaurant can put on a dish. */
export const DIETARY_TAGS = ["VEGETARIAN", "VEGAN", "SPICY"] as const;
