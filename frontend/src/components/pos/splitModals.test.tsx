import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Order, PayableItemsSummary } from '../../types';

/** Splitting a bill: what is sent must add up to what is owed, to the kuruş. */

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('../../hooks/useFormatCurrency', () => ({
  useFormatCurrency: () => (n: number) => `₺${n.toFixed(2)}`,
}));
let bills: PayableItemsSummary[] = [];
const payByItems = vi.fn();
const closeOrder = vi.fn();
vi.mock('../../features/orders/ordersApi', () => ({
  usePayableBills: () => ({ bills, isReady: true, isFetching: false }),
  usePayableItems: (id: string | null) => ({
    data: bills.find((b) => b.orderId === id),
    isLoading: false,
    isFetching: false,
  }),
  usePayByItems: () => ({ mutateAsync: payByItems, isPending: false }),
  useCloseOrder: () => ({ mutate: closeOrder, isPending: false }),
}));

import BillSplitModal from './BillSplitModal';
import type { MealCard } from '../../lib/mealCards';
import ProgressiveSplitModal from './ProgressiveSplitModal';

const item = (id: string, remaining: string, over: object = {}) => ({
  orderItemId: id,
  productName: id,
  quantity: 1,
  paidQuantity: 0,
  remainingQuantity: 1,
  reservedQuantity: 0,
  unitPrice: remaining,
  unitTotal: remaining,
  itemTotal: remaining,
  remainingTotal: remaining,
  modifierLabels: [],
  ...over,
});
const bill = (orderId: string, remaining: string, items: unknown[], over: object = {}) =>
  ({
    orderId,
    orderStatus: 'SERVED',
    finalAmount: remaining,
    paidAmount: '0.00',
    remainingAmount: remaining,
    remainingQuantity: 1,
    items,
    ...over,
  }) as unknown as PayableItemsSummary;
const orders = (...ids: string[]) =>
  ids.map((id) => ({ id, orderNumber: id, status: 'SERVED' }) as Order);
const collect = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /collectAll/ }));
  });

beforeEach(() => {
  vi.clearAllMocks();
  payByItems.mockResolvedValue({});
});

