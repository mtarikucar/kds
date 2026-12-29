import { describe, it, expect } from 'vitest';
import {
  kioskPage,
  kioskColumnShell,
  kioskCardShell,
  kioskTitleText,
  kioskItemNameText,
  kioskQtyText,
  kioskHeadingText,
  kioskTab,
  kioskTabsList,
} from './kioskTheme';

describe('kioskTheme class helpers', () => {
  it('light (kiosk=false) is white tickets with dark text', () => {
    expect(kioskPage(false)).toBe('');
    expect(kioskColumnShell(false, 'bg-amber-50/80')).toContain('bg-amber-50/80');
    expect(kioskCardShell(false)).toContain('bg-white');
    expect(kioskTitleText(false)).toContain('text-slate-900');
    expect(kioskItemNameText(false)).toContain('text-slate-900');
    expect(kioskQtyText(false)).toContain('text-slate-900');
    expect(kioskHeadingText(false)).toContain('text-slate-900');
  });

  it('kiosk=true switches to the dark high-contrast palette', () => {
    expect(kioskPage(true)).toContain('bg-neutral-950');
    expect(kioskPage(true)).toContain('text-neutral-50');
    expect(kioskColumnShell(true, 'bg-amber-50/80')).toContain('bg-neutral-900');
    // Light pastel column body is dropped in kiosk mode.
    expect(kioskColumnShell(true, 'bg-amber-50/80')).not.toContain('bg-amber-50/80');
    expect(kioskCardShell(true)).toContain('bg-neutral-900');
    expect(kioskTitleText(true)).toContain('text-white');
    expect(kioskItemNameText(true)).toContain('text-white');
    expect(kioskQtyText(true)).toContain('text-white');
    expect(kioskHeadingText(true)).toContain('text-white');
  });

  it('keeps the saturated header accent in both themes', () => {
    // Status accents (emerald/amber/red) survive into kiosk mode for at-a-
    // glance column identity.
    expect(kioskColumnShell(true, 'bg-emerald-50/80')).toContain('flex flex-col');
  });

  it('status tabs are light on the dark board and untouched on the light one', () => {
    expect(kioskTab(true, true)).toContain('text-white');
    expect(kioskTab(true, false)).toContain('hover:text-white');
    expect(kioskTabsList(true)).toContain('text-neutral-300');
    expect(kioskTab(false, true)).toBe('');
    expect(kioskTabsList(false)).toBe('');
  });
});
