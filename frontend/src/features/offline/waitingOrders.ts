import type { Order, Payment } from '../../types';
import { isLocalId, toLocalOrder, type LocalOrderSnapshot } from '../../lib/offline/localOrder';
import type { OutboxEntry } from '../../lib/offline/outbox';

const round2 = (n: number) => Math.round(n * 100) / 100;

const dueOf = (order: Order) =>
  round2(
    Number(order.finalAmount) -
      (order.payments ?? [])
        .filter((p) => p.status === 'COMPLETED')
        .reduce((sum, p) => sum + Number(p.amount), 0),
  );

/**
 * The bills of a table (or, without one, the bills given) as they stand on
 * this device: the server's last answer plus the orders, edits and payments
 * still waiting in the offline outbox. Without this, the last answer would
 * put a bill edited offline back to what it was, and charge the old amount.
 */
export function withWaitingWrites(
  known: Order[] | undefined,
  entries: OutboxEntry[],
  localOrders: Record<string, LocalOrderSnapshot>,
  tableId: string | null,
): Order[] | undefined {
  const waiting = entries.filter((e) => e.status === 'pending');
  if (waiting.length === 0) return known;

  const isWaiting = (id: string) =>
    waiting.some((e) =>
      isLocalId(id)
        ? e.kind === 'createOrder' && e.localId === id
        : e.kind === 'updateOrder' && e.url === `/orders/${id}`,
    );

  const orders: Order[] = (known ?? []).map((order) => {
    const local = localOrders[order.id];
    if (!local || !isWaiting(order.id)) return order;
    const { status: _s, type: _t, payments: _p, updatedAt: _u, ...edited } = toLocalOrder(local);
    return { ...order, ...edited } as unknown as Order;
  });
  const missing = Object.values(localOrders)
    .filter(
      (o) =>
        tableId && o.tableId === tableId && isWaiting(o.id) && !orders.some((k) => k.id === o.id),
    )
    .map((o) => toLocalOrder(o) as unknown as Order);

  const all = [...missing.reverse(), ...orders].flatMap((order) => {
    const payments = waiting.filter(
      (e) => e.kind === 'createPayment' && e.url === `/orders/${order.id}/payments`,
    );
    if (payments.length === 0) return [order];
    const paid = {
      ...order,
      payments: [
        ...(order.payments ?? []),
        ...payments.map((e) => ({ ...e.body, id: e.id, status: 'COMPLETED' }) as unknown as Payment),
      ],
    };
    return dueOf(paid) > 0 ? [paid] : [];
  });
  return known || all.length > 0 ? all : undefined;
}
