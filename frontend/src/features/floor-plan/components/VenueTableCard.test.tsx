import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentStatus, TableStatus, type FloorPlanTable, type Order } from '../../../types';

let orders: Partial<Order>[] = [];
const action = vi.hoisted(() => () => ({ mutate: () => {}, isPending: false }));
vi.mock('../../orders/ordersApi', () => ({
  useOrders: () => ({ data: orders, isLoading: false }),
  useApproveOrder: action,
  useCompleteBillRequest: action,
  useCompleteWaiterRequest: action,
}));
vi.mock('../../tables/tablesApi', () => ({ useUpdateTableStatus: action }));
vi.mock('../../../hooks/useFormatCurrency', () => ({ useFormatCurrency: () => (n: number) => `₺${n.toFixed(2)}` }));

import VenueTableCard from './VenueTableCard';

const table = { id: '7', number: '7', capacity: 4, status: TableStatus.OCCUPIED, activeOrderCount: 2 } as FloorPlanTable;
const order = (id: string, finalAmount: number, paid: [number, PaymentStatus][] = []) => ({
  id, finalAmount, createdAt: new Date().toISOString(),
  orderItems: [{ id: `${id}-1`, quantity: 1, product: { name: 'Çay' } }],
  payments: paid.map(([amount, status]) => ({ amount, status })),
}) as unknown as Order;
const card = () => render(<MemoryRouter><VenueTableCard table={table} zoneName="Salon" alerts={[]} onClose={vi.fn()} /></MemoryRouter>);

describe('VenueTableCard', () => {
  beforeEach(() => {
    orders = [];
  });

  it('adds up the open orders of the table', () => {
    orders = [order('a', 1180), order('b', 60)];
    card();
    expect(screen.getByText('₺1240.00')).toBeInTheDocument();
    expect(screen.queryByText(/kalan|left to pay|panel\.left/i)).toBeNull();
  });

  it('says what is left once a part has been paid, as the till will', () => {
    orders = [order('a', 1180, [[500, PaymentStatus.COMPLETED], [300, PaymentStatus.REFUNDED]]), order('b', 60)];
    card();
    expect(screen.getByText('₺740.00')).toBeInTheDocument();
    expect(screen.getByText(/kalan|left to pay|panel\.left/i)).toBeInTheDocument();
  });
});
