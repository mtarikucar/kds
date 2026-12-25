import { StockUnit } from "../../../common/constants/stock-management.enum";

/**
 * The stock list as a spreadsheet: which header means what, in every language
 * the panel speaks, and how a cell becomes a value.
 */
export const SHEET_FIELDS = [
  "name",
  "sku",
  "barcode",
  "category",
  "unit",
  "currentStock",
  "minStock",
  "costPerUnit",
] as const;
export type SheetField = (typeof SHEET_FIELDS)[number];

type Words = Record<string, string[]>;

/** Per language, the first word is the one our own file is written with. */
const HEADERS: Record<SheetField, Words> = {
  name: {
    tr: [
      "Malzeme",
      "Malzeme Adı",
      "Stok Adı",
      "Ürün",
      "Ürün Adı",
      "Ad",
      "Adı",
      "Stok İsmi",
      "Cinsi",
    ],
    en: ["Item", "Item Name", "Name", "Ingredient", "Product", "Product Name"],
    ru: ["Товар", "Название", "Наименование", "Ингредиент"],
    uz: ["Mahsulot", "Nomi", "Nom", "Masalliq"],
    ar: ["الصنف", "الاسم", "اسم الصنف", "المادة"],
  },
  sku: {
    tr: ["Stok Kodu", "Kod", "Kodu", "Malzeme Kodu", "Ürün Kodu"],
    en: ["SKU", "Code", "Stock Code", "Item Code"],
    ru: ["Артикул", "Код"],
    uz: ["Kod", "Kodi"],
    ar: ["رمز الصنف", "الرمز"],
  },
  barcode: {
    tr: ["Barkod", "Barkod No"],
    en: ["Barcode", "EAN"],
    ru: ["Штрихкод", "Штрих-код"],
    uz: ["Shtrix-kod", "Shtrixkod"],
    ar: ["الباركود", "باركود"],
  },
  category: {
    tr: ["Kategori", "Grup", "Stok Grubu", "Malzeme Grubu"],
    en: ["Category", "Group"],
    ru: ["Категория", "Группа"],
    uz: ["Kategoriya", "Guruh"],
    ar: ["الفئة", "المجموعة"],
  },
  unit: {
    tr: ["Birim", "Ölçü", "Ölçü Birimi"],
    en: ["Unit", "UoM"],
    ru: ["Единица", "Ед. изм.", "Ед.изм."],
    uz: ["Birlik", "O‘lchov birligi"],
    ar: ["الوحدة"],
  },
  currentStock: {
    tr: ["Miktar", "Mevcut Stok", "Stok", "Mevcut", "Stok Miktarı", "Bakiye"],
    en: ["Quantity", "Current Stock", "Stock", "Qty", "On Hand"],
    ru: ["Количество", "Остаток", "Кол-во"],
    uz: ["Miqdor", "Qoldiq"],
    ar: ["الكمية", "المخزون"],
  },
  minStock: {
    tr: ["Min Stok", "Minimum Stok", "Kritik Stok", "Kritik Seviye", "Asgari"],
    en: ["Min Stock", "Minimum Stock", "Reorder Level", "Par"],
    ru: ["Мин. остаток", "Минимум", "Минимальный остаток"],
    uz: ["Min qoldiq", "Minimal qoldiq"],
    ar: ["الحد الأدنى"],
  },
  costPerUnit: {
    tr: [
      "Birim Maliyet",
      "Maliyet",
      "Birim Fiyat",
      "Alış Fiyatı",
      "Fiyat",
      "Birim Fiyatı",
    ],
    en: ["Unit Cost", "Cost", "Unit Price", "Price", "Purchase Price"],
    ru: ["Себестоимость", "Цена", "Цена закупки"],
    uz: ["Tannarx", "Narx", "Narxi"],
    ar: ["تكلفة الوحدة", "التكلفة", "السعر"],
  },
};

