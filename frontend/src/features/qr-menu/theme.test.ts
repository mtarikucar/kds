import { describe, expect, it } from 'vitest';
import { buildMenuTheme, contrast, onWhiteCard, parseHex } from './theme';

const COLORS = ['#FFFFFF', '#FFEB3B', '#FBBF24', '#EF4444', '#3B82F6', '#14532D', '#000000', '#808080', 'junk'];

describe('buildMenuTheme', () => {
  it('stays readable for every mix of restaurant colours', () => {
    for (const primaryColor of COLORS)
      for (const secondaryColor of COLORS)
        for (const backgroundColor of COLORS) {
          const t = buildMenuTheme({ primaryColor, secondaryColor, backgroundColor });
          const where = `${primaryColor}/${secondaryColor}/${backgroundColor}`;
          expect(contrast(t.ink, t.bg), `ink ${where}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t.ink, t.surface), `ink on card ${where}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t.muted, t.surface), `muted ${where}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t.muted, t.bg), `muted on page ${where}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t.accent, t.surface), `accent ${where}`).toBeGreaterThanOrEqual(4.5);
          expect(contrast(t.onPrimary, t.primary), `button ${where}`).toBeGreaterThanOrEqual(4);
          expect(contrast(t.primary, t.surface), `button edge ${where}`).toBeGreaterThanOrEqual(1.2);
        }
  });
});

it('reads short and 8-digit hex and refuses the rest', () => {
  expect(parseHex('#abc')).toEqual([170, 187, 204]);
  expect(parseHex('#11223344')).toEqual([17, 34, 51]);
  expect(parseHex('red')).toBeNull();
});

it('darkens a pale brand colour for white cards', () => {
  expect(contrast(onWhiteCard('#FFEB3B'), '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
});
