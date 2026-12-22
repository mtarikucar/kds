import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, fb?: any) => (typeof fb === 'string' ? fb : k) }),
}));
vi.mock('./DepositSection', () => ({ default: () => null }));
vi.mock('./LoyaltySection', () => ({ default: () => null }));
vi.mock('./RoomGuestPicker', () => ({ default: () => null }));
vi.mock('./AccountCustomerPicker', () => ({ default: () => null }));
vi.mock('../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `${n} TL`,
}));

import PaymentModal from './PaymentModal';
import type { MealCard } from '../../lib/mealCards';

const client = new QueryClient();
const modal = (onConfirm: any, total = 150, mealCards: MealCard[] = ['MULTINET', 'SETCARD']) => (
  <QueryClientProvider client={client}>
    <PaymentModal isOpen onClose={() => {}} total={total} onConfirm={onConfirm} mealCards={mealCards} />
  </QueryClientProvider>
);
const tile = () => screen.getByText('payment.mealCard.title');
const confirm = () => screen.getByText('payment.confirmPayment').closest('button')!;
const amount = () => screen.getByPlaceholderText('150.00');

describe('PaymentModal — yemek kartı', () => {
  it('is not offered when the business takes no meal cards', () => {
    render(modal(vi.fn(), 150, []));
    expect(screen.queryByText('payment.mealCard.title')).not.toBeInTheDocument();
  });

  it('needs to know which card, then records the whole bill under it', async () => {
    const onConfirm = vi.fn();
    render(modal(onConfirm));
    fireEvent.click(tile());
    expect(confirm()).toBeDisabled();
    fireEvent.click(screen.getByText('Setcard'));
    await waitFor(() => expect(confirm()).not.toBeDisabled());
    fireEvent.click(confirm());
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ method: 'SETCARD', amount: 150 });
  });

  it('does not ask which card when there is only one', async () => {
    const onConfirm = vi.fn();
    render(modal(onConfirm, 150, ['EDENRED']));
    fireEvent.click(tile());
    await waitFor(() => expect(confirm()).not.toBeDisabled());
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(onConfirm.mock.calls[0]?.[0]).toMatchObject({ method: 'EDENRED', amount: 150 }),
    );
  });

  it('takes part of the bill, never more than it, and then starts afresh', async () => {
    const onConfirm = vi.fn();
    const { rerender } = render(modal(onConfirm));
    fireEvent.click(tile());
    fireEvent.click(screen.getByText('Multinet'));
    for (const bad of ['150,01', '0', 'abc', '1,234', '-5']) {
      fireEvent.change(amount(), { target: { value: bad } });
      expect(confirm()).toBeDisabled();
    }
    fireEvent.change(amount(), { target: { value: '60,50' } });
    expect(screen.getByRole('status')).toBeInTheDocument();
    fireEvent.click(confirm());
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ method: 'MULTINET', amount: 60.5 });

    // The bill came back with the rest: nothing is picked, so one more tap on
    // confirm takes no money.
    rerender(modal(onConfirm, 89.5));
    await waitFor(() => expect(screen.queryByText('Multinet')).not.toBeInTheDocument());
    expect(confirm()).toBeDisabled();
    fireEvent.click(screen.getByText('payment.methods.cash'));
    await waitFor(() => expect(confirm()).not.toBeDisabled());
    fireEvent.click(confirm());
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(2));
    expect(onConfirm.mock.calls[1][0]).toMatchObject({ method: 'CASH' });
    expect(onConfirm.mock.calls[1][0].amount).toBeUndefined();
  });
});
