/**
 * Class-set helpers for the KDS kiosk (dark, high-contrast) theme.
 *
 * Every component threads a `kiosk` boolean and asks these helpers for the
 * right class string.
 */

/** Page-level background + base text. */
export function kioskPage(kiosk: boolean): string {
  return kiosk
    ? 'bg-neutral-950 text-neutral-50 p-3 md:p-4 rounded-xl'
    : '';
}

/** Column shell background + border. */
export function kioskColumnShell(kiosk: boolean, lightBg: string): string {
  return kiosk
    ? 'rounded-xl border border-neutral-800 bg-neutral-900 h-full flex flex-col min-h-0'
    : `rounded-2xl h-full flex flex-col min-h-0 ${lightBg}`;
}

/** Column header: quiet, so that the late tickets are the loudest thing on the board. */
export function kioskColumnHeader(kiosk: boolean): string {
  return `flex items-center justify-between px-4 pb-1 pt-4 ${kiosk ? 'text-white' : 'text-slate-900'}`;
}

/** Line under the status tabs of a narrow screen, and the tabs that are not open. */
export function kioskTabsList(kiosk: boolean): string {
  return kiosk ? 'border-neutral-700 text-neutral-300' : '';
}

/** One status tab: the tab defaults are dark ink, made for a white page. */
export function kioskTab(kiosk: boolean, active: boolean): string {
  if (!kiosk) return '';
  return active
    ? 'text-white shadow-[inset_0_-2px_#fff]'
    : 'hover:text-white';
}

/** Order card shell. */
export function kioskCardShell(kiosk: boolean): string {
  return kiosk
    ? 'bg-neutral-900 rounded-xl shadow-sm transition-all'
    : 'bg-white rounded-2xl transition-all';
}

/** Primary order-number text. */
export function kioskTitleText(kiosk: boolean): string {
  return kiosk
    ? 'text-2xl md:text-3xl font-heading font-semibold leading-tight text-white'
    : 'text-xl font-heading font-semibold leading-tight text-slate-900';
}

/** Item name text. */
export function kioskItemNameText(kiosk: boolean): string {
  return kiosk ? 'font-semibold text-white text-lg leading-snug' : 'font-semibold text-slate-900 text-base leading-snug';
}

/** Item quantity text. */
export function kioskQtyText(kiosk: boolean): string {
  return kiosk
    ? 'font-heading font-semibold text-white tabular-nums text-xl leading-snug'
    : 'font-heading font-semibold text-slate-900 tabular-nums text-lg leading-snug';
}

/** Stats header heading color. */
export function kioskHeadingText(kiosk: boolean): string {
  return kiosk
    ? 'text-2xl md:text-3xl font-heading font-bold text-white'
    : 'text-2xl md:text-3xl font-heading font-bold text-slate-900';
}
