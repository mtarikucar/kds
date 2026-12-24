import type { KitchenTicketSnapshot, ReceiptSnapshot } from '../types/hardware';
import type { PaperWidth } from './browserPrint';
import { MEAL_CARD_LABELS } from './mealCards';

/**
 * Receipt / kitchen ticket as raw ESC/POS bytes, for printers driven
 * directly (the Android app's built-in printer on Sunmi-type tills).
 * Text is CP-857 (Turkish); the job starts with ESC @, FS . (leave the
 * Chinese double-byte mode Sunmi/iMin printers boot in) and ESC t 13.
 */

const CP857: Record<string, number> = { 'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86, 'ç': 0x87, 'ê': 0x88, 'ë': 0x89, 'è': 0x8A, 'ï': 0x8B, 'î': 0x8C, 'ı': 0x8D, 'Ä': 0x8E, 'Å': 0x8F, 'É': 0x90, 'æ': 0x91, 'Æ': 0x92, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97, 'İ': 0x98, 'Ö': 0x99, 'Ü': 0x9A, 'ø': 0x9B, '£': 0x9C, 'Ø': 0x9D, 'Ş': 0x9E, 'ş': 0x9F, 'á': 0xA0, 'í': 0xA1, 'ó': 0xA2, 'ú': 0xA3, 'ñ': 0xA4, 'Ñ': 0xA5, 'Ğ': 0xA6, 'ğ': 0xA7, '¿': 0xA8, '®': 0xA9, '¬': 0xAA, '½': 0xAB, '¼': 0xAC, '¡': 0xAD, '«': 0xAE, '»': 0xAF, '€': 0xD5 };

export function toCp857(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 63;
    if (code < 0x80) out.push(code);
    else out.push(CP857[ch] ?? 0x3f);
  }
  return out;
}

const ESC = 0x1b;
const GS = 0x1d;
const FS = 0x1c;

class Job {
  bytes: number[] = [ESC, 0x40, FS, 0x2e, ESC, 0x74, 13];
  constructor(readonly cols: number) {}
  raw(...b: number[]) {
    this.bytes.push(...b);
    return this;
  }
  align(a: 'l' | 'c' | 'r') {
    return this.raw(ESC, 0x61, a === 'l' ? 0 : a === 'c' ? 1 : 2);
  }
  bold(on: boolean) {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }
  size(double: boolean) {
    return this.raw(GS, 0x21, double ? 0x11 : 0x00);
  }
  line(text = '') {
    this.bytes.push(...toCp857(text), 0x0a);
    return this;
  }
  rule() {
    return this.line('-'.repeat(this.cols));
  }
  /** Left text and right text on one line, left side wrapped if long. */
  pair(left: string, right: string, cols = this.cols) {
    const room = Math.max(1, cols - right.length - 1);
    const words = wrap(left, room);
    words.forEach((w, i) => {
      if (i === words.length - 1) this.line(w + ' '.repeat(Math.max(1, cols - w.length - right.length)) + right);
      else this.line(w);
    });
    return this;
  }
  /** GS ( k model-2 QR (error level M, module size 6), printed centred. */
  qr(data: string) {
    const bytes = Array.from(new TextEncoder().encode(data));
    const len = bytes.length + 3;
    this.raw(GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0x00); // model 2
    this.raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, 6); // module size
    this.raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31); // EC level M
    this.raw(GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30, ...bytes);
    return this.raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30); // print
  }
  cut() {
    return this.raw(0x0a, 0x0a, 0x0a, GS, 0x56, 0x42, 0x00);
  }
  build(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (!cur) cur = word;
    else if ((cur + ' ' + word).length <= width) cur += ' ' + word;
    else {
      out.push(cur);
      cur = word;
    }
    while (cur.length > width) {
      out.push(cur.slice(0, width));
      cur = cur.slice(width);
    }
  }
  if (cur || out.length === 0) out.push(cur);
  return out;
}

const cols = (w: PaperWidth = '80mm') => (w === '58mm' ? 32 : 48);

function money(v: string | number, currency: string): string {
  const n = Number(v);
  const s = Number.isFinite(n)
    ? n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : String(v);
  // ₺ is not in CP-857; "TL" prints everywhere.
  return currency === 'TRY' || !currency ? s + ' TL' : s + ' ' + currency;
}

