import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const take = vi.fn();
let role = 'MANAGER';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `₺${n.toFixed(2)}`,
}));
vi.mock('../../store/authStore', () => ({
  useAuthStore: (sel: any) => sel({ user: { role } }),
}));
vi.mock('../../features/reservations/reservationsApi', () => ({
  useTakeReservationDeposit: () => ({ mutate: take, isPending: false }),
  useRefundReservationDeposit: () => ({ mutate: vi.fn(), isPending: false }),
  useForfeitReservationDeposit: () => ({ mutate: vi.fn(), isPending: false }),
}));

import ReservationDepositPanel from './ReservationDepositPanel';

const base: any = { id: 'r1', status: 'CONFIRMED', depositStatus: null };

describe('ReservationDepositPanel', () => {
  beforeEach(() => {
    take.mockReset();
    role = 'MANAGER';
  });

  it('lets a manager take a card deposit', () => {
    render(<ReservationDepositPanel reservation={base} onUpdated={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('deposit.amount'), { target: { value: '250,5' } });
    fireEvent.click(screen.getByText('deposit.method.CARD'));
    fireEvent.click(screen.getByTestId('take-deposit'));
    expect(take.mock.calls[0][0]).toEqual({ id: 'r1', amount: 250.5, method: 'CARD' });
  });

  it('shows a held deposit to a waiter without actions', () => {
    role = 'WAITER';
    render(
      <ReservationDepositPanel
        reservation={{ ...base, depositStatus: 'HELD', depositAmount: '300.00', depositMethod: 'CASH' }}
        onUpdated={vi.fn()}
      />,
    );
    expect(screen.getByText('deposit.status.HELD')).toBeTruthy();
    expect(screen.queryByText('deposit.refund')).toBeNull();
    expect(screen.queryByTestId('take-deposit')).toBeNull();
  });

  it('renders nothing for a waiter when there is no deposit', () => {
    role = 'WAITER';
    const { container } = render(<ReservationDepositPanel reservation={base} onUpdated={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });
});
