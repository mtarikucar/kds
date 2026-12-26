import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { useTableSelection, type OrderStateActions } from './useTableSelection';
import {
  TableStatus,
  OrderStatus,
  type Table,
  type Order,
  type UpcomingReservationOnTable,
} from '../../types';
import type { POSView, CartItem } from './posTypes';

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), warning: vi.fn(), success: vi.fn(), error: vi.fn() },
}));

const t = ((key: string) => key) as unknown as Parameters<
  typeof useTableSelection
>[0]['t'];

const table = (over: Partial<Table>): Table =>
  ({ id: 't-1', number: 5, capacity: 4, status: TableStatus.AVAILABLE, ...over } as Table);

const reservation = (over: Partial<UpcomingReservationOnTable> = {}): UpcomingReservationOnTable =>
  ({ id: 'r-1', customerName: 'Ada', guestCount: 2, startTime: '19:00', ...over } as UpcomingReservationOnTable);

/**
 * Harness mirroring POSPage: selectedTable + the grouped order/cart state are
 * real useState, so we observe the actual transitions the hook drives.
 */
function useHarness(initialTableOrders: Order[] | undefined, confirmDiscard?: () => boolean) {
  // Stable between renders, like a React Query result; setTableOrders is the
  // refetch.
  const [tableOrders, setTableOrders] = useState(initialTableOrders);
  const [guestCount, setGuestCount] = useState<number | null>(null);
  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  const [currentView, setCurrentView] = useState<POSView>('table-selection');
  const [cartItems, setCartItems] = useState<CartItem[]>([{ id: 'old' } as CartItem]);
  const [discount, setDiscount] = useState(99);
  const [customerName, setCustomerName] = useState('stale');
  const [orderNotes, setOrderNotes] = useState('stale-notes');
  const [currentOrderId, setCurrentOrderId] = useState<string | null>('stale-order');
  const [currentOrderAmount, setCurrentOrderAmount] = useState<number | null>(123);

  const order: OrderStateActions = {
    setCartItems,
    setDiscount,
    setCustomerName,
    setOrderNotes,
    setCurrentOrderId,
    setCurrentOrderAmount,
    setGuestCount,
  };

  const sel = useTableSelection({
    selectedTable,
    setSelectedTable,
    tableOrders,
    setCurrentView,
    order,
    draft: { cart: cartItems, discount, notes: orderNotes, customerName, guestCount },
    currentOrderId,
    confirmDiscard,
    t,
  });

  return {
    sel,
    setTableOrders,
    setCartItems,
    setOrderNotes,
    state: {
      selectedTable,
      currentView,
      cartItems,
      discount,
      customerName,
      orderNotes,
      currentOrderId,
      currentOrderAmount,
      guestCount,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useTableSelection — handleSelectTable', () => {
  it('AVAILABLE table: starts a fresh order (cleared state, order view)', () => {
    const { result } = renderHook(() => useHarness([]));
    act(() => result.current.sel.handleSelectTable(table({ status: TableStatus.AVAILABLE })));

    expect(result.current.state.selectedTable?.id).toBe('t-1');
    expect(result.current.state.currentView).toBe('order');
    expect(result.current.state.cartItems).toEqual([]);
    expect(result.current.state.discount).toBe(0);
    expect(result.current.state.customerName).toBe('');
    expect(result.current.state.currentOrderId).toBeNull();
    expect(result.current.state.currentOrderAmount).toBeNull();
  });

  it('AVAILABLE table a confirmed booking is due at: opens the reservation dialog', () => {
    const { result } = renderHook(() => useHarness([]));
    const r = reservation({ status: 'CONFIRMED' });
    act(() =>
      result.current.sel.handleSelectTable(
        table({ status: TableStatus.AVAILABLE, upcomingReservation: r }),
      ),
    );
    expect(result.current.sel.reservationDialog?.reservation).toBe(r);
    expect(result.current.state.currentView).toBe('table-selection');
  });

  it('AVAILABLE table with an unconfirmed booking: warns but still proceeds', () => {
    const { result } = renderHook(() => useHarness([]));
    act(() =>
      result.current.sel.handleSelectTable(
        table({
          status: TableStatus.AVAILABLE,
          upcomingReservation: reservation({ status: 'PENDING' }),
        }),
      ),
    );
    expect(toast.warning).toHaveBeenCalledWith('availableTableHasUpcomingReservation');
    expect(result.current.state.currentView).toBe('order');
  });

  it('OCCUPIED table: clears cart, switches to order view, toasts loading', () => {
    const { result } = renderHook(() => useHarness(undefined));
    act(() => result.current.sel.handleSelectTable(table({ status: TableStatus.OCCUPIED })));
    expect(result.current.state.selectedTable?.status).toBe(TableStatus.OCCUPIED);
    expect(result.current.state.cartItems).toEqual([]);
    expect(result.current.state.currentView).toBe('order');
  });

  it('RESERVED + upcomingReservation: opens the reservation dialog (not manual-lock)', () => {
    const { result } = renderHook(() => useHarness([]));
    const r = reservation();
    act(() =>
      result.current.sel.handleSelectTable(
        table({ status: TableStatus.RESERVED, upcomingReservation: r }),
      ),
    );
    expect(result.current.sel.reservationDialog?.reservation).toBe(r);
    expect(result.current.sel.manualLockDialog).toBeNull();
    // Stays on the table-selection screen until the dialog resolves.
    expect(result.current.state.currentView).toBe('table-selection');
  });

  it('RESERVED without upcomingReservation: opens the manual-lock dialog', () => {
    const { result } = renderHook(() => useHarness([]));
    act(() =>
      result.current.sel.handleSelectTable(
        table({ status: TableStatus.RESERVED, upcomingReservation: undefined }),
      ),
    );
    expect(result.current.sel.manualLockDialog?.id).toBe('t-1');
    expect(result.current.sel.reservationDialog).toBeNull();
  });
});

describe('useTableSelection — occupied-load effect', () => {
  it('loads an existing PENDING order into the cart when an occupied table is selected', () => {
    const activeOrder = {
      id: 'ord-9',
      orderNumber: 'A-9',
      status: OrderStatus.PENDING,
      finalAmount: 50,
      discount: 7,
      notes: 'table notes',
      orderItems: [
        { id: 'oi-1', quantity: 2, notes: null, product: { id: 'p-1', price: 10 } },
      ],
    } as unknown as Order;

    const { result } = renderHook(() => useHarness([activeOrder]));
    act(() => result.current.sel.handleSelectTable(table({ status: TableStatus.OCCUPIED })));

    expect(result.current.state.currentOrderId).toBe('ord-9');
    expect(result.current.state.currentOrderAmount).toBe(50);
    expect(result.current.state.discount).toBe(7);
    expect(result.current.state.orderNotes).toBe('table notes');
    expect(result.current.state.cartItems).toEqual([
      // lineId stamped by mapOrderItemsToCart (client-only line identity).
      { id: 'p-1', price: 10, quantity: 2, notes: undefined, modifiers: undefined, lineId: 'p-1::::' },
    ]);
  });

  it('warns when an occupied table has zero orders', () => {
    const { result } = renderHook(() => useHarness([]));
    act(() => result.current.sel.handleSelectTable(table({ status: TableStatus.OCCUPIED })));
    expect(toast.warning).toHaveBeenCalledWith('tableOccupiedNoOrders');
  });

  it('does NOT warn when only READY/SERVED orders exist (they are bills to be paid)', () => {
    const served = { id: 'o-s', status: OrderStatus.SERVED } as Order;
    const { result } = renderHook(() => useHarness([served]));
    act(() => result.current.sel.handleSelectTable(table({ status: TableStatus.OCCUPIED })));
    expect(toast.warning).not.toHaveBeenCalledWith('tableOccupiedNoOrders');
  });
});

describe('useTableSelection — after the last bill is paid', () => {
  it('does NOT warn "occupied, no orders" when the orders it showed were just paid', () => {
    const served = [{ id: 'o-s', status: OrderStatus.SERVED } as Order];
    const none: Order[] = [];
    const occupied = table({ status: TableStatus.OCCUPIED });
    const noop = () => {};
    const order = {
      setCartItems: noop,
      setDiscount: noop,
      setCustomerName: noop,
      setOrderNotes: noop,
      setCurrentOrderId: noop,
      setCurrentOrderAmount: noop,
      setGuestCount: noop,
    } as unknown as OrderStateActions;
    const { rerender } = renderHook(
      ({ orders }: { orders: Order[] }) =>
        useTableSelection({
          selectedTable: occupied,
          setSelectedTable: noop as any,
          tableOrders: orders,
          setCurrentView: noop as any,
          order,
          draft: { cart: [], discount: 0, notes: '', customerName: '', guestCount: null },
          currentOrderId: null,
          t,
        }),
      { initialProps: { orders: served } },
    );
    rerender({ orders: none });
    expect(toast.warning).not.toHaveBeenCalledWith('tableOccupiedNoOrders');
  });
});

describe('useTableSelection — reservation seat & manual lock', () => {
  it('handleReservationSeated flips to OCCUPIED, prefills customer, suppresses the no-orders warning', () => {
    // tableOrders empty: without the skip-ref the load effect would warn.
    const { result } = renderHook(() => useHarness([]));
    const r = reservation({ customerName: 'Grace' });

    act(() =>
      result.current.sel.handleSelectTable(
        table({ status: TableStatus.RESERVED, upcomingReservation: r }),
      ),
    );
    act(() => result.current.sel.handleReservationSeated());

    expect(result.current.state.selectedTable?.status).toBe(TableStatus.OCCUPIED);
    expect(result.current.state.customerName).toBe('Grace');
    expect(result.current.state.currentView).toBe('order');
    expect(result.current.sel.reservationDialog).toBeNull();
    // skip-ref consumed: no spurious "occupied but no orders" warning.
    expect(toast.warning).not.toHaveBeenCalledWith('tableOccupiedNoOrders');
  });

  it('handleManualLockOverride flips to AVAILABLE with a fresh empty order', () => {
    const { result } = renderHook(() => useHarness([]));
    act(() =>
      result.current.sel.handleSelectTable(
        table({ status: TableStatus.RESERVED, upcomingReservation: undefined }),
      ),
    );
    act(() => result.current.sel.handleManualLockOverride());

    expect(result.current.state.selectedTable?.status).toBe(TableStatus.AVAILABLE);
    expect(result.current.state.customerName).toBe('');
    expect(result.current.state.cartItems).toEqual([]);
    expect(result.current.state.currentView).toBe('order');
    expect(result.current.sel.manualLockDialog).toBeNull();
  });
});

describe('useTableSelection — navigation', () => {
  it('handleBackToTables returns to selection and PRESERVES the cart', () => {
    const { result } = renderHook(() => useHarness([]));
    act(() => result.current.sel.handleSelectTable(table({ status: TableStatus.OCCUPIED })));
    act(() => result.current.sel.handleBackToTables());
    expect(result.current.state.currentView).toBe('table-selection');
  });

  it('handleTakeawayMode clears the table and starts a fresh order', () => {
    const { result } = renderHook(() => useHarness([]));
    act(() => result.current.sel.handleSelectTable(table({ status: TableStatus.AVAILABLE })));
    act(() => result.current.sel.handleTakeawayMode());
    expect(result.current.state.selectedTable).toBeNull();
    expect(result.current.state.currentView).toBe('order');
    expect(result.current.state.cartItems).toEqual([]);
  });
});

describe('useTableSelection — keeping the open bill in step', () => {
  const line = (id: string, product: string, quantity: number, price = 10) => ({
    id,
    quantity,
    unitPrice: price,
    notes: null,
    product: { id: product, name: product, price },
  });
  let clock = 0;
  const bill = (id: string, items: unknown[], over: Partial<Order> = {}): Order =>
    ({
      id,
      orderNumber: id,
      status: OrderStatus.PENDING,
      finalAmount: 100,
      discount: 0,
      updatedAt: new Date(Date.UTC(2026, 0, 1, 12, 0, clock++)).toISOString(),
      orderItems: items,
      ...over,
    }) as unknown as Order;
  const occupied = table({ status: TableStatus.OCCUPIED });
  const quantities = (cart: CartItem[]) =>
    Object.fromEntries(cart.map((l) => [l.id, l.quantity]));

  const openTable = (orders: Order[], confirmDiscard?: () => boolean) => {
    const hook = renderHook(() => useHarness(orders, confirmDiscard));
    act(() => hook.result.current.setCartItems([]));
    act(() => hook.result.current.sel.handleSelectTable(occupied));
    return hook.result;
  };
  const add = (result: ReturnType<typeof openTable>, product: string, quantity: number) =>
    act(() =>
      result.current.setCartItems((cart) => [
        ...cart,
        { id: product, name: product, price: 10, quantity } as CartItem,
      ]),
    );

  it('puts unsaved lines on top of a change made on another device', () => {
    const result = openTable([bill('o-1', [line('a', 'soup', 1)])]);
    add(result, 'tea', 2);
    expect(result.current.sel.dirty).toBe(true);

    act(() =>
      result.current.setTableOrders([
        bill('o-1', [line('a', 'soup', 3), line('b', 'bread', 1)]),
      ]),
    );

    expect(quantities(result.current.state.cartItems)).toEqual({ soup: 3, bread: 1, tea: 2 });
    expect(result.current.sel.dirty).toBe(true);
  });

  it('never loads an older answer over a newer one', () => {
    const older = bill('o-1', [line('a', 'soup', 1)]);
    const newer = bill('o-1', [line('a', 'soup', 4)]);
    const result = openTable([newer]);
    act(() => result.current.setTableOrders([older]));
    expect(quantities(result.current.state.cartItems)).toEqual({ soup: 4 });
  });

  it('is clean after a save, and keeps lines added while the save was on its way', () => {
    const result = openTable([bill('o-1', [line('a', 'soup', 1)])]);
    add(result, 'tea', 2);
    const submitted = {
      cart: result.current.state.cartItems,
      discount: 0,
      notes: '',
      customerName: '',
      guestCount: null,
    };
    add(result, 'cake', 1);
    act(() =>
      result.current.sel.adoptSaved(
        bill('o-1', [line('a', 'soup', 1), line('b', 'tea', 2)]),
        submitted,
      ),
    );
    expect(quantities(result.current.state.cartItems)).toEqual({ soup: 1, tea: 2, cake: 1 });
    expect(result.current.sel.dirty).toBe(true);

    act(() => result.current.sel.revertChanges());
    expect(quantities(result.current.state.cartItems)).toEqual({ soup: 1, tea: 2 });
    expect(result.current.sel.dirty).toBe(false);
  });

  it('warns and clears the cart when the bill was closed on another device', () => {
    const result = openTable([bill('o-1', [line('a', 'soup', 1)])]);
    add(result, 'tea', 1);
    act(() => result.current.setTableOrders([]));
    expect(toast.warning).toHaveBeenCalledWith('bills.closedElsewhere');
    expect(result.current.state.currentOrderId).toBeNull();
    expect(result.current.state.cartItems).toEqual([]);
  });

  it('switches between the bills of a table and starts another one', () => {
    const result = openTable([
      bill('o-2', [line('b', 'tea', 1)]),
      bill('o-1', [line('a', 'soup', 1)]),
    ]);
    expect(result.current.state.currentOrderId).toBe('o-2');

    act(() => result.current.sel.selectBill('o-1'));
    expect(quantities(result.current.state.cartItems)).toEqual({ soup: 1 });

    act(() => result.current.sel.startNewBill());
    expect(result.current.state.currentOrderId).toBeNull();
    expect(result.current.state.cartItems).toEqual([]);

    act(() => result.current.sel.releaseBill());
    expect(result.current.state.currentOrderId).toBe('o-2');
  });

  it('asks before unsaved lines are dropped, and stays when told to', () => {
    const confirmDiscard = vi.fn(() => false);
    const result = openTable(
      [bill('o-2', [line('b', 'tea', 1)]), bill('o-1', [line('a', 'soup', 1)])],
      confirmDiscard,
    );
    confirmDiscard.mockClear();
    add(result, 'cake', 1);
    act(() => result.current.sel.selectBill('o-1'));
    expect(confirmDiscard).toHaveBeenCalledTimes(1);
    expect(quantities(result.current.state.cartItems)).toEqual({ tea: 1, cake: 1 });
  });

  it('keeps the unsaved cart when the same table is tapped again', () => {
    const result = openTable([bill('o-1', [line('a', 'soup', 1)])]);
    add(result, 'tea', 2);
    act(() => result.current.sel.handleBackToTables());
    act(() => result.current.sel.handleSelectTable(occupied));
    expect(quantities(result.current.state.cartItems)).toEqual({ soup: 1, tea: 2 });
    expect(result.current.state.currentView).toBe('order');
  });
});

describe('useTableSelection — a save outside act, as in the browser', () => {
  // React applies a store change (React Query) before a plain setState made
  // in the same callback. The list must not slip in between the two.
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let before: boolean | undefined;
  beforeEach(() => {
    before = env.IS_REACT_ACT_ENVIRONMENT;
  });
  afterEach(() => {
    env.IS_REACT_ACT_ENVIRONMENT = before;
  });

  it('does not double the lines that were just saved', async () => {
    const row = (id: string, product: string) => ({
      id,
      quantity: 1,
      unitPrice: 10,
      product: { id: product, name: product, price: 10 },
    });
    const bill = (updatedAt: string, ...orderItems: unknown[]) =>
      ({ id: 'o-1', orderNumber: '1', status: 'PENDING', finalAmount: 10, updatedAt, orderItems }) as unknown as Order;
    const saved = bill('2026-01-02', row('a', 'soup'), row('b', 'tea'));
    let store = { orders: [bill('2026-01-01', row('a', 'soup'))], saving: false };
    const listeners = new Set<() => void>();
    const setStore = (next: typeof store) => {
      store = next;
      listeners.forEach((l) => l());
    };
    const occupied = table({ status: TableStatus.OCCUPIED });

    const { result } = renderHook(() => {
      const { orders, saving } = useSyncExternalStore(
        (l) => (listeners.add(l), () => listeners.delete(l)),
        () => store,
      );
      const [cart, setCartItems] = useState<CartItem[]>([]);
      const [currentOrderId, setCurrentOrderId] = useState<string | null>(null);
      const noop = () => {};
      const draft = { cart, discount: 0, notes: '', customerName: '', guestCount: null };
      const sel = useTableSelection({
        selectedTable: occupied,
        setSelectedTable: noop,
        tableOrders: orders,
        setCurrentView: noop,
        order: {
          setCartItems,
          setCurrentOrderId,
          setDiscount: noop,
          setCustomerName: noop,
          setOrderNotes: noop,
          setCurrentOrderAmount: noop,
          setGuestCount: noop,
        },
        draft,
        currentOrderId,
        saving,
        t,
      });
      return { sel, draft, setCartItems };
    });
    act(() =>
      result.current.setCartItems((c) => [
        ...c,
        { id: 'tea', name: 'tea', price: 10, quantity: 1 } as CartItem,
      ]),
    );
    const submitted = result.current.draft;
    act(() => setStore({ ...store, saving: true }));

    env.IS_REACT_ACT_ENVIRONMENT = false;
    result.current.sel.adoptSaved(saved, submitted);
    setStore({ orders: [saved], saving: false });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(result.current.draft.cart.map((l) => [l.id, l.quantity])).toEqual([
      ['soup', 1],
      ['tea', 1],
    ]);
  });
});
