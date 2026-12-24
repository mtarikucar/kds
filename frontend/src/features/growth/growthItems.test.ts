import { describe, expect, it } from 'vitest';
import type { GrowthSignals } from './growthApi';
import { growthItems, nextMoves } from './growthItems';
import { ICONS } from './GrowthMove';
import texts from '../../i18n/locales/tr/grow.json';

const signals = (over: Partial<GrowthSignals> = {}): GrowthSignals => ({
  days: 30,
  sales: { total: 90_000, orders: 300, averageOrder: 300 },
  quietDay: null,
  menu: { products: 40, withPhoto: 40, combos: 0, extras: 0 },
  happyHours: 0,
  tableOrdering: { enabled: true, orders: 12 },
  online: { delivery: false, pickup: false, orders: 0 },
  customers: { total: 80, returning: 20, away: 0, pushReach: 0 },
  stampCard: false,
  wheel: false,
  pushSent: 0,
  customerApp: false,
  googleReviews: false,
  reservations: 0,
  platforms: 0,
  branches: 1,
  ...over,
});
const all = { hasFeature: () => true, hasIntegration: () => true, isAdmin: true, canOpenBranch: false };
const ids = (s: GrowthSignals, access = all) => nextMoves(growthItems(s, access)).map((i) => i.id);

describe('growthItems', () => {
  it('has a text and an icon for everything it can say', () => {
    const notes = texts.now as Record<string, string>;
    const items = texts.items as Record<string, unknown>;
    const busy = signals({ quietDay: { dow: 2, belowPercent: 30 }, branches: 2, reservations: 1, platforms: 1 });
    for (const item of [...growthItems(busy, all), ...growthItems(signals(), all)]) {
      expect(items[item.id], item.id).toBeTruthy();
      expect(ICONS[item.id], item.id).toBeTruthy();
      if (item.note) expect(notes[item.note.key], item.note.key).toBeTruthy();
    }
  });

  it('never lists compulsory setup or sends anyone to a bare branch page', () => {
    for (const item of growthItems(signals(), all)) {
      expect(item.id).not.toMatch(/kds|kitchen|tablet|fiscal|bridge/);
      expect(item.to).not.toBe('/admin/branches');
    }
  });

  it('leads with the quiet day when there is one', () => {
    expect(ids(signals({ quietDay: { dow: 2, belowPercent: 30 } }))[0]).toBe('happyHours');
  });

  it('suggests one thing per goal, and nothing already in use', () => {
    const next = nextMoves(growthItems(signals(), all));
    expect(new Set(next.map((i) => i.goal)).size).toBe(next.length);
    expect(ids(signals({ stampCard: true }))).not.toContain('stamp');
  });

  it('does not suggest a message nobody would get', () => {
    expect(ids(signals({ customers: { total: 80, returning: 20, away: 50, pushReach: 0 } }))).not.toContain('winBack');
    expect(ids(signals({ customers: { total: 80, returning: 20, away: 50, pushReach: 9 } }))).toContain('winBack');
  });

  it('marks what the package lacks and never suggests it', () => {
    const items = growthItems(signals(), { ...all, hasFeature: () => false, hasIntegration: () => false });
    expect(items.filter((i) => i.needs).map((i) => i.id)).toEqual(['reservations', 'platforms']);
    expect(nextMoves(items, 9).some((i) => i.needs)).toBe(false);
  });

  it('leaves the owner’s tools out for a manager', () => {
    const list = growthItems(signals(), { ...all, isAdmin: false }).map((i) => i.id);
    expect(list).not.toContain('stamp');
    expect(list).not.toContain('branch');
    expect(list).toContain('photos');
  });
});
