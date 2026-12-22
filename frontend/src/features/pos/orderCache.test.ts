import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { putOrder, refreshBills } from './orderCache';

const ACTIVE = 'PENDING,PREPARING,READY,SERVED';
const listOf = (tableId: string) => ['orders', { tableId, status: ACTIVE }, 'b-1'];

function setup(table1: unknown[] = [], table2: unknown[] = []) {
  const client = new QueryClient();
  client.setQueryData(listOf('t-1'), table1);
  client.setQueryData(listOf('t-2'), table2);
  client.setQueryData(['orders', 'pending', 'b-1'], []);
  const ids = (key: unknown[]) => client.getQueryData<any[]>(key)!.map((o) => o.id);
  return { client, ids };
}

describe('putOrder', () => {
  it('puts a new order once, only on its own table', () => {
    const { client, ids } = setup();
    const event = { id: 'o', tableId: 't-1', status: 'PENDING' };
    putOrder(client, event, 'b-1');
    putOrder(client, event, 'b-1');
    expect(ids(listOf('t-1'))).toEqual(['o']);
    expect(ids(listOf('t-2'))).toEqual([]);
    expect(ids(['orders', 'pending', 'b-1'])).toEqual([]);
  });

  it('keeps fields that the event does not carry, such as payments', () => {
    const { client } = setup([{ id: 'o', tableId: 't-1', status: 'PENDING', payments: [{ id: 'p' }] }]);
    putOrder(client, { id: 'o', tableId: 't-1', status: 'READY' }, 'b-1');
    expect(client.getQueryData<any[]>(listOf('t-1'))![0]).toMatchObject({
      status: 'READY',
      payments: [{ id: 'p' }],
    });
  });

  it.each(['PAID', 'CANCELLED'])('takes a %s order off the open bills', (status) => {
    const { client, ids } = setup([{ id: 'o', tableId: 't-1', status: 'SERVED' }]);
    putOrder(client, { id: 'o', tableId: 't-1', status }, 'b-1');
    expect(ids(listOf('t-1'))).toEqual([]);
  });

  it('moves an order with its table', () => {
    const { client, ids } = setup([{ id: 'o', tableId: 't-1', status: 'SERVED' }]);
    putOrder(client, { id: 'o', tableId: 't-2', status: 'SERVED' }, 'b-1');
    expect(ids(listOf('t-1'))).toEqual([]);
    expect(ids(listOf('t-2'))).toEqual(['o']);
  });

  it('moves an approved order from the waiting list to its table', () => {
    const { client, ids } = setup();
    putOrder(client, { id: 'o', tableId: 't-1', status: 'PENDING_APPROVAL' }, 'b-1');
    expect(ids(['orders', 'pending', 'b-1'])).toEqual(['o']);
    expect(ids(listOf('t-1'))).toEqual([]);
    putOrder(client, { id: 'o', tableId: 't-1', status: 'PENDING' }, 'b-1');
    expect(ids(['orders', 'pending', 'b-1'])).toEqual([]);
    expect(ids(listOf('t-1'))).toEqual(['o']);
  });

  it('ignores an event older than what is shown, and other branches', () => {
    const shown = { id: 'o', tableId: 't-1', status: 'READY', updatedAt: '2026-01-02' };
    const { client } = setup([shown]);
    putOrder(client, { ...shown, status: 'PENDING', updatedAt: '2026-01-01' }, 'b-1');
    putOrder(client, { ...shown, status: 'PAID', updatedAt: '2026-01-03' }, 'b-2');
    expect(client.getQueryData<any[]>(listOf('t-1'))).toEqual([shown]);
  });
});

describe('refreshBills', () => {
  it('refetches once for a burst of events', () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    refreshBills(client);
    refreshBills(client);
    refreshBills(client);
    vi.runAllTimers();
    vi.useRealTimers();
    expect(spy.mock.calls.filter(([f]) => f?.queryKey?.[0] === 'orders')).toHaveLength(1);
  });
});
