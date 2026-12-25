import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QRCode from 'react-qr-code';
import type { KitchenTicketSnapshot, ReceiptSnapshot } from '../types/hardware';
import { MEAL_CARD_LABELS } from './mealCards';
import { isNativeApp } from './native/platform';
import { printOnPhone } from './native/printer';
import { encodeKitchenTicket, encodeReceipt, toBase64 } from './escposEncoder';

/**
 * Printing from the browser, for tills that don't run the desktop app.
 *
 * The receipt / kitchen ticket is laid out for 80 mm (or 58 mm) roll paper
 * and handed to the browser's print dialog through a hidden iframe, so it
 * reaches any printer the operating system knows: a USB or LAN thermal
 * printer with its Windows driver, an AirPrint/Mopria printer on a tablet,
 * or the built-in printer of an Android till that ships a print service.
 *
 * Silent printing (no dialog) is a browser setting, not something a web
 * page can switch on: Chrome started with `--kiosk-printing` prints straight
 * to the default printer. The settings card explains this to the user.
 */

export type PaperWidth = '80mm' | '58mm';

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;',
  );

const PAYMENT_METHOD_TR: Record<string, string> = {
  ...MEAL_CARD_LABELS,
  CASH: 'Nakit',
  CARD: 'Kart',
  DIGITAL: 'Dijital',
  HOUSE: 'İkram',
  CREDIT_CARD: 'Kart',
  DEBIT_CARD: 'Kart',
  ACCOUNT: 'Veresiye',
  ROOM: 'Odaya',
  MEAL_CARD: 'Yemek kartı',
  ONLINE: 'Online',
  TRANSFER: 'Havale',
};

function money(value: string | number, currency: string): string {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return esc(value);
  const formatted = n.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'TRY' || !currency ? `${formatted} ₺` : `${formatted} ${esc(currency)}`;
}

function dateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function page(title: string, body: string, width: PaperWidth): string {
  // Printable width of an 80 mm roll is ~72 mm, of a 58 mm roll ~48 mm.
  const inner = width === '58mm' ? '48mm' : '72mm';
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: ${width} auto; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { width: ${inner}; margin: 0 auto; padding: 2mm 0 6mm;
         font: 12px/1.35 "Courier New", ui-monospace, monospace; color: #000; }
  .c { text-align: center; } .r { text-align: right; } .b { font-weight: 700; }
  .big { font-size: 16px; font-weight: 700; } .huge { font-size: 22px; font-weight: 700; }
  hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { vertical-align: top; padding: 1px 0; }
  td.q { width: 2.5em; } td.p { text-align: right; white-space: nowrap; padding-left: 4px; }
  .sub { font-size: 11px; padding-left: 2.5em; }
  .note { font-size: 11px; font-style: italic; padding-left: 2.5em; }
</style></head><body>${body}</body></html>`;
}

/** "Bizi değerlendirin" + QR of the business's Google review link. */
function reviewBlock(r: ReceiptSnapshot): string {
  if (!r.review?.url) return '';
  const svg = renderToStaticMarkup(
    createElement(QRCode, { value: r.review.url, size: 120, level: 'M' }),
  );
  return `
<hr>
<div class="c b">${esc(r.review.label || 'Bizi değerlendirin')}</div>
<div class="c">${svg}</div>
<div class="c">Telefonunuzla okutup yorum bırakın</div>`;
}

/** Under the totals of an unpaid bill: only what changes what the guest owes. */
const billBlock = (bill: NonNullable<ReceiptSnapshot['bill']>, cur: string): string =>
  Number(bill.paid) > 0
    ? `<table>
<tr><td>Ödenen</td><td class="p">-${money(bill.paid, cur)}</td></tr>
<tr class="big"><td>KALAN</td><td class="p">${money(bill.due, cur)}</td></tr>
</table>`
    : '';

const paymentBlock = (r: ReceiptSnapshot): string => `<hr>
${(r.payment?.earlier ?? [])
  .map(
    (p) =>
      `<div>Ödenen: ${esc(PAYMENT_METHOD_TR[p.method] ?? p.method)} ${money(p.amount, r.restaurant?.currency ?? 'TRY')}</div>`,
  )
  .join('')}<div>Ödeme: ${esc(PAYMENT_METHOD_TR[r.payment?.method] ?? r.payment?.method)}</div>`;

export function renderReceiptHtml(r: ReceiptSnapshot, width: PaperWidth = '80mm'): string {
  const cur = r.restaurant?.currency ?? 'TRY';
  const rows = (r.items ?? [])
    .map(
      (it) =>
        `<tr><td class="q">${esc(it.quantity)}x</td><td>${esc(it.name)}</td><td class="p">${money(it.totalPrice, cur)}</td></tr>` +
        (it.modifiers ?? []).map((m) => `<tr><td colspan="3" class="sub">+ ${esc(m)}</td></tr>`).join('') +
        (it.notes ? `<tr><td colspan="3" class="note">${esc(it.notes)}</td></tr>` : ''),
    )
    .join('');
  const discount = Number(r.totals?.discount ?? 0);
  const body = `
<div class="c big">${esc(r.restaurant?.name)}</div>
${r.bill ? '<div class="c b">HESAP</div>' : ''}
<hr>
<div>Sipariş: #${esc(r.order?.orderNumber)}</div>
${r.order?.tableNumber ? `<div>Masa: ${esc(r.order.tableNumber)}</div>` : ''}
<div>Tarih: ${dateTime(r.payment?.paidAt || r.printedAt)}</div>
<hr>
<table>${rows}</table>
<hr>
<table>
<tr><td>Ara toplam</td><td class="p">${money(r.totals?.subtotal, cur)}</td></tr>
${discount > 0 ? `<tr><td>İndirim</td><td class="p">-${money(discount, cur)}</td></tr>` : ''}
${Number(r.totals?.tax ?? 0) > 0 ? `<tr><td>KDV</td><td class="p">${money(r.totals.tax, cur)}</td></tr>` : ''}
<tr class="big"><td>TOPLAM</td><td class="p">${money(r.totals?.total, cur)}</td></tr>
</table>
${r.bill ? billBlock(r.bill, cur) : paymentBlock(r)}
<hr>
<div class="c">Bilgi fişidir, mali değeri yoktur.</div>
<div class="c">Afiyet olsun!</div>${reviewBlock(r)}`;
  return page(`Fiş #${r.order?.orderNumber ?? ''}`, body, width);
}

const ORDER_TYPE_TR: Record<string, string> = {
  DINE_IN: 'MASA',
  TAKEAWAY: 'PAKET (GEL-AL)',
  TAKE_AWAY: 'PAKET (GEL-AL)',
  DELIVERY: 'PAKET SERVİS',
  COUNTER: 'TEZGÂH',
};

export function renderKitchenTicketHtml(k: KitchenTicketSnapshot, width: PaperWidth = '80mm'): string {
  const rows = (k.items ?? [])
    .map(
      (it) =>
        `<tr class="big"><td class="q">${esc(it.quantity)}x</td><td>${esc(it.name)}</td></tr>` +
        (it.modifiers ?? []).map((m) => `<tr><td colspan="2" class="sub">+ ${esc(m)}</td></tr>`).join('') +
        (it.notes ? `<tr><td colspan="2" class="note">NOT: ${esc(it.notes)}</td></tr>` : ''),
    )
    .join('');
  const body = `
<div class="c huge">MUTFAK</div>
<div class="c b">${esc(ORDER_TYPE_TR[k.order?.type] ?? k.order?.type)}</div>
<hr>
<div class="big">#${esc(k.order?.orderNumber)}${k.order?.tableNumber ? ` · Masa ${esc(k.order.tableNumber)}` : ''}</div>
<div>${dateTime(k.createdAt)}</div>
<hr>
<table>${rows}</table>
${k.specialInstructions ? `<hr><div class="b">NOT: ${esc(k.specialInstructions)}</div>` : ''}
<hr>`;
  return page(`Mutfak #${k.order?.orderNumber ?? ''}`, body, width);
}

/**
 * Print `html` through a hidden iframe. Resolves once the print dialog has
 * been handed the document (the browser gives no "printed" signal).
 */
export function printHtml(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
      document.body.appendChild(frame);
      const cleanup = () => setTimeout(() => frame.remove(), 60_000);
      frame.onload = () => {
        try {
          const w = frame.contentWindow;
          if (!w) throw new Error('print frame unavailable');
          w.focus();
          w.print();
          resolve();
        } catch (e) {
          reject(e);
        } finally {
          cleanup();
        }
      };
      frame.srcdoc = html;
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * The HummyTummy Android app (apps/android-pos) exposes the till's built-in
 * printer (Sunmi "InnerPrinter" virtual Bluetooth, or a paired Bluetooth
 * receipt printer) as `window.HummyAndroid`. When present, print raw ESC/POS
 * there: silent, no dialog.
 */
interface HummyAndroidBridge {
  printEscPos(base64: string, callbackId: string): void;
  printerName?(): string;
}

function androidBridge(): HummyAndroidBridge | null {
  const w = window as unknown as { HummyAndroid?: HummyAndroidBridge };
  return w.HummyAndroid && typeof w.HummyAndroid.printEscPos === 'function' ? w.HummyAndroid : null;
}

export const isAndroidShell = (): boolean => androidBridge() !== null;

let nextCallback = 0;
export function printViaAndroid(bytes: Uint8Array): Promise<void> {
  const bridge = androidBridge();
  if (!bridge) return Promise.reject(new Error('Android app not present'));
  const w = window as unknown as {
    __hummyPrintResult?: (id: string, ok: boolean, message: string) => void;
    __hummyPrintPending?: Record<string, { resolve: () => void; reject: (e: Error) => void }>;
  };
  w.__hummyPrintPending ??= {};
  w.__hummyPrintResult ??= (id, ok, message) => {
    const p = w.__hummyPrintPending?.[id];
    if (!p) return;
    delete w.__hummyPrintPending![id];
    if (ok) p.resolve();
    else p.reject(new Error(message || 'Yazdırılamadı'));
  };
  const id = `p${Date.now()}_${nextCallback++}`;
  return new Promise<void>((resolve, reject) => {
    w.__hummyPrintPending![id] = { resolve, reject };
    setTimeout(() => {
      if (w.__hummyPrintPending?.[id]) {
        delete w.__hummyPrintPending[id];
        reject(new Error('Yazıcı yanıt vermedi'));
      }
    }, 20_000);
    bridge.printEscPos(toBase64(bytes), id);
  });
}

export const BrowserPrint = {
  printReceipt: (r: ReceiptSnapshot, width?: PaperWidth) =>
    isNativeApp() ? printOnPhone(encodeReceipt(r, width)) :
    isAndroidShell() ? printViaAndroid(encodeReceipt(r, width)) : printHtml(renderReceiptHtml(r, width)),
  printKitchenTicket: (k: KitchenTicketSnapshot, width?: PaperWidth) =>
    isNativeApp() ? printOnPhone(encodeKitchenTicket(k, width)) :
    isAndroidShell()
      ? printViaAndroid(encodeKitchenTicket(k, width))
      : printHtml(renderKitchenTicketHtml(k, width)),
};
