import { describe, expect, it } from 'vitest';
import {
  buildLocalKitchenTicket,
  buildLocalReceipt,
  isLocalId,
  localTotals,
  newLocalId,
  snapshotFromServerOrder,
  toLocalOrder,
  type LocalOrderSnapshot,
} from './localOrder';
import { addedLines } from '../../features/offline/offlineWrites';

const snap: LocalOrderSnapshot = {
  id: 'local-x',
  orderNumber: 'ÇD-1',
  type: 'DINE_IN',
  tableId: 't1',
  tableNumber: '5',
  customerName: null,
  notes: 'acele',
  discount: 10,
  lines: [
    { productId: 'p1', name: 'Lahmacun', unitPrice: 100, quantity: 2, modifiers: [{ name: 'Acı', priceAdjustment: 5, quantity: 1 }] },
    { productId: 'p2', name: 'Ayran', unitPrice: 30, quantity: 1 },
  ],
  createdAt: '2026-12-15T10:00:00.000Z',
};

describe('local orders', () => {
  it('makes recognisable local ids', () => {
    expect(isLocalId(newLocalId())).toBe(true);
    expect(isLocalId('abc')).toBe(false);
  });

  it('totals lines with modifiers and a clamped discount', () => {
    expect(localTotals(snap)).toEqual({ totalAmount: 240, discount: 10, finalAmount: 230 });
    expect(localTotals({ ...snap, discount: 999 }).finalAmount).toBe(0);
  });

  it('gives the POS an order-shaped object', () => {
    const o = toLocalOrder(snap);
    expect(o).toMatchObject({ id: 'local-x', orderNumber: 'ÇD-1', finalAmount: 230, isOffline: true });
    expect(o.items).toHaveLength(2);
  });

  it('builds kitchen ticket and receipt snapshots', () => {
    const k = buildLocalKitchenTicket(snap);
    expect(k.order.tableNumber).toBe('5');
    expect(k.items[0]).toEqual({ name: 'Lahmacun', quantity: 2, modifiers: ['Acı'], notes: null });
    const r = buildLocalReceipt({ snapshot: snap, restaurantName: 'R', currency: 'TRY', method: 'CASH', amount: 230, paidAt: 't' });
    expect(r.totals).toEqual({ subtotal: '240.00', tax: '0.00', discount: '10.00', total: '230.00' });
    expect(r.items[0].totalPrice).toBe('210.00');
  });

  it('reads a cached server order, skipping combo children', () => {
    const s = snapshotFromServerOrder({
      id: 'o1', orderNumber: '42', createdAt: 't', table: { number: 3 }, discount: '0',
      orderItems: [
        { productId: 'p1', product: { name: 'Menü' }, quantity: 1, unitPrice: '150' },
        { productId: 'p9', product: { name: 'Kola' }, quantity: 1, unitPrice: '0', parentOrderItemId: 'x' },
      ],
    });
    expect(s.tableNumber).toBe('3');
    expect(s.lines).toEqual([{ productId: 'p1', name: 'Menü', unitPrice: 150, quantity: 1, notes: null, modifiers: [] }]);
  });

  it('finds only what was added to an order', () => {
    const prev = [{ productId: 'p1', name: 'A', unitPrice: 1, quantity: 1 }];
    const next = [
      { productId: 'p1', name: 'A', unitPrice: 1, quantity: 3 },
      { productId: 'p2', name: 'B', unitPrice: 1, quantity: 1 },
    ];
    expect(addedLines(prev, next).map((l) => [l.productId, l.quantity])).toEqual([['p1', 2], ['p2', 1]]);
    expect(addedLines(next, prev)).toEqual([]);
  });
});
