/**
 * Card-form helpers for the PayTR Direkt API page.
 *
 * Everything here is pure and runs only in the browser. The values it
 * handles are posted straight to PayTR by a plain HTML form; they are never
 * sent to our API and must never be logged.
 */

/** Keep only the digits of a value. */
export function digitsOnly(value: string): string {
  return value.replace(/\D+/g, '');
}

/** Luhn (mod 10) check over the digits of a card number. */
export function luhnValid(value: string): boolean {
  const digits = digitsOnly(value);
  if (digits.length < 12 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** "4355084355084358" → "4355 0843 5508 4358" (max 19 digits). */
export function formatCardNumber(value: string): string {
  const digits = digitsOnly(value).slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/** Typing helper for the MM/YY field: "1228" → "12/28". */
export function formatExpiry(value: string): string {
  const digits = digitsOnly(value).slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export interface ParsedExpiry {
  /** Two digits, "01".."12". */
  month: string;
  /** Two digits, as PayTR expects ("28" for 2028). */
  year: string;
}

/**
 * Parse "MM/YY" and reject impossible or past dates. A card is valid through
 * the last day of its expiry month.
 */
export function parseExpiry(value: string, now: Date = new Date()): ParsedExpiry | null {
  const digits = digitsOnly(value);
  if (digits.length !== 4) return null;
  const month = Number(digits.slice(0, 2));
  const year = Number(digits.slice(2));
  if (month < 1 || month > 12) return null;
  const fullYear = 2000 + year;
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth() + 1;
  if (fullYear < nowYear || (fullYear === nowYear && month < nowMonth)) return null;
  if (fullYear > nowYear + 20) return null;
  return { month: digits.slice(0, 2), year: digits.slice(2) };
}

/** 3 digits, or 4 for American Express (34/37). */
export function cvvValid(cvv: string, cardNumber: string): boolean {
  const c = digitsOnly(cvv);
  if (c !== cvv.trim()) return false;
  const amex = /^3[47]/.test(digitsOnly(cardNumber));
  return amex ? c.length === 4 || c.length === 3 : c.length === 3;
}

/** The cardholder name as PayTR wants it: trimmed, letters and spaces. */
export function ownerValid(name: string): boolean {
  const n = name.trim();
  return n.length >= 3 && n.length <= 50 && /^[\p{L} .'-]+$/u.test(n);
}
