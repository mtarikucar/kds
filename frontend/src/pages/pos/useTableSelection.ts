import { flushSync } from 'react-dom';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { toast } from 'sonner';
import type { TFunction } from 'i18next';
import {
  TableStatus,
  OrderStatus,
  type Table,
  type Order,
  type UpcomingReservationOnTable,
} from '../../types';
import type { POSView, CartItem } from './posTypes';
import { orderRemainingDue } from './posCart';
import {
  baseFromOrder,
  rebaseCart,
  rebaseDraft,
  sameDraft,
  type BillBase,
  type BillDraft,
} from './billSync';

/**
 * Order/cart fields that a table-selection action resets when starting a
 * fresh order (or that the occupied-load effect populates when continuing an
 * existing one). These live in POSPage; the hook receives the setters so it
 * can drive the same transitions it did inline.
 */
export interface OrderStateActions {
  setCartItems: Dispatch<SetStateAction<CartItem[]>>;
  setDiscount: Dispatch<SetStateAction<number>>;
  setCustomerName: Dispatch<SetStateAction<string>>;
  setOrderNotes: Dispatch<SetStateAction<string>>;
  setCurrentOrderId: Dispatch<SetStateAction<string | null>>;
  setCurrentOrderAmount: Dispatch<SetStateAction<number | null>>;
  setGuestCount: Dispatch<SetStateAction<number | null>>;
}

const EMPTY_DRAFT: BillDraft = {
  cart: [],
  discount: 0,
  notes: '',
  customerName: '',
  guestCount: null,
};

/** Which of the table's open bills to put on screen. */
type Wanted = { kind: 'auto' } | { kind: 'new' } | { kind: 'bill'; id: string };

const isOpenOrder = (o: Order) =>
  o.status !== OrderStatus.PAID && o.status !== OrderStatus.CANCELLED;

interface UseTableSelectionArgs {
  /**
   * `selectedTable` state stays in POSPage because `useOrders` reads it to
   * build its query (which then feeds `tableOrders` back into this hook) —
   * owning it here would create a hook-boundary data cycle. The hook drives
   * the same transitions via the passed setter.
   */
  selectedTable: Table | null;
  setSelectedTable: Dispatch<SetStateAction<Table | null>>;
  /** Active orders for the selected table (drives the occupied-load effect). */
  tableOrders: Order[] | undefined;
  setCurrentView: Dispatch<SetStateAction<POSView>>;
  order: OrderStateActions;
  /** What is on screen now, saved or not. */
  draft: BillDraft;
  currentOrderId: string | null;
  /** A save is on its way; its answer decides what is loaded next. */
  saving?: boolean;
  /** Maps the id of an order taken offline to its server id, once it has one. */
  resolveId?: (id: string) => string;
  /** A guest order of this table waits for approval: no bill yet is expected. */
  hasGuestOrder?: boolean;
  /** Asks the cashier before unsaved lines are dropped. */
  confirmDiscard?: () => boolean;
  t: TFunction;
}

interface UseTableSelectionResult {
  reservationDialog: { table: Table; reservation: UpcomingReservationOnTable } | null;
  setReservationDialog: Dispatch<
    SetStateAction<{ table: Table; reservation: UpcomingReservationOnTable } | null>
  >;
  manualLockDialog: Table | null;
  setManualLockDialog: Dispatch<SetStateAction<Table | null>>;
  handleSelectTable: (table: Table) => void;
  handleReservationSeated: () => void;
  handleManualLockOverride: () => void;
  handleBackToTables: () => void;
  handleTakeawayMode: (force?: boolean) => boolean;
  /** The saved bill the cart was loaded from. */
  base: BillBase | null;
  /** The cart differs from the saved bill. */
  dirty: boolean;
  /** Take in the server's answer to a save of `submitted`. */
  adoptSaved: (order: Order, submitted: BillDraft) => void;
  /** Drop the unsaved changes on the open bill. */
  revertChanges: () => void;
  selectBill: (orderId: string) => void;
  startNewBill: () => void;
  /** The bill on screen was settled or cancelled: show the next one, if any. */
  releaseBill: () => void;
}

/**
 * Which table and which bill are on screen, and keeping that bill in step with
 * the server.
 *
 *  - AVAILABLE: toast an upcoming-reservation warning (still proceeds), then
 *    start with an empty cart.
 *  - OCCUPIED: load the table's open bill: the newest one still with the
 *    kitchen, else the newest served one. The others are one tap away.
 *  - RESERVED: open the reservation dialog when auto-held, else the
 *    manual-lock dialog.
 *  - Tapping the table that is already open returns to it with the cart as it
 *    was left.
 *
 * A bill changed on another device is taken in at once. Unsaved lines are put
 * on top of the new state (see billSync), never dropped.
 */