describe('BillSplitModal', () => {
  const show = (list: Order[], onConfirm: any, mealCards: MealCard[] = []) => {
    const onDone = vi.fn();
    render(
      <BillSplitModal isOpen onClose={vi.fn()} orders={list} onConfirm={onConfirm} onDone={onDone} mealCards={mealCards} />,
    );
    return onDone;
  };

  it('splits what is still owed, with the odd kuruş on the last person', async () => {
    bills = [bill('o-1', '100.01', [item('a', '100.01')], { finalAmount: '150.00' })];
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onDone = show(orders('o-1'), onConfirm);
    await collect();
    const payments = onConfirm.mock.calls[0][2];
    expect(payments.map((p: any) => p.amount)).toEqual([50, 50.01]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('one person pays with a meal card, the other in cash', async () => {
    bills = [bill('o-1', '100.00', [item('a', '100.00')])];
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    show(orders('o-1'), onConfirm, ['MULTINET', 'SETCARD']);
    fireEvent.change(screen.getAllByLabelText('payment.mealCard.title')[1], {
      target: { value: 'SETCARD' },
    });
    await collect();
    expect(onConfirm.mock.calls[0][2].map((p: any) => p.method)).toEqual(['CASH', 'SETCARD']);
  });

  it('spreads equal shares over several bills without going over any of them', async () => {
    bills = [bill('o-1', '30.00', [item('a', '30.00')]), bill('o-2', '70.00', [item('b', '70.00')])];
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    show(orders('o-1', 'o-2'), onConfirm);
    await collect();
    expect(onConfirm.mock.calls.map(([id, , p]) => [id, p.map((x: any) => x.amount)])).toEqual([
      ['o-1', [30]],
      ['o-2', [20, 50]],
    ]);
  });

  it('carries on with the refused bill, never charging the first one again', async () => {
    bills = [bill('o-1', '30.00', [item('a', '30.00')]), bill('o-2', '70.00', [item('b', '70.00')])];
    const onConfirm = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('no'))
      .mockResolvedValue(undefined);
    const onDone = show(orders('o-1', 'o-2'), onConfirm);
    await collect();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await collect();
    expect(onConfirm.mock.calls.map(([id]) => id)).toEqual(['o-1', 'o-2', 'o-2']);
    expect(onConfirm.mock.calls[2][2]).toEqual(onConfirm.mock.calls[1][2]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('by items: every line must have a payer, and pays its discounted price', async () => {
    bills = [bill('o-1', '81.00', [item('a', '27.00'), item('b', '54.00')])];
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    show(orders('o-1'), onConfirm);
    fireEvent.click(screen.getByText('billSplit.byItems'));
    const button = screen.getByRole('button', { name: /collectAll/ });
    // The first person's list, then the second person's.
    fireEvent.click(screen.getAllByText('1x a')[0]);
    expect(button).toBeDisabled();
    fireEvent.click(screen.getAllByText('1x b')[1]);
    expect(button).toBeEnabled();
    await collect();
    expect(onConfirm.mock.calls[0][2]).toMatchObject([
      { amount: 27, orderItemIds: ['a'] },
      { amount: 54, orderItemIds: ['b'] },
    ]);
  });
});

describe('ProgressiveSplitModal', () => {
  const show = () => render(<ProgressiveSplitModal isOpen onClose={vi.fn()} orders={orders('o-1')} />);
  const pay = () =>
    act(async () => {
      fireEvent.click(screen.getByText('progressive.payAndContinue'));
    });

  it('shows the exact rest for the last units', () => {
    bills = [
      bill('o-1', '10.00', [
        item('tea', '6.67', { quantity: 3, paidQuantity: 1, remainingQuantity: 2, unitTotal: '3.33' }),
      ]),
    ];
    show();
    fireEvent.click(screen.getByLabelText('+ tea'));
    expect(screen.getByText('₺3.33')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('+ tea'));
    expect(screen.getByText('₺6.67')).toBeInTheDocument();
  });

  it('drops a pick that someone else paid meanwhile', async () => {
    bills = [bill('o-1', '20.00', [item('tea', '20.00', { remainingQuantity: 2, quantity: 2 })])];
    const view = show();
    fireEvent.click(screen.getByLabelText('+ tea'));
    fireEvent.click(screen.getByLabelText('+ tea'));
    bills = [
      bill('o-1', '10.00', [item('tea', '10.00', { quantity: 2, paidQuantity: 1 })]),
    ];
    view.rerender(<ProgressiveSplitModal isOpen onClose={vi.fn()} orders={orders('o-1')} />);
    await pay();
    expect(payByItems).toHaveBeenCalledWith(
      expect.objectContaining({ items: [{ orderItemId: 'tea', quantity: 1 }] }),
    );
  });

  it('tries a refused payment again under the same key', async () => {
    bills = [bill('o-1', '20.00', [item('tea', '20.00')])];
    payByItems.mockRejectedValueOnce(new Error('lost'));
    show();
    fireEvent.click(screen.getByLabelText('+ tea'));
    await pay();
    await pay();
    const [a, b] = payByItems.mock.calls.map(([v]) => v.idempotencyKey);
    expect(a).toBeTruthy();
    expect(b).toBe(a);
  });

  it('closes a bill that has nothing left to pay', () => {
    bills = [bill('o-1', '0.00', [item('tea', '0.00')])];
    show();
    fireEvent.click(screen.getByText('bills.close'));
    expect(closeOrder).toHaveBeenCalledWith('o-1');
  });

  it('needs to know which meal card before it takes the money', async () => {
    bills = [bill('o-1', '20.00', [item('tea', '20.00')])];
    render(
      <ProgressiveSplitModal
        isOpen
        onClose={vi.fn()}
        orders={orders('o-1')}
        mealCards={['MULTINET', 'SETCARD']}
      />,
    );
    fireEvent.click(screen.getByLabelText('+ tea'));
    fireEvent.click(screen.getByText('payment.mealCard.title'));
    expect(screen.getByText('progressive.payAndContinue').closest('button')).toBeDisabled();
    fireEvent.click(screen.getByText('Multinet'));
    await pay();
    expect(payByItems).toHaveBeenCalledWith(expect.objectContaining({ method: 'MULTINET' }));
  });
});
