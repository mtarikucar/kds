import { useEffect, type CSSProperties } from 'react';

/**
 * QR menu colours.
 *
 * The restaurant picks three colours and any of them can be anything: yellow
 * buttons, white on white, a black page. The menu never paints those values
 * raw. It derives a full set of readable colours from them (WCAG AA, 4.5:1 for
 * text) and publishes them as CSS variables, which Tailwind exposes as
 * `bg-qr-primary`, `text-qr-ink`, ... inside the menu.
 */

export const DEFAULT_MENU_COLORS = {
  primaryColor: '#14532D',
  secondaryColor: '#1C1917',
  backgroundColor: '#F6F6F4',
} as const;

type Rgb = [number, number, number];

const LIGHT_INK = '#FAFAF9';
const DARK_INK = '#1C1917';

export function parseHex(value: string | null | undefined): Rgb | null {
  let h = (value ?? '').trim().replace(/^#/, '');
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

const toHex = (rgb: Rgb) =>
  '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('').toUpperCase();

function luminance(hex: string): number {
  const rgb = parseHex(hex) ?? [0, 0, 0];
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `amount` of `top` laid over `base` (0 = base, 1 = top). */
export function mix(base: string, top: string, amount: number): string {
  const a = parseHex(base) ?? [0, 0, 0];
  const b = parseHex(top) ?? [0, 0, 0];
  return toHex(a.map((v, i) => v + (b[i] - v) * amount) as Rgb);
}

/** Text colour for a filled area. White wins ties: brand buttons expect it. */
export function readableOn(bg: string): string {
  if (contrast('#FFFFFF', bg) >= 4.5) return '#FFFFFF';
  return contrast(DARK_INK, bg) >= contrast('#FFFFFF', bg) ? DARK_INK : '#FFFFFF';
}

/** `color` nudged towards black or white until it reads on every background. */
export function ensureReadable(color: string, backgrounds: string[], min = 4.5): string {
  const ok = (c: string) => backgrounds.every((bg) => contrast(c, bg) >= min);
  if (ok(color)) return color;
  const target = luminance(backgrounds[0]) > 0.18 ? '#000000' : '#FFFFFF';
  for (let step = 0.08; step < 1; step += 0.08) {
    const next = mix(color, target, step);
    if (ok(next)) return next;
  }
  return target;
}

/** Brand colour for the panels that stay white cards with white button text. */
export const onWhiteCard = (color: string | null | undefined): string =>
  ensureReadable(
    parseHex(color) ? toHex(parseHex(color)!) : DEFAULT_MENU_COLORS.primaryColor,
    ['#FFFFFF'],
  );

export interface MenuTheme {
  primary: string;
  onPrimary: string;
  accent: string;
  soft: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  line: string;
  isDark: boolean;
}

export function buildMenuTheme(settings: {
  primaryColor?: string | null;
  secondaryColor?: string | null;
  backgroundColor?: string | null;
}): MenuTheme {
  const valid = (c: string | null | undefined, fallback: string) => {
    const rgb = parseHex(c);
    return rgb ? toHex(rgb) : fallback;
  };
  const bg = valid(settings.backgroundColor, DEFAULT_MENU_COLORS.backgroundColor);
  const isDark = luminance(bg) < 0.18;
  const surface = isDark ? mix(bg, '#FFFFFF', 0.08) : '#FFFFFF';

  const wantedInk = valid(settings.secondaryColor, DEFAULT_MENU_COLORS.secondaryColor);
  const inkReads = contrast(wantedInk, bg) >= 7 && contrast(wantedInk, surface) >= 7;
  // A mid-grey page needs plain black or white to reach 4.5.
  const ink = inkReads ? wantedInk : ensureReadable(isDark ? LIGHT_INK : DARK_INK, [bg, surface]);

  // A primary that is the page colour would make every button vanish.
  let primary = valid(settings.primaryColor, DEFAULT_MENU_COLORS.primaryColor);
  if (contrast(primary, surface) < 1.2 || contrast(primary, bg) < 1.2) primary = ink;

  const soft = mix(surface, primary, isDark ? 0.22 : 0.1);
  return {
    primary,
    onPrimary: readableOn(primary),
    accent: ensureReadable(primary, [surface, bg, soft]),
    soft,
    bg,
    surface,
    ink,
    muted: ensureReadable(mix(surface, ink, 0.64), [surface, bg]),
    line: mix(surface, ink, isDark ? 0.18 : 0.1),
    isDark,
  };
}

export function themeStyle(theme: MenuTheme, fontFamily?: string | null): CSSProperties {
  return {
    '--qr-primary': theme.primary,
    '--qr-on-primary': theme.onPrimary,
    '--qr-accent': theme.accent,
    '--qr-soft': theme.soft,
    '--qr-bg': theme.bg,
    '--qr-surface': theme.surface,
    '--qr-ink': theme.ink,
    '--qr-muted': theme.muted,
    '--qr-line': theme.line,
    colorScheme: theme.isDark ? 'dark' : 'light',
    backgroundColor: theme.bg,
    color: theme.ink,
    fontFamily: fontFamily
      ? `"${fontFamily.replace(/["\\;{}]/g, '')}", Inter, system-ui, sans-serif`
      : undefined,
  } as CSSProperties;
}

/** Fonts the design screen offers that index.html does not already load. */
const GOOGLE_FONTS: Record<string, string> = {
  Roboto: 'Roboto:wght@400;500;700',
  'Open Sans': 'Open+Sans:wght@400;500;600;700',
  Lato: 'Lato:wght@400;700',
  Montserrat: 'Montserrat:wght@400;500;600;700',
  Poppins: 'Poppins:wght@400;500;600;700',
  'Playfair Display': 'Playfair+Display:wght@400;500;600;700',
  Merriweather: 'Merriweather:wght@400;700',
};

/** Loads the restaurant's chosen font; text shows at once in the fallback. */
export function useMenuFont(fontFamily: string | null | undefined) {
  useEffect(() => {
    const family = fontFamily ? GOOGLE_FONTS[fontFamily] : undefined;
    if (!family) return;
    const id = `qr-font-${family.split(':')[0]}`;
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${family}&display=swap`;
    document.head.appendChild(link);
  }, [fontFamily]);
}
