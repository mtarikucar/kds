import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fb?: string) => (typeof fb === 'string' ? key : key) }),
}));
vi.mock('./DepositSection', () => ({ default: () => null }));
vi.mock('./LoyaltySection', () => ({ default: () => null }));
vi.mock('../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `₺${n.toFixed(2)}`,
}));
vi.mock('../ui/Modal', () => ({
  default: ({ isOpen, children }: any) => (isOpen ? <div>{children}</div> : null),
}));
vi.mock('../ui/PhoneInput', () => ({ default: () => null }));
vi.mock('./AccountCustomerPicker', () => ({ default: () => null }));
vi.mock('./RoomGuestPicker', () => ({
  default: ({ onChange }: any) => (
    <button
      type="button"
      onClick={() => onChange({ reservationRef: '36129:55430289', roomNumber: '101', guestName: 'Eric Martin' })}
    >
      pick-101
    </button>
  ),
}));

import PaymentModal from './PaymentModal';

describe('PaymentModal — oda hesabı', () => {
  it('hides room charge when no hotel PMS is connected', () => {
    render(<PaymentModal isOpen onClose={() => {}} total={50} onConfirm={() => {}} />);
    expect(screen.queryByText('payment.methods.room')).toBeNull();
  });

  it('needs a guest, then sends the room target with the payment', async () => {
    const onConfirm = vi.fn();
    render(
      <PaymentModal isOpen onClose={() => {}} total={50} onConfirm={onConfirm} roomChargeEnabled />,
    );
    fireEvent.click(screen.getByText('payment.methods.room'));
    const confirm = screen.getByText('payment.confirmPayment').closest('button')!;
    await waitFor(() => expect(confirm).toBeDisabled());

    fireEvent.click(screen.getByText('pick-101'));
    await waitFor(() => expect(confirm).not.toBeDisabled());
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'ROOM',
          roomCharge: { reservationRef: '36129:55430289', roomNumber: '101', guestName: 'Eric Martin' },
        }),
      ),
    );
  });
});
