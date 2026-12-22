import { describe, expect, it } from 'vitest';
import type { BillRequest, Order, WaiterRequest } from '../../types';
import { collectAlerts, firstAlertByTable, minutesSince } from './venueAlerts';

const row = (id: string, tableId: string | null, minute: number) => ({
  id, tableId, table: tableId ? { number: tableId.slice(1) } : undefined, createdAt: `2026-12-22T12:${String(minute).padStart(2, '0')}:00.000Z`,
});

describe('venue alerts', () => {
  const alerts = collectAlerts(
    [row('o1', 't5', 10), row('o2', null, 1)] as unknown as Order[],
    [row('b1', 't7', 4)] as unknown as BillRequest[],
    [row('w1', 't5', 2)] as unknown as WaiterRequest[],
  );

  it('lists the longest wait first and leaves out orders without a table', () => {
    expect(alerts.map((a) => a.id)).toEqual(['w1', 'b1', 'o1']);
    expect(alerts[0]).toMatchObject({ kind: 'waiter', tableNumber: '5' });
  });

  it('marks a table with the call that has waited longest', () => {
    expect([...firstAlertByTable(alerts)]).toEqual([['t5', 'waiter'], ['t7', 'bill']]);
  });

  it('never counts a wait below zero when clocks differ', () => {
    const now = Date.parse('2026-12-22T12:04:30.000Z');
    expect(minutesSince(alerts[0].since, now)).toBe(2);
    expect(minutesSince(alerts[2].since, now)).toBe(0);
  });
});
