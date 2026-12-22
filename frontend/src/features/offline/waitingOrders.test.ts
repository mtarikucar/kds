import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import type { AxiosInstance } from 'axios';
import type { Order } from '../../types';
import { useOutboxStore } from '../../lib/offline/outbox';
import { orderRemainingDue } from '../../pages/pos/posCart';
import { queueCreateOrder, queueCreatePayment, queueUpdateOrder } from './offlineWrites';
import { withWaitingWrites } from './waitingOrders';

const TABLE = 'table-1';
const line = (name: string, unitPrice: number, quantity = 1) => ({
  productId: name,
  name,
  unitPrice,
  quantity,
});
const serverOrder = {
  id: 'o1',
  orderNumber: 'ORD-1',
  tableId: TABLE,
  status: 'PREPARING',
  type: 'DINE_IN',
  totalAmount: 200,
  discount: 0,
  finalAmount: 200,
  notes: null,
  orderItems: [{ id: 'i1', productId: 'Burger', product: { name: 'Burger' }, unitPrice: 200, quantity: 1 }],
  payments: [],
  createdAt: '2026-01-01T10:00:00Z',
  updatedAt: '2026-01-01T10:00:00Z',
} as unknown as Order;

const seen = (known: Order[] | undefined) => {
  const { entries, localOrders } = useOutboxStore.getState();
  return withWaitingWrites(known, entries, localOrders, TABLE);
};
let client: QueryClient;

beforeEach(() => {
  useOutboxStore.setState({ entries: [], idMap: {}, localOrders: {}, offlineSince: null });
  client = new QueryClient();
  client.setQueryData(['orders', { tableId: TABLE }, null], [serverOrder]);
});

const editOffline = () =>
  queueUpdateOrder(
    'o1',
    { items: [], baseItems: [{ id: 'i1', quantity: 1 }] },
    {
      offlineLines: [line('Burger', 200), line('Çay', 20)],
      offlineCart: [{ id: 'Burger' }, { id: 'Çay' }],
      offlineCharges: 22,
    },
    null,
    client,
  );

describe('withWaitingWrites', () => {
  it('shows the server list untouched while nothing is waiting', () => {
    const list = [serverOrder];
    expect(seen(list)).toBe(list);
    expect(seen(undefined)).toBeUndefined();
  });

  it('an edit made offline stays on the bill, and its new total is what is due', () => {
    editOffline();
    const [bill] = seen([serverOrder])!;
    expect(bill.orderItems?.map((i) => i.product?.name)).toEqual(['Burger', 'Çay']);
    expect(bill.localCart).toHaveLength(2);
    expect(bill.finalAmount).toBe(242);
    expect(orderRemainingDue(bill)).toBe(242);
    expect(bill.status).toBe('PREPARING');
  });

  it('what was paid before the connection dropped is not charged again', () => {
    const partPaid = {
      ...serverOrder,
      payments: [{ id: 'p', amount: 50, status: 'COMPLETED' }],
    } as unknown as Order;
    client.setQueryData(['orders', { tableId: TABLE }, null], [partPaid]);
    editOffline();
    expect(orderRemainingDue(seen([partPaid])![0])).toBe(192);
    // Reloaded without a connection: the server's list is gone.
    expect(orderRemainingDue(seen(undefined)![0])).toBe(192);
  });

  it('a new order taken offline is on its table when the table is opened again', () => {
    const local = queueCreateOrder(
      { type: 'DINE_IN', tableId: TABLE, guestCount: 2 },
      { offlineLines: [line('Kola', 50)], offlineCart: [{ id: 'Kola' }], offlineCharges: 10 },
      null,
    );
    const bills = seen([serverOrder])!;
    expect(bills.map((b) => b.id)).toEqual([local.id, 'o1']);
    expect(bills[0]).toMatchObject({ finalAmount: 60, guestCount: 2 });
  });

  it('payments taken offline come off the amount due; a settled bill is gone', () => {
    editOffline();
    queueCreatePayment('o1', { amount: 100, method: 'CASH' }, null, client);
    expect(orderRemainingDue(seen([serverOrder])![0])).toBe(142);
    queueCreatePayment('o1', { amount: 142, method: 'CASH' }, null, client);
    expect(seen([serverOrder])).toEqual([]);
  });

  it('once sent, the server is believed again', async () => {
    editOffline();
    const request = vi.fn().mockResolvedValue({ data: { id: 'o1' } });
    await useOutboxStore.getState().flush({ request } as unknown as AxiosInstance);
    expect(useOutboxStore.getState().localOrders).toEqual({});
    const list = [serverOrder];
    expect(seen(list)).toBe(list);
  });

  it('an edit the server refused does not stay on the bill as if it were saved', async () => {
    editOffline();
    const request = vi.fn().mockRejectedValue({ response: { status: 409, data: { message: 'x' } } });
    await useOutboxStore.getState().flush({ request } as unknown as AxiosInstance);
    expect(seen([serverOrder])![0].finalAmount).toBe(200);
    const [entry] = useOutboxStore.getState().entries;
    useOutboxStore.getState().discard(entry.id);
    expect(useOutboxStore.getState().localOrders).toEqual({});
  });
});