const METHOD: Record<string, string> = {
  ...MEAL_CARD_LABELS,
  CASH: 'Nakit', CARD: 'Kart', DIGITAL: 'Dijital', ACCOUNT: 'Veresiye', ROOM: 'Odaya', HOUSE: 'İkram',
};

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function encodeReceipt(r: ReceiptSnapshot, width: PaperWidth = '80mm'): Uint8Array {
  const cur = r.restaurant?.currency ?? 'TRY';
  const j = new Job(cols(width));
  j.align('c').bold(true).size(true).line(r.restaurant?.name ?? '').size(false);
  if (r.bill) j.line('HESAP');
  j.bold(false).align('l');
  j.rule();
  j.line('Sipariş: #' + (r.order?.orderNumber ?? ''));
  if (r.order?.tableNumber) j.line('Masa: ' + r.order.tableNumber);
  j.line('Tarih: ' + when(r.payment?.paidAt || r.printedAt));
  j.rule();
  for (const it of r.items ?? []) {
    j.pair(it.quantity + 'x ' + it.name, money(it.totalPrice, cur));
    for (const m of it.modifiers ?? []) j.line('   + ' + m);
    if (it.notes) j.line('   ' + it.notes);
  }
  j.rule();
  j.pair('Ara toplam', money(r.totals?.subtotal, cur));
  if (Number(r.totals?.discount) > 0) j.pair('İndirim', '-' + money(r.totals.discount, cur));
  if (Number(r.totals?.tax) > 0) j.pair('KDV', money(r.totals.tax, cur));
  j.bold(true).pair('TOPLAM', money(r.totals?.total, cur)).bold(false);
  if (r.bill) {
    if (Number(r.bill.paid) > 0) {
      j.pair('Ödenen', '-' + money(r.bill.paid, cur));
      j.bold(true).pair('KALAN', money(r.bill.due, cur)).bold(false);
    }
  } else {
    j.rule();
    for (const p of r.payment?.earlier ?? []) {
      j.pair('Ödenen: ' + (METHOD[p.method] ?? p.method), money(p.amount, cur));
    }
    j.line('Ödeme: ' + (METHOD[r.payment?.method] ?? r.payment?.method ?? ''));
  }
  j.align('c').line('Bilgi fişidir, mali değeri yoktur.').line('Afiyet olsun!');
  if (r.review?.url) {
    j.rule().bold(true).line(r.review.label || 'Bizi değerlendirin').bold(false);
    j.qr(r.review.url).line('Telefonunuzla okutup yorum bırakın');
  }
  return j.cut().build();
}

const ORDER_TYPE: Record<string, string> = {
  DINE_IN: 'MASA', TAKEAWAY: 'PAKET (GEL-AL)', TAKE_AWAY: 'PAKET (GEL-AL)', DELIVERY: 'PAKET SERVİS', COUNTER: 'TEZGÂH',
};

export function encodeKitchenTicket(k: KitchenTicketSnapshot, width: PaperWidth = '80mm'): Uint8Array {
  const j = new Job(cols(width));
  j.align('c').bold(true).size(true).line('MUTFAK').size(false);
  j.line(ORDER_TYPE[k.order?.type] ?? k.order?.type ?? '').bold(false).align('l');
  j.rule();
  j.bold(true).size(true).line('#' + (k.order?.orderNumber ?? '') + (k.order?.tableNumber ? ' Masa ' + k.order.tableNumber : '')).size(false).bold(false);
  j.line(when(k.createdAt));
  j.rule();
  for (const it of k.items ?? []) {
    j.bold(true).size(true);
    for (const l of wrap(it.quantity + 'x ' + it.name, Math.floor(j.cols / 2))) j.line(l);
    j.size(false).bold(false);
    for (const m of it.modifiers ?? []) j.line('   + ' + m);
    if (it.notes) j.line('   NOT: ' + it.notes);
  }
  if (k.specialInstructions) j.rule().bold(true).line('NOT: ' + k.specialInstructions).bold(false);
  return j.cut().build();
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
