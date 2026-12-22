import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

/**
 * What the guest sees of their orders. Which lines a repeat puts back in the
 * cart, and at what price, is covered in features/qr-menu/orders.test.ts.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, fb?: string) => (typeof fb === 'string' ? fb : k),
  }),
}));

import OrdersContent from './OrdersContent';

// Mixed PAST order: one plain (campaign-charged) item + a combo stored as
// 0₺ parent with two money-carrying children.
const mixedOrder: any = {
  id: 'o-1',
  orderNumber: '1001',
  status: 'SERVED',
  createdAt: '2026-07-01T12:00:00.000Z',
  totalAmount: 145,
  orderItems: [
    {
      id: 'oi-plain',
      quantity: 2,
      unitPrice: 25, // CHARGED (campaign) price
      subtotal: 50,
      parentOrderItemId: null,
      notes: null,
      modifiers: [],
      product: { id: 'p-plain', name: 'Ayran', price: 40, productType: 'STANDARD' },
    },
    {
      id: 'oi-combo-parent',
      quantity: 1,
      unitPrice: 0,
      subtotal: 0,
      parentOrderItemId: null,
      notes: null,
      modifiers: [],
      product: { id: 'p-combo', name: 'Mega Menü', price: 95, productType: 'COMBO' },
    },
    {
      id: 'oi-child-1',
      quantity: 1,
      unitPrice: 60,
      subtotal: 60,
      parentOrderItemId: 'oi-combo-parent',
      notes: null,
      modifiers: [],
      product: { id: 'p-burger', name: 'Burger', price: 70, productType: 'STANDARD' },
    },
    {
      id: 'oi-child-2',
      quantity: 1,
      unitPrice: 35,
      subtotal: 35,
      parentOrderItemId: 'oi-combo-parent',
      notes: null,
      modifiers: [],
      product: { id: 'p-cola', name: 'Cola', price: 40, productType: 'STANDARD' },
    },
  ],
};

function renderOrders(orders: any[], tableId: string | null = null) {
  return render(
    <OrdersContent
      orders={orders}
      tableId={tableId}
      onCallWaiter={onCallWaiter}
      onRequestBill={onRequestBill}
      onBrowseMenu={vi.fn()}
      onReorder={onReorder}
      currency="TRY"
    />,
  );
}

const onCallWaiter = vi.fn();
const onRequestBill = vi.fn();
const onReorder = vi.fn();

/** The <button> wrapping a label (the label itself is a <span>). */
function buttonFor(label: string) {
  return screen.getByText(label).closest('button') as HTMLButtonElement;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('OrdersContent — past orders', () => {
  it('hands the whole order to the page to be repeated from the menu', () => {
    renderOrders([mixedOrder]);
    fireEvent.click(screen.getByText('Reorder'));
    expect(onReorder).toHaveBeenCalledWith(mixedOrder);
  });

  it('shows a combo once, with its money and its parts, not as a 0 line', () => {
    renderOrders([mixedOrder]);
    expect(screen.getByText('Mega Menü')).toBeInTheDocument();
    expect(screen.getByText(/Burger, Cola/)).toBeInTheDocument();
    expect(screen.queryByText(/^₺0,00$/)).toBeNull();
  });
});

describe('OrdersContent — table-scoped actions', () => {
  it('offers Call Waiter / Request Bill when the QR carried a table', () => {
    renderOrders([mixedOrder], 'tbl-3');
    expect(buttonFor('Call Waiter').disabled).toBe(false);
    expect(buttonFor('Request Bill').disabled).toBe(false);
    expect(
      screen.queryByText(
        'Scan the table QR code to call a waiter or request the bill.',
      ),
    ).toBeNull();
  });

  it('asks how the guest will pay before requesting the bill', () => {
    // CARD tells the waiter to bring the restaurant's own card terminal.
    renderOrders([mixedOrder], 'tbl-1');
    fireEvent.click(buttonFor('Request Bill'));
    expect(onRequestBill).not.toHaveBeenCalled();
    fireEvent.click(buttonFor('Card'));
    expect(onRequestBill).toHaveBeenCalledWith('CARD');
    expect(screen.queryByText('How will you pay?')).toBeNull();

    fireEvent.click(buttonFor('Request Bill'));
    fireEvent.click(buttonFor('Cash'));
    expect(onRequestBill).toHaveBeenLastCalledWith('CASH');
  });

  it('disables both, with a hint, when there is no table', () => {
    // Both endpoints refuse a tableless request ("ambiguous across
    // branches"), so the buttons were only ever a route to an error toast.
    renderOrders([mixedOrder], null);
    expect(buttonFor('Call Waiter').disabled).toBe(true);
    expect(buttonFor('Request Bill').disabled).toBe(true);
    fireEvent.click(buttonFor('Call Waiter'));
    fireEvent.click(buttonFor('Request Bill'));
    expect(onCallWaiter).not.toHaveBeenCalled();
    expect(onRequestBill).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        'Scan the table QR code to call a waiter or request the bill.',
      ),
    ).toBeInTheDocument();
  });
});
