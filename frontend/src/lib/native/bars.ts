/** Reads the colour the page shows at a height, to paint the phone's bars in it. */
const WHITE = [255, 255, 255];

function colourAt(y: number): number[] {
  let el: Element | null = document.elementFromPoint(window.innerWidth / 2, y);
  for (; el; el = el.parentElement) {
    const [r, g, b, a = 1] = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
    // Half transparent is a shade over the page (an open dialog), not the page.
    if (b !== undefined && a > 0.9) return [r, g, b];
  }
  return WHITE;
}

const hex = (c: number[]) => `#${c.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
const isDark = ([r, g, b]: number[]) => 0.299 * r + 0.587 * g + 0.114 * b < 140;

let shown = '';

/** Android paints its own colours again when the phone is turned; ours must follow. */
export function forgetBars(): void {
  shown = '';
}

export async function matchBars(): Promise<void> {
  const top = colourAt(1);
  const bottom = colourAt(window.innerHeight - 2);
  const next = {
    top: hex(top),
    bottom: hex(bottom),
    darkTop: isDark(top),
    darkBottom: isDark(bottom),
  };
  const key = JSON.stringify(next);
  if (key === shown) return;
  shown = key;
  const { Hummy } = await import('./plugins');
  await Hummy.setBars(next).catch(() => undefined);
}
