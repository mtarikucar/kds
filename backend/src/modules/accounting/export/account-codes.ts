/** Letters, digits and the separators ledger codes use (320.01.014, 770-02). */
export const ACCOUNT_CODE =
  /^[0-9A-Za-zÇĞİÖŞÜçğıöşü][0-9A-Za-zÇĞİÖŞÜçğıöşü.\- ]{0,29}$/;

/**
 * Ledger codes of the Turkish uniform chart of accounts (Tekdüzen Hesap
 * Planı). Accountants open their own sub-accounts under these, so every code
 * can be changed; an import only succeeds with codes that exist there.
 */
export const DEFAULT_ACCOUNT_CODES = {
  cash: "100",
  bank: "102",
  cardReceivable: "108",
  customers: "120",
  mealCards: "120",
  platforms: "120",
  hotel: "120",
  goods: "150",
  inputVat: "191",
  businessCard: "309",
  suppliers: "320",
  otherPayable: "329",
  returnVat: "391",
  salesVat1: "391",
  salesVat10: "391",
  salesVat20: "391",
  sales1: "600",
  sales10: "600",
  sales20: "600",
  loyalty: "611",
  expenseRent: "770",
  expenseSalary: "770",
  expenseUtilities: "770",
  expenseSupplies: "770",
  expenseMaintenance: "770",
  expenseMarketing: "760",
  expenseTax: "770",
  expenseOther: "770",
} as const;

export type AccountKey = keyof typeof DEFAULT_ACCOUNT_CODES;
export type AccountCodes = Record<AccountKey, string>;

export const ACCOUNT_KEYS = Object.keys(DEFAULT_ACCOUNT_CODES) as AccountKey[];

/** Stored overrides on top of the defaults; anything unusable is ignored. */
export function resolveAccountCodes(stored: unknown): AccountCodes {
  const own = (stored ?? {}) as Record<string, unknown>;
  const codes: AccountCodes = { ...DEFAULT_ACCOUNT_CODES };
  for (const key of ACCOUNT_KEYS) {
    const code = own[key];
    if (typeof code === "string" && ACCOUNT_CODE.test(code)) codes[key] = code;
  }
  return codes;
}
