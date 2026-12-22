/** Relative luminance (WCAG) of a #rgb / #rrggbb colour; null when unreadable. */
function luminance(hex: string): number | null {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Below this, phone cameras start missing the code in dim restaurant light. */
const MIN_QR_CONTRAST = 4.5;

/**
 * Module colour for a QR code printed on white. The restaurant's brand colour
 * is used only when a camera can read it; a pale one falls back to black.
 */
export function scannableQrColor(color: string | null | undefined): string {
  const l = color ? luminance(color) : null;
  if (l === null) return "#000000";
  return 1.05 / (l + 0.05) >= MIN_QR_CONTRAST ? color! : "#000000";
}
