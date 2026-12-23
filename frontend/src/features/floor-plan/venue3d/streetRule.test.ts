import { beforeEach, describe, expect, it } from 'vitest';
import { StreetRule, streetRule, type Hints, type Past, type Run } from './streetRule';

const strong: Hints = { software: false, memory: 8, empty: false, strained: false };
const easy: Run = { ms: 16.7, full: true, looks: 8, work: 3 };
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const fresh = (past: Past = { fails: 0, until: 0 }) => {
  const kept: Past[] = [];
  return { rule: new StreetRule(past, (p) => kept.push(p)), kept };
};

describe('StreetRule', () => {
  it('gives a street to a device with time to spare, once that is known', () => {
    const { rule } = fresh();
    expect(rule.may(0, strong, null)).toBe(false);
    expect(rule.may(1, strong, easy)).toBe(true);
    // How the venue alone got on no longer matters then: the pace says when it is too much.
    expect(rule.may(2, strong, null)).toBe(true);
  });

  it('gives none to a device that has just enough for the venue', () => {
    const tight: Partial<Run>[] = [{ ms: 33 }, { full: false }, { looks: 1.5 }, { work: 12 }];
    for (const less of tight) expect(fresh().rule.may(1, strong, { ...easy, ...less })).toBe(false);
  });

  it('gives none without a graphics chip, with little memory, on an empty battery or under strain', () => {
    const weak: Partial<Hints>[] = [{ software: true }, { memory: 2 }, { empty: true }, { strained: true }];
    for (const less of weak) expect(fresh().rule.may(1, { ...strong, ...less }, easy)).toBe(false);
    // Not every browser tells how much memory there is.
    expect(fresh().rule.may(1, { ...strong, memory: undefined }, easy)).toBe(true);
  });

  it('takes it away while the battery is nearly empty, and gives it back at the charger', () => {
    const { rule, kept } = fresh();
    rule.may(0, strong, easy);
    expect(rule.may(1, { ...strong, empty: true }, easy)).toBe(false);
    expect(rule.may(2, strong, easy)).toBe(true);
    expect(kept).toEqual([]);
  });

  it('waits longer each time it was too much, and remembers that', () => {
    const { rule, kept } = fresh();
    const again = (now: number, pause: number) => {
      expect(rule.may(now, strong, easy)).toBe(true);
      rule.fail(now + 1000);
      expect(rule.may(now + 1000, strong, easy)).toBe(false);
      expect(rule.may(now + pause, strong, easy)).toBe(false);
      return now + 1000 + pause;
    };
    let now = again(0, 3 * MINUTE);
    now = again(now, 15 * MINUTE);
    again(now, 3 * DAY);
    expect(kept.map((p) => p.fails)).toEqual([1, 2, 3]);
    expect(fresh(kept[2]).rule.may(now + DAY, strong, easy)).toBe(false);
  });

  it('forgets that once it has gone well for a while', () => {
    const { rule, kept } = fresh({ fails: 2, until: 0 });
    rule.may(0, strong, easy);
    rule.fail(11 * MINUTE);
    expect(kept).toEqual([{ fails: 1, until: 14 * MINUTE }]);
  });

  it('goes when the device has its hands full, as if frames were late', () => {
    const { rule, kept } = fresh();
    rule.may(0, strong, easy);
    expect(rule.may(1000, { ...strong, strained: true }, easy)).toBe(false);
    expect(rule.may(2000, strong, easy)).toBe(false);
    expect(kept).toEqual([{ fails: 1, until: 1000 + 3 * MINUTE }]);
  });

  it('keeps away for days from a device whose view broke down with it', () => {
    const { rule, kept } = fresh();
    // Without a street it was something else.
    rule.fail(0, true);
    expect(kept).toEqual([]);
    rule.may(0, strong, easy);
    rule.fail(1000, true);
    expect(kept).toEqual([{ fails: 3, until: 1000 + 3 * DAY }]);
  });
});

describe('streetRule', () => {
  beforeEach(() => localStorage.clear());

  it('starts the next visit where the last one ended', () => {
    const now = Date.now();
    const rule = streetRule();
    expect(rule.may(now, strong, easy)).toBe(true);
    rule.fail(now);
    expect(streetRule().may(now + MINUTE, strong, easy)).toBe(false);
    expect(streetRule().may(now + 4 * MINUTE, strong, easy)).toBe(true);
  });

  it('is not put off by what it cannot read, or by a clock that was set back', () => {
    const now = Date.now();
    for (const odd of ['{', '"x"', '{"fails":-3,"until":9e15}', '{"fails":"2","until":null}']) {
      localStorage.setItem('dashboard.venueStreet', odd);
      expect(streetRule().may(now, strong, easy)).toBe(true);
    }
    localStorage.setItem('dashboard.venueStreet', JSON.stringify({ fails: 3, until: now + 400 * DAY }));
    expect(streetRule().may(now + 4 * DAY, strong, easy)).toBe(true);
  });
});
