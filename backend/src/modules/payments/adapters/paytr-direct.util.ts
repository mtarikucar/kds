import * as crypto from "crypto";

/**
 * Pure helpers for PayTR's "Direkt API" (card form posted straight from the
 * browser to https://www.paytr.com/odeme) and its card-storage API
 * ("Kart Saklama": capi/list, capi/delete, recurring charge).
 *
 * Kept free of Nest/axios so the cryptographic shapes are unit-tested in
 * isolation (paytr-direct.util.spec.ts). Formulas come from dev.paytr.com.
 *
 * NOTHING in here ever sees card data: card fields are not part of any hash
 * and are added by the browser, never by us.
 */

export const PAYTR_DIRECT_ENDPOINT = "https://www.paytr.com/odeme";
export const PAYTR_CAPI_LIST_ENDPOINT = "https://www.paytr.com/odeme/capi/list";
export const PAYTR_CAPI_DELETE_ENDPOINT =
  "https://www.paytr.com/odeme/capi/delete";

/** Context strings for encryptString/decryptString of PayTR tokens. */
export const PAYTR_UTOKEN_CTX = "paytr:utoken";
export const PAYTR_CTOKEN_CTX = "paytr:ctoken";

export interface PaytrKeyPair {
  merchantKey: string;
  merchantSalt: string;
}

function hmacBase64(key: string, message: string): string {
  return crypto.createHmac("sha256", key).update(message).digest("base64");
}

export type PaytrIntegration = "direct" | "iframe";

/** PAYTR_INTEGRATION=direct|iframe — anything unknown falls back to direct. */
export function resolveIntegration(raw: string | undefined): PaytrIntegration {
  return (raw ?? "").trim().toLowerCase() === "iframe" ? "iframe" : "direct";
}

/**
 * PAYTR_TEST_MODE accepts "1"/"true" (test) and "0"/"false" (live). Unset
 * means test — the same default the adapter has always used, so a dev box
 * without the variable never takes real money.
 */
export function normalizeTestMode(raw: string | undefined | null): "0" | "1" {
  if (raw === undefined || raw === null || raw === "") return "1";
  const v = String(raw).trim().toLowerCase();
  return v === "1" || v === "true" ? "1" : "0";
}

/** PayTR merchant_oid: alphanumeric only, max 64. */
export function isValidMerchantOid(oid: string): boolean {
  return /^[A-Za-z0-9]{1,64}$/.test(oid);
}

/**
 * Direkt API amount: decimal string in MAJOR units with a dot ("4990.00").
 * (The iFrame API used kuruş — do not mix them up.)
 */
export function formatPaytrAmount(amountCents: number): string {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new Error(`PayTR amount must be a non-negative integer of cents`);
  }
  const major = Math.floor(amountCents / 100);
  const minor = amountCents % 100;
  return `${major}.${String(minor).padStart(2, "0")}`;
}

const TR_MAP: Record<string, string> = {
  ç: "c",
  Ç: "C",
  ğ: "g",
  Ğ: "G",
  ı: "i",
  İ: "I",
  ö: "o",
  Ö: "O",
  ş: "s",
  Ş: "S",
  ü: "u",
  Ü: "U",
  â: "a",
  Â: "A",
  î: "i",
  Î: "I",
  û: "u",
  Û: "U",
};

/** Turkish letters → ASCII; any other non-ASCII character is dropped. */
export function toAscii(value: string): string {
  return value
    .replace(/[çÇğĞıİöÖşŞüÜâÂîÎûÛ]/g, (c) => TR_MAP[c] ?? c)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "");
}

/** PayTR rejects Turkish characters in `email` (max 100). */
export function sanitizePaytrEmail(email: string): string {
  return toAscii(email).replace(/\s+/g, "").slice(0, 100);
}

/** Hard field limits from the Direkt API table. */
export function clip(value: string | undefined | null, max: number): string {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, max);
}

export type PaytrBasket = Array<[string, string, number]>;

/**
 * Direkt API user_basket: a PLAIN JSON string (the iFrame API wanted it
 * base64-encoded). Entries are [name, "12.34", qty].
 */
export function buildDirectBasketJson(basket: PaytrBasket): string {
  return JSON.stringify(
    basket.map(([name, price, qty]) => [
      clip(name, 100) || "Urun",
      String(price),
      Number(qty),
    ]),
  );
}

export interface DirectTokenPayload {
  merchantId: string;
  userIp: string;
  merchantOid: string;
  email: string;
  paymentAmount: string; // "4990.00"
  paymentType: string; // "card"
  installmentCount: string; // "0"
  currency: string; // "TL"
  testMode: string; // "0" | "1"
  non3d: string; // "0" | "1"
}

/**
 * paytr_token = base64(HMAC_SHA256(merchant_key,
 *   merchant_id + user_ip + merchant_oid + email + payment_amount +
 *   payment_type + installment_count + currency + test_mode + non_3d +
 *   merchant_salt))
 *
 * Card fields, utoken, ctoken, store_card and recurring_payment are NOT
 * part of the hash.
 */
