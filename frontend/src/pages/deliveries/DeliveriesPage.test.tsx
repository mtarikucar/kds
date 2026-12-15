import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import DeliveriesPage from './DeliveriesPage';
import { useAuthStore } from '../../store/authStore';

const act = vi.fn();
const pay = vi.fn();
const order = (over: Record<string, unknown> = {}) => ({
  id: 'o1',
  orderNumber: 'ORD-7',
  status: 'READY',
  source: null,
  customerName: 'Ayşe',
  customerPhone: '+905551112233',
  deliveryAddress: 'Atatürk Cd. 5',
  deliveryStatus: null,
  courierId: null,
  courier: null,
  courierAssignedAt: null,
  dispatchedAt: null,
  deliveredAt: null,
  finalAmount: 250,
  paidAmount: 0,
  remainingDue: 250,
  notes: null,
  createdAt: new Date().toISOString(),
  ...over,
});
let board: any[] = [];
let mine: any[] = [];

vi.mock('../../features/deliveries/deliveriesApi', () => ({
  useDeliveryBoard: () => ({ data: board, isLoading: false }),
  useMyDeliveries: () => ({ data: mine, isLoading: false }),
  useCouriers: () => ({ data: [{ id: 'c1', firstName: 'Ali', lastName: 'K', openRuns: 0 }] }),
  useCourierReport: () => ({ data: { couriers: [] } }),
  useDeliveryAction: () => ({ mutate: act, isPending: false }),
}));
vi.mock('../../features/orders/ordersApi', () => ({
  useCreatePayment: () => ({ mutate: pay, isPending: false }),
}));

describe('DeliveriesPage', () => {
  beforeEach(() => {
    act.mockReset();
    pay.mockReset();
  });

  it('staff assign a courier from the waiting column', () => {
    useAuthStore.setState({ user: { id: 'u1', role: 'WAITER' } as any });
    board = [order()];
    renderWithProviders(<DeliveriesPage />);
    expect(screen.getByText('#ORD-7')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'c1' } });
    expect(act).toHaveBeenCalledWith({ kind: 'assign', orderId: 'o1', courierId: 'c1' });
  });

  it('a delivered unpaid order can be settled in cash', () => {
    useAuthStore.setState({ user: { id: 'u1', role: 'MANAGER' } as any });
    board = [order({ courierId: 'c1', deliveryStatus: 'DELIVERED', status: 'SERVED' })];
    renderWithProviders(<DeliveriesPage />);
    fireEvent.click(screen.getByText(/courier.collectCash|Nakit tahsil|Collect cash/));
    expect(pay).toHaveBeenCalledWith({ orderId: 'o1', amount: 250, method: 'CASH' });
  });

  it('a courier sees only their runs and can mark one delivered', () => {
    useAuthStore.setState({ user: { id: 'c1', role: 'COURIER' } as any });
    mine = [order({ courierId: 'c1', deliveryStatus: 'ON_THE_WAY' })];
    renderWithProviders(<DeliveriesPage />);
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /courier.delivered|Teslim edildi|Delivered/ }));
    expect(act).toHaveBeenCalledWith({ kind: 'delivered', orderId: 'o1' });
  });
});
