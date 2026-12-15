import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const mutate = vi.fn();
let candidates: any[] | undefined = [];

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: any) => (o?.amount ? `${k}:${o.amount}` : k) }),
}));
vi.mock('../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `₺${n.toFixed(2)}`,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('../../features/reservations/reservationsApi', () => ({
  useDepositCandidates: () => ({ data: candidates }),
  useApplyReservationDeposit: () => ({ mutate, isPending: false }),
}));

import DepositSection from './DepositSection';

describe('DepositSection', () => {
  beforeEach(() => {
    mutate.mockReset();
  });

  it('renders nothing when no deposit is held', () => {
    candidates = [];
    const { container } = render(<DepositSection orderId="o1" onApplied={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('applies the chosen deposit and reports the result', () => {
    candidates = [
      {
        id: 'r1',
        reservationNumber: 'R-1',
        customerName: 'Ayşe',
        startTime: '19:30',
        depositAmount: '500.00',
        depositMethod: 'CASH',
        sameTable: true,
      },
    ];
    const onApplied = vi.fn();
    mutate.mockImplementation((_vars, opts) =>
      opts.onSuccess({ orderFullyPaid: false, appliedAmount: '500.00', leftoverToRefund: '0.00' }),
    );
    render(<DepositSection orderId="o1" onApplied={onApplied} />);
    expect(screen.getByText('Ayşe')).toBeTruthy();
    fireEvent.click(screen.getByTestId('use-deposit-r1'));
    expect(mutate.mock.calls[0][0]).toEqual({ orderId: 'o1', reservationId: 'r1' });
    expect(onApplied).toHaveBeenCalledWith(
      expect.objectContaining({ orderFullyPaid: false, appliedAmount: '500.00' }),
    );
  });
});