const UNITS: Record<StockUnit, Words> = {
  KG: {
    tr: ["kg", "kilo", "kilogram", "kgr"],
    en: ["kg"],
    ru: ["кг", "килограмм"],
    uz: ["kg"],
    ar: ["كغ", "كجم", "كيلو"],
  },
  G: {
    tr: ["g", "gr", "gram"],
    en: ["g", "grams"],
    ru: ["г", "гр", "грамм"],
    uz: ["g", "gramm"],
    ar: ["غ", "غرام", "جرام"],
  },
  L: {
    tr: ["L", "lt", "litre"],
    en: ["L", "liter", "liters"],
    ru: ["л", "литр"],
    uz: ["L", "litr"],
    ar: ["ل", "لتر"],
  },
  ML: {
    tr: ["ml", "mililitre", "cc"],
    en: ["ml"],
    ru: ["мл"],
    uz: ["ml"],
    ar: ["مل"],
  },
  PCS: {
    tr: ["adet", "ad", "tane"],
    en: ["pcs", "piece", "pieces", "pc", "each", "ea"],
    ru: ["шт", "штука", "штук"],
    uz: ["dona"],
    ar: ["قطعة", "حبة"],
  },
  BOX: {
    tr: ["kutu", "koli", "kasa", "paket"],
    en: ["box", "case", "pack"],
    ru: ["коробка", "ящик", "упаковка"],
    uz: ["quti"],
    ar: ["صندوق", "علبة كرتون", "كرتون"],
  },
  BAG: {
    tr: ["çuval", "torba", "poşet"],
    en: ["bag", "sack"],
    ru: ["мешок", "пакет"],
    uz: ["qop", "xalta"],
    ar: ["كيس"],
  },
  CAN: {
    tr: ["teneke", "konserve"],
    en: ["can", "tin"],
    ru: ["банка"],
    uz: ["banka"],
    ar: ["علبة"],
  },
  BOTTLE: {
    tr: ["şişe"],
    en: ["bottle"],
    ru: ["бутылка", "бут"],
    uz: ["shisha"],
    ar: ["زجاجة"],
  },
  BUNCH: {
    tr: ["demet", "bağ"],
    en: ["bunch"],
    ru: ["пучок"],
    uz: ["bog‘", "bog'lam"],
    ar: ["حزمة"],
  },
  SLICE: {
    tr: ["dilim"],
    en: ["slice"],
    ru: ["ломтик", "кусок"],
    uz: ["bo‘lak"],
    ar: ["شريحة"],
  },
  PORTION: {
    tr: ["porsiyon"],
    en: ["portion"],
    ru: ["порция"],
    uz: ["porsiya"],
    ar: ["حصة"],
  },
};

/** Compare as people read: no case, no dots, no "(kg)" or "*" after a word. */
export const foldWord = (v: string) =>
  v
    .replace(/\(.*?\)/g, " ")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function lookup<K extends string>(words: Record<K, Words>): Map<string, K> {
  const out = new Map<string, K>();
  for (const key of Object.keys(words) as K[]) {
    out.set(foldWord(key), key);
    for (const list of Object.values(words[key]) as string[][]) {
      for (const w of list)
        if (!out.has(foldWord(w))) out.set(foldWord(w), key);
    }
  }
  return out;
}
const FIELD_OF = lookup(HEADERS);
const UNIT_OF = lookup(UNITS);

const own = (words: Words, lang: string) => (words[lang] ?? words.en)[0];
export const headerFor = (f: SheetField, lang: string) => own(HEADERS[f], lang);
export const unitLabel = (u: string, lang: string) =>
  UNITS[u as StockUnit] ? own(UNITS[u as StockUnit], lang) : u;

export const readUnit = (v: string): StockUnit | undefined =>
  UNIT_OF.get(foldWord(v));

/** Field → column, or null when the row has no item-name header. */
export function readHeader(
  row: string[],
): Partial<Record<SheetField, number>> | null {
  const cols: Partial<Record<SheetField, number>> = {};
  row.forEach((cell, i) => {
    const field = FIELD_OF.get(foldWord(cell));
    if (field && cols[field] === undefined) cols[field] = i;
  });
  // A sheet's title line can hold one matching word; a header has more.
  return cols.name !== undefined && Object.keys(cols).length > 1 ? cols : null;
}

/**
 * "1.250,50", "1,250.50", "12,5 kg", "₺40" → number. An empty cell is
 * undefined; anything that isn't one plain number is null. In a file known to
 * use the decimal comma, "1.250" is one thousand two hundred and fifty.
 */
export function readNumber(
  raw: string,
  decimalComma = false,
): number | null | undefined {
  if (!raw.trim()) return undefined;
  const s = raw.replace(/[^\d.,-]/g, "").replace(/[.,]+$/, "");
  const last = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  const mark = s[last];
  // The same mark twice can only be grouping thousands: 1.250.000
  const grouping =
    last < 0 ||
    s.indexOf(mark) !== last ||
    (decimalComma && /^-?[1-9]\d{0,2}\.\d{3}$/.test(s));
  const plain = grouping
    ? s.replace(/[.,]/g, "")
    : `${s.slice(0, last).replace(/[.,]/g, "")}.${s.slice(last + 1)}`;
  return /^-?\d+(\.\d*)?$/.test(plain) ? Number(plain) : null;
}
