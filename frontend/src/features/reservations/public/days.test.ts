import { describe, expect, it } from 'vitest';
import { addDays, addMonths, groupSlots, isClosed, monthGrid, nextOpenDay } from './days';

const open = { open: '09:00', close: '22:00', closed: false };
const hours = {
  monday: { ...open, closed: true },
  tuesday: { ...open, closed: true },
  wednesday: open,
} as never;

describe('calendar days', () => {
  it('steps over month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addMonths('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('skips the days the restaurant is closed', () => {
    // 2026-12-28 is a Monday.
    expect(isClosed('2026-12-28', hours)).toBe(true);
    expect(nextOpenDay('2026-12-28', '2027-01-10', hours)).toBe('2026-12-30');
    expect(nextOpenDay('2026-12-28', '2026-12-29', hours)).toBeNull();
  });

  it('lays a month out in whole weeks, Monday first', () => {
    const grid = monthGrid('2026-12-25');
    expect(grid.length % 7).toBe(0);
    expect(grid.slice(0, 2)).toEqual([null, '2026-12-01']);
    expect(grid.filter(Boolean)).toHaveLength(31);
  });
});

describe('groupSlots', () => {
  const slots = [
    { time: '11:30', available: false },
    { time: '12:00', available: true },
    { time: '19:00', available: false },
    { time: '19:30', available: true },
  ] as never;

  it('drops what has already passed today but keeps later full times', () => {
    expect(groupSlots(slots, true).map((g) => [g.part, g.slots.map((s) => s.time)])).toEqual([
      ['afternoon', ['12:00']],
      ['evening', ['19:00', '19:30']],
    ]);
  });

  it('shows every time of another day', () => {
    expect(groupSlots(slots, false)[0].part).toBe('morning');
  });
});
