import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, AxiosHeaders, type AxiosInstance } from 'axios';
import { useOutboxStore, pendingCount, failedCount } from './outbox';

function networkError() {
  return new AxiosError('Network Error', 'ERR_NETWORK');
}
function httpError(status: number, message: string) {
  return new AxiosError('fail', 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { message },
  });
}

const LOCAL = 'local-11111111-2222-3333-4444-555555555555';

beforeEach(() => {
  localStorage.clear();
  useOutboxStore.setState({
    entries: [],
    idMap: {},
    localOrders: {},
    printedOffline: [],
    offlineCounter: 0,
    offlineSince: null,
    flushing: false,
  });
});

describe('offline outbox', () => {
  it('replays in order and swaps a local order id for the server id', async () => {
    const s = useOutboxStore.getState();
    s.enqueue({ kind: 'createOrder', method: 'post', url: '/orders', body: { a: 1 }, branchId: 'b-1', localId: LOCAL });
    s.enqueue({ kind: 'createPayment', method: 'post', url: `/orders/${LOCAL}/payments`, body: { amount: 5 }, branchId: 'b-1' });
    const request = vi.fn().mockResolvedValueOnce({ data: { id: 'srv-1' } }).mockResolvedValueOnce({ data: { id: 'pay-1' } });

    const result = await useOutboxStore.getState().flush({ request } as unknown as AxiosInstance);

    expect(result).toEqual({ sent: 2, failed: 0, stillOffline: false });
    expect(request.mock.calls[0][0]).toMatchObject({ method: 'post', url: '/orders', headers: { 'X-Branch-Id': 'b-1' } });
    expect(request.mock.calls[1][0]).toMatchObject({ url: '/orders/srv-1/payments' });
    expect(useOutboxStore.getState().entries).toHaveLength(0);
    expect(useOutboxStore.getState().resolve(LOCAL)).toBe('srv-1');
  });

  it('stops at the first connection failure and keeps the rest', async () => {
    const s = useOutboxStore.getState();
    s.enqueue({ kind: 'updateTableStatus', method: 'patch', url: '/tables/t1/status', body: {}, branchId: null });
    s.enqueue({ kind: 'updateTableStatus', method: 'patch', url: '/tables/t2/status', body: {}, branchId: null });
    const request = vi.fn().mockRejectedValue(networkError());

    const result = await useOutboxStore.getState().flush({ request } as unknown as AxiosInstance);

    expect(result.stillOffline).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(pendingCount(useOutboxStore.getState().entries)).toBe(2);
    expect(useOutboxStore.getState().offlineSince).not.toBeNull();
  });

  it('parks a refused write with the server message and its dependants', async () => {
    const s = useOutboxStore.getState();
    s.enqueue({ kind: 'createOrder', method: 'post', url: '/orders', body: {}, branchId: null, localId: LOCAL });
    s.enqueue({ kind: 'createPayment', method: 'post', url: `/orders/${LOCAL}/payments`, body: {}, branchId: null });
    const request = vi.fn().mockRejectedValueOnce(httpError(400, 'Product inactive'));

    const result = await useOutboxStore.getState().flush({ request } as unknown as AxiosInstance);

    expect(result).toEqual({ sent: 0, failed: 2, stillOffline: false });
    const entries = useOutboxStore.getState().entries;
    expect(failedCount(entries)).toBe(2);
    expect(entries[0].lastError).toBe('Product inactive');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('folds an edit into a pending offline create, keeping its key and time', () => {
    const s = useOutboxStore.getState();
    s.enqueue({
      kind: 'createOrder', method: 'post', url: '/orders',
      body: { items: [1], idempotencyKey: 'k1', offlineCreatedAt: 't0' }, branchId: null, localId: LOCAL,
    });
    expect(useOutboxStore.getState().replaceCreateBody(LOCAL, { items: [1, 2], idempotencyKey: 'other' })).toBe(true);
    expect(useOutboxStore.getState().entries[0].body).toEqual({ items: [1, 2], idempotencyKey: 'k1', offlineCreatedAt: 't0' });
  });

  it('numbers offline orders', () => {
    expect(useOutboxStore.getState().nextOfflineNumber()).toBe('ÇD-1');
    expect(useOutboxStore.getState().nextOfflineNumber()).toBe('ÇD-2');
  });
});

describe('foldUpdate', () => {
  const edit = (body: Record<string, unknown>) => ({
    kind: 'updateOrder' as const,
    method: 'patch' as const,
    url: '/orders/o1',
    body,
    branchId: null,
  });

  it('joins a second edit to the one still waiting, keeping its first starting rows', () => {
    const s = useOutboxStore.getState();
    s.enqueue(edit({ items: [1], baseItems: ['old'], notes: 'x' }));
    expect(s.foldUpdate('/orders/o1', { items: [1, 2], baseItems: ['new'] })).toBe(true);
    const { entries } = useOutboxStore.getState();
    expect(entries).toHaveLength(1);
    expect(entries[0].body).toEqual({ items: [1, 2], baseItems: ['old'], notes: 'x' });
  });

  it('does not move an edit in front of a payment made in between', () => {
    const s = useOutboxStore.getState();
    s.enqueue(edit({ items: [1] }));
    s.enqueue({ kind: 'createPayment', method: 'post', url: '/orders/o1/payments', body: { amount: 5 }, branchId: null });
    expect(s.foldUpdate('/orders/o1', { items: [1, 2] })).toBe(false);
  });
});