export function useTableSelection({
  selectedTable,
  setSelectedTable,
  tableOrders,
  setCurrentView,
  order,
  draft,
  currentOrderId,
  saving = false,
  resolveId = (id) => id,
  hasGuestOrder = false,
  confirmDiscard = () => true,
  t,
}: UseTableSelectionArgs): UseTableSelectionResult {
  const [reservationDialog, setReservationDialog] = useState<{
    table: Table;
    reservation: UpcomingReservationOnTable;
  } | null>(null);

  const [manualLockDialog, setManualLockDialog] = useState<Table | null>(null);

  const [base, setBase] = useState<BillBase | null>(null);
  const [wanted, setWanted] = useState<Wanted>({ kind: 'auto' });

  // Id of the selected table once its orders have been seen. Paying the last
  // bill empties the list a moment before the table flips to AVAILABLE; that
  // is a settled table, not an "occupied with no orders" anomaly.
  const sawOrdersForTableRef = useRef<string | null>(null);
  // The open bill, once the server's list has shown it. Before that, "not in
  // the list" only means the list is older than the save.
  const seenBillRef = useRef<string | null>(null);

  const latest = useRef({ draft, currentOrderId, base, resolveId, hasGuestOrder });
  latest.current = { draft, currentOrderId, base, resolveId, hasGuestOrder };

  const {
    setCartItems,
    setDiscount,
    setCustomerName,
    setOrderNotes,
    setCurrentOrderId,
    setCurrentOrderAmount,
    setGuestCount,
  } = order;

  const show = useCallback(
    (next: BillDraft, orderId: string | null, amount: number | null) => {
      setCartItems(next.cart);
      setDiscount(next.discount);
      setCustomerName(next.customerName);
      setOrderNotes(next.notes);
      setGuestCount(next.guestCount);
      setCurrentOrderId(orderId);
      setCurrentOrderAmount(amount);
    },
    [
      setCartItems,
      setDiscount,
      setCustomerName,
      setOrderNotes,
      setGuestCount,
      setCurrentOrderId,
      setCurrentOrderAmount,
    ],
  );

  const reset = useCallback(
    (want: Wanted, next: BillDraft = EMPTY_DRAFT) => {
      seenBillRef.current = null;
      setBase(null);
      setWanted(want);
      show(next, null, null);
    },
    [show],
  );

  useEffect(() => {
    // The answer to a save carries the bill; loading the same bill from the
    // list first would put its lines on screen twice.
    if (saving || !tableOrders) return;
    const now = latest.current;
    if (!selectedTable && !currentOrderId) return;
    const open = tableOrders.filter(isOpenOrder);
    if (selectedTable && open.length > 0) sawOrdersForTableRef.current = selectedTable.id;

    let current = now.draft;
    let loaded = currentOrderId ? now.base : null;
    const id = currentOrderId ? now.resolveId(currentOrderId) : null;
    let bill = id ? open.find((o) => o.id === id) : undefined;

    if (id && !bill) {
      if (seenBillRef.current !== id) return;
      // Paid, cancelled or moved to another table meanwhile.
      if (loaded && !sameDraft(loaded, current)) toast.warning(t('bills.closedElsewhere'));
      current = EMPTY_DRAFT;
      loaded = null;
      reset({ kind: 'auto' });
    }
    if (!bill && selectedTable && wanted.kind !== 'new') {
      // The list comes newest first.
      bill =
        (wanted.kind === 'bill' ? open.find((o) => o.id === wanted.id) : undefined) ??
        open.find(
          (o) => o.status === OrderStatus.PENDING || o.status === OrderStatus.PREPARING,
        ) ??
        open[0];
      if (
        !bill &&
        !now.hasGuestOrder &&
        selectedTable.status === TableStatus.OCCUPIED &&
        sawOrdersForTableRef.current !== selectedTable.id
      ) {
        // Marked occupied but no orders at all — unusual.
        toast.warning(t('tableOccupiedNoOrders'));
      }
    }
    if (!bill) return;
    seenBillRef.current = bill.id;

    const next = baseFromOrder(bill);
    if (loaded && (loaded.version === next.version || next.updatedAt < loaded.updatedAt)) {
      if (currentOrderId !== bill.id) setCurrentOrderId(bill.id);
      return;
    }
    setBase(next);
    show(
      loaded
        ? sameDraft(loaded, current)
          ? next
          : rebaseDraft(loaded, current, next)
        : {
            ...next,
            // Lines tapped while the bill was still loading.
            cart: current.cart.length > 0 ? rebaseCart([], current.cart, next.cart) : next.cart,
            customerName: next.customerName || current.customerName,
          },
      bill.id,
      orderRemainingDue(bill),
    );
  }, [
    selectedTable,
    tableOrders,
    currentOrderId,
    wanted,
    saving,
    t,
    reset,
    show,
    setCurrentOrderId,
  ]);

  const dirty = !!currentOrderId && !!base && !sameDraft(base, draft);
  const hasUnsaved = dirty || (!currentOrderId && draft.cart.length > 0);

  const adoptSaved = (saved: Order, submitted: BillDraft) => {
    const now = latest.current;
    const offline = (saved as { isOffline?: boolean }).isOffline;
    const next: BillBase = offline
      ? {
          ...submitted,
          orderId: saved.id,
          rows: now.base?.rows,
          version: 'offline',
          updatedAt: now.base?.updatedAt ?? '',
        }
      : baseFromOrder(saved);
    // In one step: if `saving` ended on screen before the new base arrived, the
    // list would be put under the lines that were just saved, doubling them.
    flushSync(() => {
      setBase(next);
      // Lines added while the save was on its way stay, still unsaved.
      show(
        sameDraft(submitted, now.draft) ? next : rebaseDraft(submitted, now.draft, next),
        saved.id,
        orderRemainingDue(saved),
      );
    });
  };

  const revertChanges = () => {
    if (base && currentOrderId) {
      setCartItems(base.cart);
      setDiscount(base.discount);
      setCustomerName(base.customerName);
      setOrderNotes(base.notes);
      setGuestCount(base.guestCount);
    } else {
      setCartItems([]);
      setDiscount(0);
    }
  };

  const selectBill = (orderId: string) => {
    if (orderId === currentOrderId || (hasUnsaved && !confirmDiscard())) return;
    reset({ kind: 'bill', id: orderId });
  };

  const startNewBill = () => {
    if (hasUnsaved && !confirmDiscard()) return;
    reset({ kind: 'new' });
  };

  const releaseBill = () => reset({ kind: 'auto' });

  const handleSelectTable = (table: Table) => {
    if (
      hasUnsaved &&
      (table.status === TableStatus.AVAILABLE || table.status === TableStatus.OCCUPIED)
    ) {
      if (selectedTable?.id === table.id) {
        setSelectedTable(table);
        setCurrentView('order');
        return;
      }
      if (!confirmDiscard()) return;
    }
    if (table.status === TableStatus.AVAILABLE) {
      // A confirmed booking holds the table from here on, even if the floor
      // plan has not turned yet: the server takes no other party's order.
      const r = table.upcomingReservation;
      if (r?.status === 'CONFIRMED') {
        setReservationDialog({ table, reservation: r });
        return;
      }
      // One still waiting for a yes is only worth knowing about.
      if (r) {
        toast.warning(
          t('availableTableHasUpcomingReservation', {
            startTime: r.startTime,
            customerName: r.customerName,
            guestCount: r.guestCount,
          }),
        );
      }
      setSelectedTable(table);
      reset({ kind: 'auto' });
      setCurrentView('order');
    } else if (table.status === TableStatus.OCCUPIED) {
      setSelectedTable(table);
      // Start empty: the effect above loads the table's bill.
      reset({ kind: 'auto' });
      setCurrentView('order');
    } else {
      // RESERVED. Auto-held (upcomingReservation present) → reservation
      // dialog; manually RESERVED by admin → manual-lock override dialog.
      if (table.upcomingReservation) {
        setReservationDialog({ table, reservation: table.upcomingReservation });
      } else {
        setManualLockDialog(table);
      }
    }
  };

  const handleReservationSeated = useCallback(() => {
    const justSeated = reservationDialog;
    setReservationDialog(null);
    if (!justSeated) return;
    setSelectedTable({ ...justSeated.table, status: TableStatus.OCCUPIED });
    // A new bill in the guest's name; the table has none yet.
    reset({ kind: 'new' }, { ...EMPTY_DRAFT, customerName: justSeated.reservation.customerName });
    setCurrentView('order');
  }, [
    reservationDialog,
    reset,
    setSelectedTable,
    setCurrentView,
  ]);

  const handleManualLockOverride = useCallback(() => {
    const justUnlocked = manualLockDialog;
    setManualLockDialog(null);
    if (!justUnlocked) return;
    setSelectedTable({ ...justUnlocked, status: TableStatus.AVAILABLE });
    reset({ kind: 'auto' });
    setCurrentView('order');
  }, [
    manualLockDialog,
    reset,
    setSelectedTable,
    setCurrentView,
  ]);

  // Back to table selection — cart is preserved.
  const handleBackToTables = () => {
    setCurrentView('table-selection');
  };

  // Takeaway mode — no table needed, fresh order.
  const handleTakeawayMode = (force = false) => {
    if (!force && hasUnsaved && !confirmDiscard()) return false;
    setSelectedTable(null);
    reset({ kind: 'new' });
    setCurrentView('order');
    return true;
  };

  return {
    reservationDialog,
    setReservationDialog,
    manualLockDialog,
    setManualLockDialog,
    handleSelectTable,
    handleReservationSeated,
    handleManualLockOverride,
    handleBackToTables,
    handleTakeawayMode,
    base,
    dirty,
    adoptSaved,
    revertChanges,
    selectBill,
    startNewBill,
    releaseBill,
  };
}
