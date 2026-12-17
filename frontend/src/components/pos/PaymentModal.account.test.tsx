import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, fb?: any) => (typeof fb === 'string' ? fb : k) }),
}));
vi.mock('./DepositSection', () => ({ default: () => null }));
vi.mock('./LoyaltySection', () => ({ default: () => null }));
vi.mock('../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `${n} TL`,
}));
vi.mock('./RoomGuestPicker', () => ({ default: () => null }));
vi.mock('./AccountCustomerPicker', () => ({
  default: ({ onChange }: any) => (
    <button type="button" onClick={() => onChange({ id: 'cust-1', name: 'Ahmet' })}>
      pick-customer
    </button>
  ),
}));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PaymentModal from './PaymentModal';

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe('PaymentModal — veresiye', () => {
  it('needs a customer before an on-account payment can be confirmed', async () => {
    const onConfirm = vi.fn();
    wrap(<PaymentModal isOpen onClose={() => {}} total={150} onConfirm={onConfirm} />);

    fireEvent.click(screen.getByText('payment.methods.account'));
    const confirm = screen.getByText('payment.confirmPayment').closest('button')!;
    expect(confirm).toBeDisabled();

    fireEvent.click(screen.getByText('pick-customer'));
    await waitFor(() => expect(confirm).not.toBeDisabled());
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'ACCOUNT', customerId: 'cust-1' }),
      ),
    );
  });

  it('does not send a customerId with a cash payment', async () => {
    const onConfirm = vi.fn();
    wrap(<PaymentModal isOpen onClose={() => {}} total={150} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByText('payment.confirmPayment'));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ method: 'CASH', customerId: undefined });
  });
});
