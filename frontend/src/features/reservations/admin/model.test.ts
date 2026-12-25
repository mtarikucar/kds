import { describe, expect, it } from 'vitest';
import type { Reservation, Table } from '../../../types';
import { endOf, isDue, mainAction, minutesLate, plannedTableIsFree, sortForDay } from './model';

const today = '2026-07-22';
const at = (time: string) => new Date(`${today}T${time}:00`);
const r = (over: object) =>
  ({ id: 'r', date: `${today}T00:00:00.000Z`, startTime: '19:00', status: 'CONFIRMED', ...over }) as Reservation;

describe('a day at the door', () => {
  it('puts what fell through last', () => {
    const rows = [r({ id: 'a', status: 'CANCELLED', startTime: '12:00' }), r({ id: 'b' }), r({ id: 'c', startTime: '13:00' })];
    expect(sortForDay(rows).map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });

  it('offers the one next step', () => {
    expect(mainAction(r({ status: 'PENDING' }), today, true)).toBe('confirm');
    expect(mainAction(r({ status: 'PENDING' }), today, false)).toBeNull();
    expect(mainAction(r({}), today, false)).toBe('seat');
    expect(mainAction(r({ date: '2026-07-23' }), today, true)).toBeNull();
    expect(mainAction(r({ status: 'NO_SHOW' }), today, true)).toBe('seat');
    expect(mainAction(r({ status: 'NO_SHOW', date: '2026-07-21' }), today, true)).toBeNull();
  });

  it('knows who is late and who is due', () => {
    expect(minutesLate(r({}), today, at('19:12'))).toBe(12);
    expect(minutesLate(r({}), today, at('18:00'))).toBe(0);
    expect(isDue(r({}), 'seat', at('18:00'))).toBe(true);
    expect(isDue(r({}), 'seat', at('12:00'))).toBe(false);
  });

  it('seats without asking only when the planned table is theirs to take', () => {
    const table = (over: object) => [{ id: 't', status: 'AVAILABLE', ...over }] as Table[];
    expect(plannedTableIsFree(r({ tableId: 't' }), table({}))).toBe(true);
    expect(plannedTableIsFree(r({ tableId: 't' }), table({ status: 'OCCUPIED' }))).toBe(false);
    expect(plannedTableIsFree(r({ tableId: 't' }), table({ status: 'RESERVED', reservationHoldId: 'r' }))).toBe(true);
    expect(plannedTableIsFree(r({ tableId: 't' }), table({ status: 'RESERVED', reservationHoldId: 'x' }))).toBe(false);
    expect(plannedTableIsFree(r({}), table({}))).toBe(false);
    expect(plannedTableIsFree(r({}), [])).toBe(true);
  });

  it('ends a late sitting before midnight', () => {
    expect(endOf('19:00', 90)).toBe('20:30');
    expect(endOf('23:15', 90)).toBe('23:59');
  });
});