export function buildDirectPaymentToken(
  p: DirectTokenPayload,
  creds: PaytrKeyPair,
): string {
  return hmacBase64(
    creds.merchantKey,
    p.merchantId +
      p.userIp +
      p.merchantOid +
      p.email +
      p.paymentAmount +
      p.paymentType +
      p.installmentCount +
      p.currency +
      p.testMode +
      p.non3d +
      creds.merchantSalt,
  );
}

/** capi/list: base64(HMAC(merchant_key, utoken + merchant_salt)). */
export function buildCapiListToken(utoken: string, creds: PaytrKeyPair) {
  return hmacBase64(creds.merchantKey, utoken + creds.merchantSalt);
}

/** capi/delete: base64(HMAC(merchant_key, ctoken + utoken + merchant_salt)). */
export function buildCapiDeleteToken(
  ctoken: string,
  utoken: string,
  creds: PaytrKeyPair,
) {
  return hmacBase64(creds.merchantKey, ctoken + utoken + creds.merchantSalt);
}

export interface DirectFormInput {
  merchantId: string;
  merchantOid: string;
  userIp: string;
  email: string;
  amountCents: number;
  userName: string;
  userAddress: string;
  userPhone: string;
  basket: PaytrBasket;
  okUrl: string;
  failUrl: string;
  testMode: "0" | "1";
  non3d: "0" | "1";
  clientLang?: "tr" | "en";
}

/**
 * The hidden (non-card) fields of a Direkt API request, signed.
 * The browser adds cc_owner / card_number / expiry_month / expiry_year / cvv
 * (and store_card / utoken when the buyer opted in); the recurring charge adds
 * utoken / ctoken / recurring_payment server-side.
 */
export function buildDirectFormFields(
  input: DirectFormInput,
  creds: PaytrKeyPair,
): Record<string, string> {
  const email = sanitizePaytrEmail(input.email);
  const userIp = clip(input.userIp, 39);
  const paymentAmount = formatPaytrAmount(input.amountCents);
  const base = {
    merchantId: input.merchantId,
    userIp,
    merchantOid: input.merchantOid,
    email,
    paymentAmount,
    paymentType: "card",
    installmentCount: "0",
    currency: "TL",
    testMode: input.testMode,
    non3d: input.non3d,
  };
  return {
    merchant_id: base.merchantId,
    user_ip: base.userIp,
    merchant_oid: base.merchantOid,
    email: base.email,
    payment_type: base.paymentType,
    payment_amount: base.paymentAmount,
    installment_count: base.installmentCount,
    currency: base.currency,
    client_lang: input.clientLang ?? "tr",
    test_mode: base.testMode,
    non_3d: base.non3d,
    merchant_ok_url: clip(input.okUrl, 400),
    merchant_fail_url: clip(input.failUrl, 400),
    user_name: clip(input.userName, 60) || "Musteri",
    user_address: clip(input.userAddress, 400) || "Turkiye",
    user_phone: clip(input.userPhone, 20) || "05000000000",
    user_basket: buildDirectBasketJson(input.basket),
    debug_on: base.testMode === "1" ? "1" : "0",
    paytr_token: buildDirectPaymentToken(base, creds),
  };
}

export interface PaytrStoredCard {
  ctoken: string;
  last4: string | null;
  requireCvv: boolean;
  month: string | null;
  year: string | null;
  bank: string | null;
  name: string | null;
  brand: string | null;
  type: string | null;
  businessCard: boolean;
  schema: string | null;
}

function str(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  return String(v);
}

/**
 * capi/list answers either an array of cards or an object (keyed by index, or
 * wrapping the list). An error is {status:"error", err_msg}. Normalise every
 * shape to a list; throw on an explicit error.
 */
export function parseCapiCards(body: unknown): PaytrStoredCard[] {
  let data: unknown = body;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      throw new Error(`PayTR capi/list returned non-JSON`);
    }
  }
  if (!data) return [];
  if (
    typeof data === "object" &&
    !Array.isArray(data) &&
    (data as any).status === "error"
  ) {
    throw new Error(
      `PayTR capi/list error: ${(data as any).err_msg ?? "unknown"}`,
    );
  }
  let rows: unknown[];
  if (Array.isArray(data)) rows = data;
  else if (Array.isArray((data as any).cards)) rows = (data as any).cards;
  else if (Array.isArray((data as any).data)) rows = (data as any).data;
  else if ((data as any).ctoken) rows = [data];
  else rows = Object.values(data as Record<string, unknown>);

  return rows
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .filter((r) => typeof r.ctoken === "string" && r.ctoken.length > 0)
    .map((r) => ({
      ctoken: String(r.ctoken),
      last4: str(r.last_4 ?? r.last4),
      requireCvv: String(r.require_cvv ?? "0") === "1",
      month: str(r.month),
      year: str(r.year),
      bank: str(r.c_bank),
      name: str(r.c_name),
      brand: str(r.c_brand),
      type: str(r.c_type),
      businessCard: String(r.businessCard ?? "n").toLowerCase() === "y",
      schema: str(r.schema),
    }));
}

/**
 * Field NAMES of a notification, for diagnostics. Values are never logged:
 * the notification may carry tokens.
 */
export function notificationFieldNames(body: Record<string, unknown>): string {
  return Object.keys(body ?? {})
    .sort()
    .join(",");
}
