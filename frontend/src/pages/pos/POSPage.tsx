import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { Bike } from 'lucide-react';
import WeighModal from '../../components/pos/WeighModal';
import MenuPanel from '../../components/pos/MenuPanel';
import TableBoard from '../../components/pos/TableBoard';
import PosTopBar from '../../components/pos/PosTopBar';
import PosMoreSheet from '../../components/pos/PosMoreSheet';
import BillPanel from '../../components/pos/BillPanel';
import BillMainButton, { type BillMainButtonProps } from '../../components/pos/BillMainButton';
import BillOpsSheet from '../../components/pos/BillOpsSheet';
import PaymentScreen, {
  type PayBill,
  type PaymentRequest,
} from '../../components/pos/PaymentScreen';
import DeliveryDetailsForm from '../../components/pos/DeliveryDetailsForm';
import ProductOptionsModal, { SelectedModifier } from '../../components/pos/ProductOptionsModal';
import PendingOrdersPanel from '../../components/pos/PendingOrdersPanel';
import StampCardTillButton, { StampCardTillDialog } from '../../components/stampCard/StampCardTillButton';
import WaiterRequestsPanel from '../../components/pos/WaiterRequestsPanel';
import BillRequestsPanel from '../../components/pos/BillRequestsPanel';
import { useCreateOrder, useUpdateOrder, useFireHeldItems, useOrder, useOrders, useCancelOrder, useCloseOrder, useTransferTableOrders, useGroupBillSummary, usePayByItems, useApproveOrder, useCompleteBillRequest, useCompleteWaiterRequest } from '../../features/orders/ordersApi';
import { PAYMENT_TOAST, useCreatePayment, usePendingOrders, useWaiterRequests, useBillRequests } from '../../features/orders/ordersApi';
import TransferTableModal from '../../components/pos/TransferTableModal';
import TableMergeModal from '../../components/pos/TableMergeModal';
import OpenBillsBar from '../../components/pos/OpenBillsBar';
import BillPaymentsModal from '../../components/pos/BillPaymentsModal';
import ReservationActionDialog from '../../components/pos/ReservationActionDialog';
import ManualLockDialog from '../../components/pos/ManualLockDialog';
import { useTables, useUpdateTableStatus, useMergeTables, useUnmergeTable, useUnmergeAll } from '../../features/tables/tablesApi';
import { useGetPosSettings } from '../../features/pos/posApi';
import { usePosSocket } from '../../features/pos/usePosSocket';
import { usePendingOrderAlarm } from '../../features/pos/pendingOrderAlarm';
import { Product, Table, TableStatus, OrderStatus, PaymentMethod, type Payment, type Order, type ComboSelectionInput, type OrderItem } from '../../types';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import LiveCorner from '../../features/floor-plan/components/LiveCorner';
import { collectAlerts, firstAlertByTable } from '../../features/floor-plan/venueAlerts';
import { useResponsive, BREAKPOINTS } from '../../hooks/useResponsive';
import { useHref, useOutletContext } from 'react-router-dom';
import type { ShellContext } from '../../components/layout/Layout';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { useCountryProfile } from '../../hooks/useCountryProfile';
import { useCustomerDisplayPublisher } from '../../features/customerDisplay/useCustomerDisplayPublisher';
import {
  CUSTOMER_DISPLAY_PATH,
  openCustomerDisplayWindow,
} from '../../features/customerDisplay/customerDisplayChannel';
import BankPaymentAlerts from '../../components/pos/BankPaymentAlerts';
import { useAuthStore } from '../../store/authStore';
import IncomingCallPopup from '../../components/pos/IncomingCallPopup';
import { useIncomingCalls } from '../../features/caller/useIncomingCalls';
import { linkCallToOrder, type IncomingCall } from '../../features/caller/callerApi';
import { HardwareService, isTauri } from '../../lib/tauri';
import { BrowserPrint } from '../../lib/browserPrint';
import { useUiStore } from '../../store/uiStore';
import {
  calculateSubtotal,
  canProceedToPayment as computeCanProceedToPayment,
  paymentBlockedReason as computePaymentBlockedReason,
  mergeCartItem,
  addWeighedLine,
  normalizeCartLines,
  orderPaidAmount,
  orderRemainingDue,
  getCartLineId,
  removeLine,
  setLineHold,
  setLineComplimentary,
  setLineNote,
  splitLine,
  updateLineQuantity,
  computeCartCharges,
} from './posCart';
import { useCartPersistence } from './useCartPersistence';
import { usePosTourSync } from './usePosTourSync';
import { runReceiptSideEffects } from './posReceipt';
import { buildBillSlip } from './billSlip';
import { nextBillAction, splitBill } from './billLines';
import { buildOrderData } from './buildOrderData';
import { buildOrderEdit, type BillDraft } from './billSync';
import { useAttemptKeys } from './attemptKeys';
import { isLocalId } from '../../lib/offline/localOrder';
import { useOutboxStore } from '../../lib/offline/outbox';
import { withWaitingWrites } from '../../features/offline/waitingOrders';
import { toLocalLines } from './toLocalLines';
import { useTableSelection } from './useTableSelection';
import { useTableLink } from './useTableLink';
import type { POSView, CartItem } from './posTypes';
import TerminalChargeModal from '../../components/pos/TerminalChargeModal';
import { useMealCards } from '../../hooks/useMealCards';
import { useHotelPmsStatus } from '../../features/hotelPms/hotelPmsApi';
import {
  useActiveTerminal,
  startTerminalCharge,
  pollTerminalCharge,
  cancelTerminalCharge,
  isTerminalDone,
  type TerminalChargeView,
} from '../../features/payment-terminal/paymentTerminalApi';

interface TerminalTarget {
  orderId: string;
  amount: number;
  paidInFull: boolean;
}

/** The table's number floats above it: both belong in the strip. */
const TABLE_INSET = { top: 90 };

const POSPage = () => {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();

  // View state: table-selection or order
  const [currentView, setCurrentView] = useState<POSView>('table-selection');
  const shell = useOutletContext<ShellContext | undefined>();

  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  // Cart persisted in localStorage so an accidental tab close / refresh
  // doesn't wipe an in-progress order. The per-user key shape
  // (`pos_cart::<tenantId>::<userId>`, v2.8.97), the 12h TTL, and the
  // legacy-key migration all live in useCartPersistence (unit-tested).
  // normalizeCartLines backfills lineId on carts persisted pre-line-identity.
  const { cartItems, setCartItems } = useCartPersistence<CartItem>(normalizeCartLines);
  const [discount, setDiscount] = useState(0);
  // Kuver: guests at the selected table (null = not entered).
  const [guestCount, setGuestCount] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  // Paket servis (phone/delivery order): no table, customer phone + address.
  const [deliveryMode, setDeliveryMode] = useState(false);
  const [deliveryPhone, setDeliveryPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [currentOrderId, setCurrentOrderId] = useState<string | null>(null);
  const [, setCurrentOrderAmount] = useState<number | null>(null);
  // The last answer to a save. Stands in for the bill until the lists have it,
  // and for as long as the POS is offline.
  const [savedOrder, setSavedOrder] = useState<Order | null>(null);
  // Set while the payment screen is open: the bill being paid.
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [payingAmount, setPayingAmount] = useState<number | null>(null);
  // Phone: the bill lies over the products.
  const [isBillOpen, setIsBillOpen] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isStampCardOpen, setIsStampCardOpen] = useState(false);
  const [isBillOpsOpen, setIsBillOpsOpen] = useState(false);
  const [isPendingOrdersPanelOpen, setIsPendingOrdersPanelOpen] = useState(false);
  const [isWaiterRequestsPanelOpen, setIsWaiterRequestsPanelOpen] = useState(false);
  const [isBillRequestsPanelOpen, setIsBillRequestsPanelOpen] = useState(false);
  const [isProductOptionsModalOpen, setIsProductOptionsModalOpen] = useState(false);
  const [productForOptions, setProductForOptions] = useState<Product | null>(null);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [isPaymentsModalOpen, setIsPaymentsModalOpen] = useState(false);
  // One key per attempt: trying a save or a payment again never doubles it.
  const attempts = useAttemptKeys();

  // Integrated card terminal: when this branch drives a terminal, a CARD
  // payment is charged on-device (the manual-card flow is untouched otherwise).
  // `terminalCharge` is the on-screen attempt — null when no charge is active.
  // It carries the original `target` so Retry can re-run and Cancel knows the
  // order. `chargeId` is set once the START has returned (needed for cancel).
  const { data: activeTerminal } = useActiveTerminal();
  const [terminalCharge, setTerminalCharge] = useState<{
    status: TerminalChargeView['status'];
    error: string | null;
    chargeId: string | null;
    target: TerminalTarget;
  } | null>(null);
  // The payment screen waits here until the terminal is done, retries included.
  const terminalSettled = useRef<((paid: boolean) => void) | null>(null);

  // Responsive hook. `width` lets us pick the POS split threshold independently
  // of the shared `isDesktop` (>=1024) flag: landscape tablets (>=768/md) now
  // get the side-by-side products+bill layout. On phones (<768) the bill
  // lies over the products. `width` may be undefined under the
  // POSPage unit test (which stubs useResponsive); we fall back to isDesktop.
  const { isDesktop, width } = useResponsive();
  const useSideBySideLayout =
    typeof width === 'number' ? width >= BREAKPOINTS.md : isDesktop;

  const roomForCorner = useMediaQuery(
    useSideBySideLayout ? '(min-height: 880px)' : '(min-height: 740px)',
  );

  // Socket.IO for real-time updates
  usePosSocket();

  // Fetch POS settings
  const { data: posSettings, isLoading: isLoadingPosSettings } = useGetPosSettings();
  const mealCards = useMealCards();

  // Fetch tables and notifications for table selection screen
  const { data: tables, isLoading: isLoadingTables, isFetching: isFetchingTables } = useTables();
  const { data: pendingOrders = [] } = usePendingOrders();
  // Zil: rings until every guest order waiting for approval is handled.
  usePendingOrderAlarm(pendingOrders.length);
  const { data: waiterRequests = [] } = useWaiterRequests();
  const { data: billRequests = [] } = useBillRequests();
  const calls = useMemo(
    () => firstAlertByTable(collectAlerts(pendingOrders, billRequests, waiterRequests)),
    [pendingOrders, billRequests, waiterRequests],
  );

  const signalsOf = useCallback(
    (tableId: string) => ({
      orders: pendingOrders.filter((o) => o.tableId === tableId).length,
      waiter: waiterRequests.filter((r) => r.tableId === tableId).length,
      bill: billRequests.filter((r) => r.tableId === tableId).length,
    }),
    [pendingOrders, waiterRequests, billRequests],
  );
  const { mutate: approveOrder, isPending: isApproving } = useApproveOrder();
  const { mutate: completeWaiterRequest } = useCompleteWaiterRequest();
  const { mutate: completeBillRequest } = useCompleteBillRequest();

  const { mutate: createOrder, isPending: isCreatingOrder } = useCreateOrder();
  const { mutate: updateOrder, isPending: isUpdatingOrder } = useUpdateOrder();
  const { mutate: fireHeldItems, isPending: isFiring } = useFireHeldItems();
  const { mutate: cancelOrder, isPending: isCancellingOrder } = useCancelOrder();
  const { mutate: closeOrder, isPending: isClosingOrder } = useCloseOrder();
  const { mutateAsync: createPayment } = useCreatePayment();
  const { mutateAsync: payByItems } = usePayByItems();
  const { data: hotelPmsStatus } = useHotelPmsStatus();
  const { mutate: updateTableStatus } = useUpdateTableStatus();
  const { mutate: transferTableOrders, isPending: isTransferring } = useTransferTableOrders();
  const { mutate: mergeTables, isPending: isMerging } = useMergeTables();
  const { mutate: unmergeTable, isPending: isUnmergingTable } = useUnmergeTable();
  const { mutate: unmergeAll, isPending: isUnmergingAll } = useUnmergeAll();

  // Determine if tableless mode is enabled
  const isTablelessMode = posSettings?.enableTablelessMode ?? false;
  const isTwoStepCheckout = posSettings?.enableTwoStepCheckout ?? false;

  // Auto-enable takeaway mode when tableless mode is active
  useEffect(() => {
    if (isTablelessMode) {
      setSelectedTable(null);
      setCurrentView('order');
    }
  }, [isTablelessMode]);

  // Onboarding tour preview: force into 'order' view (takeaway shape) while
  // tour steps targeting menu-panel/order-cart are active, then restore the
  // previous view. Logic lives in usePosTourSync.
  usePosTourSync(currentView, setCurrentView, setSelectedTable);

  // Fetch active orders for selected table (exclude pending approval, paid, and cancelled).
  // Always asked fresh when a table is opened: a cached bill may be minutes old.
  const { data: listedOrders, refetch: refetchOrders } = useOrders(
    {
      tableId: selectedTable?.id,
      status: [
        OrderStatus.PENDING,
        OrderStatus.PREPARING,
        OrderStatus.READY,
        OrderStatus.SERVED,
      ].join(','),
    },
    { enabled: !!selectedTable, staleTime: 0 },
  );
  // Takeaway: there is no table to list, so follow the one order.
  const resolveOrderId = useOutboxStore((s) => s.resolve);
  const serverOrderId = currentOrderId ? resolveOrderId(currentOrderId) : null;
  const { data: takeawayOrder, refetch: refetchTakeaway } = useOrder(
    !selectedTable && serverOrderId && !isLocalId(serverOrderId) ? serverOrderId : '',
  );
  // Edits and payments still waiting on this device are part of the bill.
  const outboxEntries = useOutboxStore((s) => s.entries);
  const localOrders = useOutboxStore((s) => s.localOrders);
  const tableOrders = useMemo(() => {
    const known = selectedTable ? listedOrders : takeawayOrder ? [takeawayOrder] : undefined;
    return withWaitingWrites(known, outboxEntries, localOrders, selectedTable?.id ?? null);
  }, [selectedTable, listedOrders, takeawayOrder, outboxEntries, localOrders]);
  const openOrders = useMemo(
    () =>
      (tableOrders ?? []).filter(
        (o) => o.status !== OrderStatus.PAID && o.status !== OrderStatus.CANCELLED,
      ),
    [tableOrders],
  );

  // When the selected table is part of a merged group, pull the
  // group's bills so all of them can be paid from here, not just those of
  // the table we clicked.
  // Hook fires only when groupId is non-null (handled by enabled:!!).
  const { data: groupSummary, refetch: refetchGroup } = useGroupBillSummary(selectedTable?.groupId ?? null);

  // Find the current order for payment eligibility check
  const currentOrder = useMemo(() => {
    if (!currentOrderId) return null;
    return (
      tableOrders?.find((o) => o.id === serverOrderId) ??
      (savedOrder?.id === currentOrderId ? savedOrder : null)
    );
  }, [currentOrderId, serverOrderId, tableOrders, savedOrder]);

  // Marş: the saved order's lines still waiting for the kitchen. The next
  // course to fire is the lowest one; a held line without a course fires
  // with everything (no course filter).
  const heldItems = useMemo(
    () =>
      ((currentOrder?.orderItems || currentOrder?.items || []) as OrderItem[]).filter(
        (it) => it.held && !it.parentOrderItemId,
      ),
    [currentOrder],
  );
  const nextCourseToFire = useMemo(() => {
    if (heldItems.length === 0 || heldItems.some((it) => !it.course)) return undefined;
    return Math.min(...heldItems.map((it) => it.course as number));
  }, [heldItems]);
  const heldCountToFire = nextCourseToFire
    ? heldItems.filter((it) => it.course === nextCourseToFire).length
    : heldItems.length;

  const handleFireHeld = () => {
    if (!currentOrderId) return;
    fireHeldItems({ id: currentOrderId, course: nextCourseToFire });
  };

  // The bills the payment screen can take money for, always at what the freshest
  // server row says is still owed: this table's, and the rest of a merged group.
  const payingId = payingOrderId ? resolveOrderId(payingOrderId) : null;
  const requireServed = !!posSettings?.requireServedForDineInPayment;
  const payBills = useMemo((): PayBill[] => {
    const shortNo = (no: string) => `#${no.replace(/^ORD-\d+-/, '')}`;
    const own = openOrders.filter(
      (o) =>
        o.id === payingId ||
        computeCanProceedToPayment({
          currentOrderId: o.id,
          currentOrder: o,
          requireServedForDineInPayment: requireServed,
        }),
    );
    // A bill just saved is not in the list yet.
    if (payingId && currentOrder?.id === payingId && !own.some((o) => o.id === payingId)) {
      own.push(currentOrder);
    }
    const ownBills = own.map((o) => ({
      id: o.id,
      label: shortNo(o.orderNumber),
      due: orderRemainingDue(o),
      lines: ((o.orderItems ?? o.items ?? []) as OrderItem[])
        .filter((i) => !i.parentOrderItemId)
        .map((i) => ({
          name: i.product?.name ?? '',
          quantity: i.quantity,
          total: Number(i.subtotal ?? 0),
        })),
    }));
    const groupBills = (groupSummary?.orders ?? [])
      .filter((o) => !openOrders.some((x) => x.id === o.id) && o.tableId !== selectedTable?.id)
      .map((o) => ({
        id: o.id,
        label: `${t('table')} ${groupSummary?.tables.find((tb) => tb.id === o.tableId)?.number ?? ''} ${shortNo(o.orderNumber)}`,
        due: Math.max(0, Math.round((Number(o.finalAmount) - Number(o.paidAmount)) * 100) / 100),
        lines: [],
      }));
    return [...ownBills, ...groupBills];
  }, [openOrders, payingId, currentOrder, requireServed, groupSummary, selectedTable?.id, t]);

  // Payment eligibility calculation for two-step checkout. The gate logic
  // (order-type + dine-in requireServed) is the pure computeCanProceedToPayment
  // in posCart.ts; kept inside a useMemo so referential identity is unchanged.
  const canProceedToPayment = useMemo(
    () =>
      computeCanProceedToPayment({
        currentOrderId,
        currentOrder,
        requireServedForDineInPayment: requireServed,
      }),
    [currentOrderId, currentOrder, requireServed],
  );

  // Reason why payment is blocked (for user feedback)
  const paymentBlockedReason = useMemo(
    () =>
      computePaymentBlockedReason({
        currentOrderId,
        currentOrder,
        requireServedForDineInPayment: requireServed,
      }),
    [currentOrderId, currentOrder, requireServed],
  );

  const draft: BillDraft = useMemo(
    () => ({ cart: cartItems, discount, notes: orderNotes, customerName, guestCount }),
    [cartItems, discount, orderNotes, customerName, guestCount],
  );

  // Table-selection / reservation-seat / manual-lock-override flow + the
  // occupied-table order-load effect. `selectedTable` state stays here (above,
  // feeding useOrders); the hook drives it via setSelectedTable. The grouped
  // `order` setters are the cart/order fields a selection action resets.
  const {
    reservationDialog,
    setReservationDialog,
    manualLockDialog,
    setManualLockDialog,
    handleSelectTable,
    handleReservationSeated,
    handleManualLockOverride,
    handleBackToTables,
    handleTakeawayMode,
    base: billBase,
    dirty: cartDirty,
    adoptSaved,
    revertChanges,
    selectBill,
    startNewBill,
    releaseBill,
  } = useTableSelection({
    selectedTable,
    setSelectedTable,
    tableOrders,
    setCurrentView,
    draft,
    currentOrderId,
    saving: isCreatingOrder || isUpdatingOrder,
    resolveId: resolveOrderId,
    confirmDiscard: () => window.confirm(t('bills.discardConfirm')),
    order: {
      setCartItems,
      setDiscount,
      setCustomerName,
      setOrderNotes,
      setCurrentOrderId,
      setCurrentOrderAmount,
      setGuestCount,
    },
    hasGuestOrder: !!selectedTable && signalsOf(selectedTable.id).orders > 0,
    t,
  });
  // `/pos?table=<id>`: the dashboard's map sends a tapped table here.
  useTableLink(tables, !isFetchingTables && !isLoadingPosSettings && !isTablelessMode, handleSelectTable);

  // Seating a table always leaves paket servis mode.
  useEffect(() => {
    if (selectedTable) setDeliveryMode(false);
  }, [selectedTable]);

  const handleStartDelivery = () => {
    if (!handleTakeawayMode()) return;
    setDeliveryPhone('');
    setDeliveryAddress('');
    setDeliveryMode(true);
  };

  // Caller ID: a ringing phone pops a card; "take delivery" starts a paket
  // servis order with the caller's number, name and saved address filled in,
  // and the order is linked back to the call once it is created.
  const { calls: incomingCalls, dismiss: dismissCall } = useIncomingCalls();
  const [callerEventForOrder, setCallerEventForOrder] = useState<string | null>(null);
  const handleTakeDeliveryFromCall = (call: IncomingCall) => {
    if (cartItems.length > 0 && !window.confirm(t('caller.replaceCart'))) return;
    handleTakeawayMode(true);
    setDeliveryMode(true);
    setDeliveryPhone(call.phone ?? '');
    setDeliveryAddress(call.customer?.address ?? '');
    if (call.customer?.name) setCustomerName(call.customer.name);
    setCallerEventForOrder(call.callerEventId);
    dismissCall(call.callId);
  };

  const [productToWeigh, setProductToWeigh] = useState<Product | null>(null);
  const handleWeighed = (product: Product, grams: number) => {
    setCartItems((prev) => addWeighedLine(prev, product, grams));
    setProductToWeigh(null);
  };

  const handleAddItem = (product: Product) => {
    // In tableless mode, table selection is optional
    if (!isTablelessMode && !selectedTable && !deliveryMode) {
      toast.error(t('selectTableFirst'));
      return;
    }

    // Tartılı satış: weigh first, then add as its own line.
    if (product.soldByWeight) {
      setProductToWeigh(product);
      return;
    }

    // Check if product has required modifiers
    const hasRequiredModifiers = product.modifierGroups?.some(
      group => group.isRequired || group.minSelections > 0
    );

    // A combo must open the options modal so the cashier picks each slot; a
    // blind add can't collect the required component selections.
    if (product.productType === 'COMBO' || hasRequiredModifiers) {
      // Open options modal for modifier / combo selection
      setProductForOptions(product);
      setIsProductOptionsModalOpen(true);
      return;
    }

    // No required modifiers - add directly to cart
    addItemToCart(product, 1, []);
  };

  const addItemToCart = (
    product: Product,
    quantity: number,
    modifiers: SelectedModifier[],
    comboSelections?: ComboSelectionInput[],
  ) => {
    // Dedup/merge rule (same product + same modifier set + same combo picks →
    // increment) lives in posCart.mergeCartItem (unit-tested).
    setCartItems((prev) =>
      mergeCartItem(prev, product, quantity, modifiers, comboSelections),
    );
  };

  const handleAddItemWithModifiers = (
    product: Product,
    quantity: number,
    modifiers: SelectedModifier[],
    comboSelections?: ComboSelectionInput[],
  ) => {
    addItemToCart(product, quantity, modifiers, comboSelections);
    setIsProductOptionsModalOpen(false);
    setProductForOptions(null);
  };

  // Line ops target lineId (product + modifiers + combo picks), NOT the bare
  // product id — two lines of the same product with different modifiers are
  // distinct bills, and a product-id match updated/removed every one of them.
  const handleUpdateQuantity = (lineId: string, quantity: number) => {
    if (quantity < 1) return;
    setCartItems((prev) => updateLineQuantity(prev, lineId, quantity));
  };

  const handleRemoveItem = (lineId: string) => {
    setCartItems((prev) => removeLine(prev, lineId));
  };

  // Marş / bekletme. A held line is saved with the order but kept off the
  // kitchen ticket until fired. New holds start in course 2 (mains after
  // the starters that go straight away); tapping the chip steps 2→5→2.
  // `savedUnits` of the line were saved before and stay as they are: only the
  // new part is held, given free or noted.
  const handleToggleHold = (lineId: string, savedUnits: number) => {
    setCartItems((prev) => {
      const line = prev.find((it) => getCartLineId(it) === lineId);
      return setLineHold(splitLine(prev, lineId, savedUnits), lineId, !line?.held, line?.held ? undefined : 2);
    });
  };

  // İkram: give a line free. The server checks the ITEM_COMP permission and
  // asks for a manager PIN + reason through the order-control dialog.
  const handleToggleComp = (lineId: string, savedUnits: number) => {
    setCartItems((prev) => {
      const line = prev.find((it) => getCartLineId(it) === lineId);
      if (!line || (line.comboSelections && line.comboSelections.length > 0)) return prev;
      return setLineComplimentary(splitLine(prev, lineId, savedUnits), lineId, !line.complimentary);
    });
  };

  const handleCycleCourse = (lineId: string, savedUnits: number) => {
    setCartItems((prev) => {
      const line = prev.find((it) => getCartLineId(it) === lineId);
      if (!line?.held) return prev;
      const next = !line.course || line.course >= 5 ? 2 : line.course + 1;
      return setLineHold(splitLine(prev, lineId, savedUnits), lineId, true, next);
    });
  };

  const handleNote = (lineId: string, note: string, savedUnits: number) =>
    setCartItems((prev) => setLineNote(splitLine(prev, lineId, savedUnits), lineId, note));

  // What is new on the bill, and how much of it goes to the kitchen on saving.
  const savedItems = currentOrderId ? (billBase?.cart ?? null) : null;
  const freshRows = useMemo(() => splitBill(savedItems, cartItems).fresh, [savedItems, cartItems]);
  const toKitchen = freshRows
    .filter((row) => !row.line.held)
    .reduce((sum, row) => sum + row.quantity, 0);
  const newQuantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const { line, quantity } of freshRows) map[line.id] = (map[line.id] ?? 0) + quantity;
    return map;
  }, [freshRows]);

  // On a saved bill only the unsaved changes go; the bill itself is cancelled
  // with its own button.
  const handleClearCart = revertChanges;

  // Offline POS: the cart as the cashier sees it, so an order that cannot
  // reach the server can still be shown, printed and replayed later.
  const withOfflineContext = <T extends object>(orderData: T) => ({
    ...orderData,
    offlineLines: toLocalLines(cartItems),
    offlineCart: cartItems,
    offlineCharges: cartCharges.cover + cartCharges.service,
    offlineTableNumber: selectedTable ? String(selectedTable.number) : null,
  });

  // Save the cart: a new bill, or an edit of the open one. `onSaved` runs with
  // the server's version of the bill.
  const saveBill = (onSaved?: (order: Order) => void) => {
    // In tableless mode, table is optional
    if (!isTablelessMode && !selectedTable && !deliveryMode) {
      toast.error(t('selectTable'));
      return;
    }

    if (cartItems.length === 0) {
      toast.error(t(currentOrderId ? 'bills.emptyUseCancel' : 'cartEmpty'));
      return;
    }

    if (deliveryMode && !deliveryAddress.trim()) {
      toast.error(t('deliveryOrders:courier.addressRequired'));
      return;
    }

    const submitted = draft;
    // deep-review FL3: never submit a discount larger than the live subtotal.
    const cappedDiscount = Math.max(0, Math.min(discount, calculateSubtotal(cartItems)));
    const fullOrder = (idempotencyKey: string) =>
      buildOrderData({
        isTablelessMode,
        selectedTable,
        customerName,
        orderNotes,
        discount: cappedDiscount,
        cartItems,
        guestCount,
        delivery: deliveryMode
          ? { phone: deliveryPhone.trim() || undefined, address: deliveryAddress.trim() }
          : undefined,
        generateId: () => idempotencyKey,
      });

    if (currentOrderId && serverOrderId) {
      const action = `update:${serverOrderId}`;
      const edit = (idempotencyKey: string) =>
        // An order still waiting on this device is sent whole when the
        // connection is back, with this edit in it.
        isLocalId(serverOrderId)
          ? fullOrder(idempotencyKey)
          : buildOrderEdit(
              billBase,
              { ...draft, discount: discount === billBase?.discount ? discount : cappedDiscount },
              idempotencyKey,
            );
      const data = edit(attempts.keyFor(action, edit('')));
      updateOrder(
        { id: currentOrderId, data: withOfflineContext(data) },
        {
          onSuccess: (order) => {
            attempts.done(action);
            setSavedOrder(order);
            adoptSaved(order, submitted);
            onSaved?.(order);
          },
          // Refused because the bill moved on: fetch it, the unsaved changes
          // are put on top of the new state.
          onError: () => void (selectedTable ? refetchOrders() : refetchTakeaway()),
        },
      );
      return;
    }

    createOrder(withOfflineContext(fullOrder(attempts.keyFor('create', fullOrder('')))), {
      onSuccess: (order) => {
        attempts.done('create');

        // Paket servis: the order now lives on the delivery board, so
        // clear the screen for the next phone order.
        if (deliveryMode) {
          if (callerEventForOrder) {
            void linkCallToOrder(callerEventForOrder, order.id);
            setCallerEventForOrder(null);
          }
          releaseBill();
          setDeliveryPhone('');
          setDeliveryAddress('');
          return;
        }

        setSavedOrder(order);
        adoptSaved(order, submitted);

        // Mark table as occupied after successful order creation (if table mode)
        if (selectedTable && selectedTable.status === TableStatus.AVAILABLE) {
          updateTableStatus({ id: selectedTable.id, status: TableStatus.OCCUPIED });
        }
        onSaved?.(order);
      },
    });
  };

  const handleCreateOrder = () => saveBill();

  // Money first asks for a saved bill: what is charged is always the amount
  // the server holds, never the cart's own sum.
  const handleCheckout = () => {
    // Paket servis is paid at the door; the button only saves the order.
    if (deliveryMode) return saveBill();
    if (currentOrderId && !cartDirty && currentOrder) {
      return openPayment(currentOrder);
    }
    saveBill((order) => openPayment(order));
  };

  // A bill that owes nothing (all ikram, full discount, everything paid by
  // item) has no payment to take; it is closed.
  const openPayment = (order: Order) => {
    if (orderRemainingDue(order) > 0) {
      setPayingOrderId(order.id);
    } else {
      handleCloseBill(order.id);
    }
  };

  const handleCloseBill = (orderId: string) => {
    if (isLocalId(orderId)) {
      toast.error(t('bills.needsConnection'));
      return;
    }
    closeOrder(orderId, { onSuccess: () => void settleBill(orderId) });
  };

  const handleCancelBill = () => {
    if (!serverOrderId) return;
    if (isLocalId(serverOrderId)) {
      toast.error(t('bills.needsConnection'));
      return;
    }
    if (currentOrder && orderPaidAmount(currentOrder) > 0) {
      toast.error(t('progressive.cannotCancelPartiallyPaid'));
      return;
    }
    // The server asks for the reason, which is the cashier's confirmation too.
    cancelOrder(serverOrderId, {
      onSuccess: async () => {
        await (selectedTable ? refetchOrders() : refetchTakeaway());
        leaveBill(serverOrderId);
      },
    });
  };

  // Splitting, moving and firing work on the saved bill.
  const whenSaved = (action: () => void) => () => {
    if (cartDirty) {
      toast.error(t('updateOrderBeforePayment'));
      return;
    }
    action();
  };

  // ── Integrated card terminal (charge BEFORE record) ───────────────────
  // On RECORDED the backend has ALREADY written the Payment via the money-safe
  // rail (PaymentsService.create), so we only finalize the UI here — mirroring
  // the manual flow's settleBill (refetch → re-check remaining → free table). DECLINED/ERROR/TIMEOUT keep the order open for retry.
  const startCardTerminalCharge = async (target: TerminalTarget) => {
    setTerminalCharge({ status: 'PENDING', error: null, chargeId: null, target });
    // Track the id locally too: the catch below must NOT lose it when a
    // mid-poll failure lands — an ERROR state without the id would make the
    // still-live PENDING charge uncancellable from the modal.
    let knownChargeId: string | null = null;
    try {
      let view = await startTerminalCharge(
        target.orderId,
        target.amount,
        crypto.randomUUID(),
      );
      knownChargeId = view.chargeId;
      // Surface the id as soon as START returns so Cancel can abort the
      // still-pending charge server-side (not just dismiss the modal).
      setTerminalCharge((prev) =>
        prev ? { ...prev, chargeId: view.chargeId } : prev,
      );
      // In-process providers (simulator) resolve on START; bridge providers
      // return PENDING — poll up to ~90s while the cashier taps the card.
      for (let i = 0; i < 45 && !isTerminalDone(view.status); i++) {
        await new Promise((r) => setTimeout(r, 2000));
        view = await pollTerminalCharge(target.orderId, view.chargeId);
      }
      if (view.status === 'RECORDED') {
        setTerminalCharge(null);
        await settleBill(target.orderId, { paidInFull: target.paidInFull });
        endTerminalPayment(true);
      } else if (view.status !== 'CANCELLED') {
        // Not approved/recorded — surface the bank reason; order stays open.
        // CANCELLED is skipped: the operator already dismissed the modal via
        // Cancel, so re-opening it to a cancelled state would just flicker.
        // If the loop exhausted while still PENDING (a bridge terminal that
        // never acked within ~90s), present it as TIMEOUT so the operator gets
        // Retry/Close instead of a frozen spinner. The order stays open and the
        // non-retryable command may still settle — the recovery sweep records
        // it if it ultimately APPROVED.
        const settled = isTerminalDone(view.status) ? view.status : 'TIMEOUT';
        setTerminalCharge({
          status: settled,
          error: view.error,
          chargeId: view.chargeId,
          target,
        });
      }
    } catch (e: any) {
      setTerminalCharge({
        status: 'ERROR',
        error: e?.response?.data?.message ?? t('orderPaymentFailed', 'Ödeme başarısız'),
        // Keep the id from the failed attempt: the charge may still be live
        // (PENDING) server-side, so Cancel must stay possible and Retry must
        // be able to abort it before opening a new one.
        chargeId: knownChargeId,
        target,
      });
    }
  };

  const endTerminalPayment = (paid: boolean) => {
    terminalSettled.current?.(paid);
    terminalSettled.current = null;
  };

  // Abort a still-pending charge (bridge terminals). The poll loop sees the
  // CANCELLED status on its next tick and stops; we also close the modal now.
  const handleTerminalCancel = async () => {
    if (terminalCharge?.chargeId) {
      try {
        await cancelTerminalCharge(terminalCharge.target.orderId, terminalCharge.chargeId);
      } catch {
        // Best-effort — if the cancel races a settle, the poll loop reflects it.
      }
    }
    setTerminalCharge(null);
    endTerminalPayment(false);
  };

  const handleTerminalRetry = async () => {
    if (!terminalCharge) return;
    const { chargeId, target } = terminalCharge;
    // Kill the previous attempt BEFORE starting a new charge — a retry runs
    // with a fresh idempotency key, so an un-cancelled prior charge could
    // settle alongside the new one and double-charge the card. The backend
    // START guard additionally 409s while a live charge exists for the order.
    if (chargeId) {
      try {
        await cancelTerminalCharge(target.orderId, chargeId);
      } catch {
        // Best-effort: proceed — the backend guard blocks a live duplicate,
        // but tell the operator the old attempt may still settle.
        toast.warning(
          t(
            'terminalCharge.retryCancelFailed',
            'Önceki çekim denemesi iptal edilemedi — yine de tamamlanırsa mutabakat ekranından çözümleyin.',
          ),
        );
      }
    }
    void startCardTerminalCharge(target);
  };

  const handleTerminalClose = () => {
    setTerminalCharge(null);
    endTerminalPayment(false);
  };

  // The bill is done with on this screen: show the table's next open bill, or
  // go back to the tables when there is none.
  const leaveBill = (orderId: string) => {
    const wasOnScreen = orderId === currentOrderId || orderId === serverOrderId;
    if (wasOnScreen) {
      setSavedOrder(null);
      releaseBill();
    }
    const rest = openOrders.filter((o) => o.id !== orderId);
    if (selectedTable && rest.length === 0 && (wasOnScreen || cartItems.length === 0)) {
      setSelectedTable(null);
      setCurrentView('table-selection');
    }
  };

  // What the server says is still owed on a bill; 0 once it is off the lists.
  // Null when the answer did not come.
  const refetchDue = async (orderId: string): Promise<number | null> => {
    const id = resolveOrderId(orderId);
    const [own, group] = await Promise.all([
      selectedTable
        ? refetchOrders()
        : refetchTakeaway().then((r) => ({ ...r, data: r.data ? [r.data] : [] })),
      selectedTable?.groupId ? refetchGroup() : null,
    ]);
    if (own.isError) return null;
    const mine = own.data?.find((o) => o.id === id);
    if (mine) return mine.status === OrderStatus.PAID ? 0 : orderRemainingDue(mine);
    const theirs = group?.data?.orders.find((o) => o.id === id);
    return theirs ? Math.max(0, Number(theirs.finalAmount) - Number(theirs.paidAmount)) : 0;
  };

  // After money was taken: stay for the rest, or be done with the bill. The
  // server frees the table when its last bill is paid; offline nothing tells it
  // to, so the POS queues that itself.
  const settleBill = async (
    orderId: string,
    { offline = false, paidInFull = true }: { offline?: boolean; paidInFull?: boolean } = {},
  ) => {
    if (offline) {
      if (selectedTable && openOrders.every((o) => o.id === orderId)) {
        updateTableStatus({ id: selectedTable.id, status: TableStatus.AVAILABLE });
      }
    } else {
      const due = await refetchDue(orderId);
      if (due === null && !paidInFull) return;
      if (due) {
        toast.success(t('bills.partPaid', { amount: formatPrice(due) }), { id: PAYMENT_TOAST });
        return;
      }
    }
    // The other tables of a merged group are usually paid in the same go.
    const next = payBills.find(
      (b) => b.id !== resolveOrderId(orderId) && b.due > 0 && !openOrders.some((o) => o.id === b.id),
    );
    if (next && payingOrderId) {
      if (orderId === currentOrderId || orderId === serverOrderId) {
        setSavedOrder(null);
        releaseBill();
      }
      setPayingOrderId(next.id);
    } else {
      closePayment();
      leaveBill(orderId);
      if (selectedTable && openOrders.every((o) => o.id === resolveOrderId(orderId))) {
        billRequests
          .filter((r) => r.tableId === selectedTable.id)
          .forEach((r) => completeBillRequest(r.id));
      }
    }
    toast.success(t('orderCompletedSuccess'), { id: PAYMENT_TOAST });
  };

  const closePayment = () => {
    setPayingOrderId(null);
    setPayingAmount(null);
  };

  // Everything on this table was paid while the payment screen was open.
  const handlePaymentBack = () => {
    closePayment();
    if (selectedTable && openOrders.length === 0 && cartItems.length === 0) {
      setSelectedTable(null);
      setCurrentView('table-selection');
    }
  };

  // Print, drawer: on the desktop app through the paired printer, in a browser
  // through its print dialog. The snapshot is persisted on the backend, so a
  // reprint matches the original even if the order is edited later. Side-effect
  // logic lives in posReceipt.runReceiptSideEffects (unit-tested).
  const printReceipt = (payment: Pick<Payment, 'receiptSnapshot'>, method: string) =>
    runReceiptSideEffects(payment, method, {
      isTauri,
      getPrinterId: () => useUiStore.getState().defaultReceiptPrinterId,
      hardware: HardwareService,
      toast,
      t,
      browserPrint: {
        enabled: () => useUiStore.getState().browserPrintReceipts,
        printReceipt: (r) =>
          BrowserPrint.printReceipt(r, useUiStore.getState().browserPaperWidth),
      },
    });

  const handlePay = async (request: PaymentRequest): Promise<boolean> => {
    const { orderId, method, items, ...rest } = request;
    const due = payBills.find((b) => b.id === orderId)?.due;
    if (due === undefined) return false;
    // Never more than what is owed, whatever the screen last showed.
    const amount = Math.min(request.amount, due);

    // Card + an active terminal → drive the terminal (charge before record).
    // Lines are recorded as lines, so their card payment is keyed in by hand.
    if (method === PaymentMethod.CARD && activeTerminal?.active && !items) {
      return new Promise<boolean>((resolve) => {
        terminalSettled.current = resolve;
        void startCardTerminalCharge({ orderId, amount, paidInFull: amount >= due });
      });
    }

    // Same idempotency rationale as createOrder: a double-tap, or trying again
    // after a lost answer, returns the existing payment instead of charging
    // twice.
    try {
      let payment: Payment;
      let paidInFull: boolean;
      if (items) {
        const action = `pay-items:${orderId}`;
        const body = {
          orderId,
          items,
          method,
          notes: rest.notes,
          transactionId: rest.transactionId,
          customerPhone: rest.customerPhone,
        };
        const result = await payByItems({ ...body, idempotencyKey: attempts.keyFor(action, body) });
        attempts.done(action);
        payment = result.payment;
        paidInFull = result.orderFullyPaid;
      } else {
        const action = `pay:${orderId}`;
        const body = { ...rest, orderId, amount, method };
        paidInFull = amount >= due;
        payment = await createPayment({
          ...body,
          partial: !paidInFull,
          idempotencyKey: attempts.keyFor(action, body),
        });
        attempts.done(action);
      }
      // The receipt lists the whole bill, so it is printed once, at the end.
      printReceipt(paidInFull ? payment : { receiptSnapshot: null }, method);
      await settleBill(orderId, {
        offline: !!(payment as { isOffline?: boolean }).isOffline,
        paidInFull,
      });
      if (paidInFull) publishPaid(amount);
      return true;
    } catch {
      // The mutation has told the cashier why; nothing was taken.
      return false;
    }
  };

  // A reservation deposit (kapora) or points were counted against the bill.
  const handleDepositApplied = async (paidInFull: boolean) => {
    if (payingOrderId) await settleBill(payingOrderId, { paidInFull });
  };

  const { currency } = useCountryProfile();
  const handlePrintBill = () => {
    if (!currentOrder) return;
    const slip = buildBillSlip(currentOrder, {
      restaurant: brandName ?? '',
      currency,
      tableNumber: selectedTable?.number,
    });
    const { defaultReceiptPrinterId, browserPaperWidth } = useUiStore.getState();
    if (isTauri() && !defaultReceiptPrinterId) {
      toast.error(t('reprint.noPrinter'));
      return;
    }
    const printed =
      isTauri() && defaultReceiptPrinterId
        ? HardwareService.printReceipt(defaultReceiptPrinterId, slip)
        : BrowserPrint.printReceipt(slip, browserPaperWidth);
    printed.catch((err) => {
      console.error('Bill print failed:', err);
      toast.error(t('screen.printFailed'));
    });
  };

  // Handle table transfer
  const handleTransferTable = () => {
    if (!selectedTable) return;
    setIsTransferModalOpen(true);
  };

  const handleTransferConfirm = (targetTableId: string) => {
    if (!selectedTable) return;

    transferTableOrders(
      {
        sourceTableId: selectedTable.id,
        targetTableId,
        allowMerge: true,
      },
      {
        onSuccess: () => {
          // Reset state after successful transfer
          setIsTransferModalOpen(false);
          setSelectedTable(null);
          setSavedOrder(null);
          releaseBill();
          // The transfer cleared the table context, so land back on
          // table-selection (mirrors handleBackToTables). Staying on
          // 'order' with no table flips the header to "Takeaway order"
          // while the no-table guard blocks Create — a dead end.
          // (Unreachable in tableless mode: transfers need a selected
          // table, which tableless never has.)
          setCurrentView('table-selection');
        },
      }
    );
  };

  // Handle table merge
  const handleMergeTables = (tableIds: string[]) => {
    mergeTables({ tableIds }, {
      onSuccess: () => setIsMergeModalOpen(false),
    });
  };

  const handleUnmergeTable = (tableId: string) => {
    unmergeTable({ tableId });
  };

  const handleUnmergeAll = (groupId: string) => {
    unmergeAll(groupId, {
      onSuccess: () => setIsMergeModalOpen(false),
    });
  };

  // Calculate totals (including modifier prices). Money math lives in
  // posCart.ts so it shares a single tested arithmetic surface with
  // cartStore.calculateItemTotal and can never drift.
  const subtotal = calculateSubtotal(cartItems);
  // deep-review FL3: re-clamp the stored discount to the LIVE subtotal at the
  // single source of truth. The discount input clamps on keystroke, but if the
  // cashier sets a discount then removes items (shrinking the subtotal below the
  // discount), the stored `discount` stays stale — producing a negative total in
  // the UI and an over-discount sent to the server. Deriving the effective
  // discount here keeps display, create, and checkout all consistent.
  const effectiveDiscount = Math.max(0, Math.min(discount, subtotal));
  const cartCharges = computeCartCharges({
    subtotal,
    discount: effectiveDiscount,
    guestCount,
    isDineIn: !!selectedTable,
    coverChargePerGuest: posSettings?.coverChargePerGuest,
    serviceChargePercent: posSettings?.serviceChargePercent,
  });
  const coverEnabled = Number(posSettings?.coverChargePerGuest ?? 0) > 0;
  const total = subtotal - effectiveDiscount + cartCharges.cover + cartCharges.service;
  const isBusy = isCreatingOrder || isUpdatingOrder || isCancellingOrder || isClosingOrder;

  // Customer-facing second screen: mirror the cart, the amount due while the
  // payment screen is open, and a thank-you once paid.
  const brandName = useAuthStore((st) => st.user?.tenantName ?? null);
  const customerDisplayHref = useHref(CUSTOMER_DISPLAY_PATH);
  const { publishPaid } = useCustomerDisplayPublisher({
    cartItems,
    subtotal,
    discount: effectiveDiscount,
    cover: cartCharges.cover,
    service: cartCharges.service,
    total,
    dueAmount: payingOrderId ? (payingAmount ?? payBills.find((b) => b.id === payingId)?.due ?? total) : null,
    brandName,
    format: formatPrice,
  });
  const canRefund = ['ADMIN', 'MANAGER'].includes(
    useAuthStore((st) => st.user?.role ?? ''),
  );

  const nothingDue = !!currentOrder && !cartDirty && orderRemainingDue(currentOrder) <= 0;
  const twoStep = isTwoStepCheckout || deliveryMode;
  const main: BillMainButtonProps = {
    action: nextBillAction({
      itemCount: cartItems.length,
      toKitchen,
      isSaved: !!currentOrderId,
      isDirty: cartDirty,
      isTwoStep: twoStep,
    }),
    toKitchen,
    nothingDue,
    payDisabled: isTwoStepCheckout && !canProceedToPayment,
    blockedReason: paymentBlockedReason,
    isBusy,
    onSave: handleCreateOrder,
    onPay: handleCheckout,
    // Not where the kitchen has to finish first, nor for a paket servis that is
    // paid at the door.
    onSaveAndPay: deliveryMode || (requireServed && selectedTable) ? undefined : handleCheckout,
    onSaveOnly: !twoStep && (!currentOrderId || cartDirty) ? handleCreateOrder : undefined,
  };
  const guests = selectedTable ? { count: guestCount, onChange: setGuestCount } : undefined;
  const guestOrders = selectedTable
    ? pendingOrders.filter((o) => o.tableId === selectedTable.id)
    : [];
  const requests = selectedTable
    ? [
        ...billRequests
          .filter((r) => r.tableId === selectedTable.id)
          .map((r) => ({ id: r.id, kind: 'bill' as const, onDone: () => completeBillRequest(r.id) })),
        ...waiterRequests
          .filter((r) => r.tableId === selectedTable.id)
          .map((r) => ({
            id: r.id,
            kind: 'waiter' as const,
            onDone: () => completeWaiterRequest(r.id),
          })),
      ]
    : [];
  const hasUnsaved = currentOrderId ? cartDirty : cartItems.length > 0;

  const billPanel = (onBack?: () => void) => (
    <BillPanel
      items={cartItems}
      savedItems={savedItems}
      discount={effectiveDiscount}
      charges={cartCharges}
      guests={coverEnabled ? guests : undefined}
      notes={orderNotes}
      customerName={deliveryMode ? undefined : customerName}
      paidAmount={cartDirty || !currentOrder ? 0 : orderPaidAmount(currentOrder)}
      amountDue={currentOrder && !cartDirty ? orderRemainingDue(currentOrder) : undefined}
      onRevert={hasUnsaved ? handleClearCart : undefined}
      revertLabel={t(currentOrderId ? 'bills.revert' : 'clearAll')}
      lines={{
        onUpdateQuantity: handleUpdateQuantity,
        onRemoveItem: handleRemoveItem,
        onToggleComp: handleToggleComp,
        onToggleHold: handleToggleHold,
        onCycleCourse: handleCycleCourse,
        onNote: handleNote,
      }}
      held={{
        count: heldCountToFire,
        onFire: handleFireHeld,
        busy: isFiring,
        disabled: cartDirty,
      }}
      guestOrders={guestOrders}
      onApprove={(id) => approveOrder(id)}
      onReject={(id) => {
        if (window.confirm(t('pendingOrders.confirmReject'))) cancelOrder(id);
      }}
      guestOrdersBusy={isApproving || isCancellingOrder}
      requests={requests}
      main={main}
      onPrint={currentOrder && !deliveryMode ? whenSaved(handlePrintBill) : undefined}
      onOperations={() => setIsBillOpsOpen(true)}
      onBack={onBack}
      topSlot={
        deliveryMode ? (
          <DeliveryDetailsForm
            phone={deliveryPhone}
            address={deliveryAddress}
            customerName={customerName}
            onPhoneChange={setDeliveryPhone}
            onAddressChange={setDeliveryAddress}
            onCustomerNameChange={setCustomerName}
          />
        ) : undefined
      }
    />
  );

  /** The table being served, alive, where the screen has room to spare for it. */
  const tableCorner = (scale: number, className: string) =>
    selectedTable && roomForCorner ? (
      <LiveCorner at={{ tableId: selectedTable.id }} scale={scale} inset={TABLE_INSET} alerts={calls} className={className} />
    ) : null;

  const onTables = currentView === 'table-selection' && !isTablelessMode;
  const isPaying = payingOrderId !== null;
  const place = selectedTable
    ? `${t('table')} ${selectedTable.number}`
    : deliveryMode
      ? t('deliveryOrders:courier.posTitle')
      : t('tableSelection.takeawayOrder');
  const openTableCount = (tables ?? []).filter((tb) => tb.status === TableStatus.OCCUPIED).length;
  const back = isPaying
    ? { label: t('screen.backToBill'), onClick: handlePaymentBack }
    : onTables || isTablelessMode
      ? undefined
      : {
          label: t('screen.tables'),
          onClick: () => {
            setIsBillOpen(false);
            handleBackToTables();
          },
        };

  return (
    // A column that fills the shell's content area exactly: the bar is a fixed
    // row and whichever screen is active takes the rest.
    <div className="flex h-full min-h-0 flex-col ground text-slate-900">
      <PosTopBar
        title={
          onTables ? t('screen.tables') : isPaying ? `${place} · ${t('screen.payment.title')}` : place
        }
        details={
          onTables
            ? t('screen.openTables', { n: openTableCount })
            : selectedTable
              ? [
                  tables?.find((tb) => tb.id === selectedTable.id)?.zone?.name,
                  guestCount ? t('screen.guests', { n: guestCount }) : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              : undefined
        }
        back={back}
        onOpenMenu={shell?.openMenu}
        waiting={{
          orders: pendingOrders.length,
          waiter: waiterRequests.length,
          bill: billRequests.length,
        }}
        onShowOrders={() => setIsPendingOrdersPanelOpen(true)}
        onShowWaiter={() => setIsWaiterRequestsPanelOpen(true)}
        onShowBills={() => setIsBillRequestsPanelOpen(true)}
        onMore={() => setIsMoreOpen(true)}
      >
        {isTablelessMode && !isPaying && (
          <button
            type="button"
            onClick={() => setDeliveryMode((v) => !v)}
            aria-pressed={deliveryMode}
            aria-label={t('deliveryOrders:courier.posTitle')}
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-btn px-3 font-medium text-slate-700 hover:bg-slate-100 aria-pressed:bg-primary-100 aria-pressed:text-primary-800"
          >
            <Bike className="h-5 w-5" aria-hidden />
            <span className="hidden sm:inline">{t('deliveryOrders:courier.posTitle')}</span>
          </button>
        )}
      </PosTopBar>

      {/* Masadan banka POS'u ile ödenip sonucu gelmeyenler */}
      <BankPaymentAlerts />

      {isPaying ? (
        <PaymentScreen
          bills={payBills}
          activeId={payingId!}
          onSelectBill={setPayingOrderId}
          onPay={handlePay}
          onCloseBill={handleCloseBill}
          closing={isClosingOrder}
          onDone={handlePaymentBack}
          onDepositApplied={(r) => void handleDepositApplied(r.orderFullyPaid)}
          onAmountChange={setPayingAmount}
          mealCards={mealCards}
          roomChargeEnabled={Boolean(hotelPmsStatus?.enabled)}
          terminalActive={!!activeTerminal?.active}
        />
      ) : onTables ? (
        <TableBoard
          tables={tables}
          isLoading={isLoadingTables}
          signalsOf={signalsOf}
          onSelect={handleSelectTable}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {selectedTable && openOrders.some((o) => o.id !== serverOrderId) && (
            <OpenBillsBar
              orders={openOrders}
              currentOrderId={serverOrderId}
              onSelect={selectBill}
              onNew={startNewBill}
            />
          )}
          {useSideBySideLayout ? (
            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_372px]">
              <div className="min-h-0" data-tour="menu-panel">
                <MenuPanel onAddItem={handleAddItem} newQuantities={newQuantities} />
              </div>
              <div className="flex min-h-0 flex-col overflow-hidden border-s border-slate-200 bg-white" data-tour="order-cart">
                {tableCorner(0.0115, 'h-40')}
                <div className="min-h-0 flex-1">{billPanel()}</div>
              </div>
            </div>
          ) : isBillOpen ? (
            <div className="min-h-0 flex-1" data-tour="order-cart">
              {billPanel(() => setIsBillOpen(false))}
            </div>
          ) : (
            <>
              {tableCorner(0.0135, 'h-36')}
              <div className="min-h-0 flex-1" data-tour="menu-panel">
                <MenuPanel onAddItem={handleAddItem} newQuantities={newQuantities} />
              </div>
              <div
                className="grid shrink-0 grid-cols-[1fr_1.4fr] gap-2 border-t border-slate-200 bg-white p-2.5"
                data-tour="order-cart"
              >
                <button
                  type="button"
                  data-testid="open-bill-panel"
                  onClick={() => setIsBillOpen(true)}
                  className="min-h-[50px] rounded-btn bg-slate-100 px-4 text-start leading-tight"
                >
                  <span className="block text-xs text-slate-600">
                    {t('screen.units', { n: cartItems.reduce((n, i) => n + i.quantity, 0) })}
                    {guestOrders.length + requests.length > 0 && (
                      <span className="ms-1.5 inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />
                    )}
                  </span>
                  <span className="font-semibold tabular-nums">{formatPrice(total)}</span>
                </button>
                <BillMainButton {...main} compact />
              </div>
            </>
          )}
        </div>
      )}

      <PosMoreSheet
        isOpen={isMoreOpen}
        onClose={() => setIsMoreOpen(false)}
        onPayments={canRefund ? () => setIsPaymentsModalOpen(true) : undefined}
        onDeliveryInbox={() => setIsPendingOrdersPanelOpen(true)}
        onStartDelivery={onTables ? handleStartDelivery : undefined}
        onCustomerDisplay={() => void openCustomerDisplayWindow(isTauri(), customerDisplayHref)}
        onOpenMenu={shell?.openMenu}
        stampCard={
          <StampCardTillButton
            onClick={() => {
              setIsMoreOpen(false);
              setIsStampCardOpen(true);
            }}
          />
        }
      />
      <StampCardTillDialog isOpen={isStampCardOpen} onClose={() => setIsStampCardOpen(false)} />

      <BillOpsSheet
        isOpen={isBillOpsOpen}
        onClose={() => setIsBillOpsOpen(false)}
        title={place}
        guests={guests}
        customerName={customerName}
        onCustomerName={setCustomerName}
        notes={orderNotes}
        onNotes={setOrderNotes}
        discount={effectiveDiscount}
        subtotal={subtotal}
        onDiscount={setDiscount}
        onTransfer={selectedTable && currentOrderId ? whenSaved(handleTransferTable) : undefined}
        onMerge={selectedTable ? () => setIsMergeModalOpen(true) : undefined}
        onNewBill={selectedTable && currentOrderId ? startNewBill : undefined}
        onCancelBill={currentOrderId ? handleCancelBill : undefined}
      />

      <IncomingCallPopup
        calls={incomingCalls}
        onTakeDelivery={handleTakeDeliveryFromCall}
        onDismiss={dismissCall}
      />

      {/* Integrated card-terminal status (only mounts when a charge is active) */}
      <TerminalChargeModal
        charge={terminalCharge}
        amount={terminalCharge?.target.amount ?? 0}
        onCancel={handleTerminalCancel}
        onRetry={handleTerminalRetry}
        onClose={handleTerminalClose}
      />

      <WeighModal
        product={productToWeigh}
        onClose={() => setProductToWeigh(null)}
        onConfirm={handleWeighed}
      />

      {/* Product Options Modal */}
      {productForOptions && (
        <ProductOptionsModal
          isOpen={isProductOptionsModalOpen}
          onClose={() => {
            setIsProductOptionsModalOpen(false);
            setProductForOptions(null);
          }}
          product={productForOptions}
          onAddToCart={handleAddItemWithModifiers}
        />
      )}

      {/* Notification Panels */}
      <PendingOrdersPanel
        isOpen={isPendingOrdersPanelOpen}
        onClose={() => setIsPendingOrdersPanelOpen(false)}
      />
      <WaiterRequestsPanel
        isOpen={isWaiterRequestsPanelOpen}
        onClose={() => setIsWaiterRequestsPanelOpen(false)}
      />
      <BillRequestsPanel
        isOpen={isBillRequestsPanelOpen}
        onClose={() => setIsBillRequestsPanelOpen(false)}
      />

      {/* Transfer Table Modal */}
      {selectedTable && (
        <TransferTableModal
          isOpen={isTransferModalOpen}
          onClose={() => setIsTransferModalOpen(false)}
          sourceTable={selectedTable}
          orderCount={openOrders.length}
          onConfirm={handleTransferConfirm}
          isLoading={isTransferring}
        />
      )}

      {/* Table Merge Modal */}
      <TableMergeModal
        isOpen={isMergeModalOpen}
        onClose={() => setIsMergeModalOpen(false)}
        currentTable={selectedTable}
        onMerge={handleMergeTables}
        onUnmerge={handleUnmergeTable}
        onUnmergeAll={handleUnmergeAll}
        // The modal's merge/unmerge/unmerge-all buttons share one disable —
        // gate it on ALL three mutations, not just merge, so a double-tap on
        // unmerge can't fire twice while its own request is in flight.
        isLoading={isMerging || isUnmergingTable || isUnmergingAll}
      />

      <BillPaymentsModal
        isOpen={isPaymentsModalOpen}
        onClose={() => setIsPaymentsModalOpen(false)}
        table={selectedTable}
        openOrders={openOrders}
      />

      {/* Reservation action dialog — opens when the waiter taps a
          RESERVED table that the scheduler auto-held for an upcoming
          reservation. Shows the booking details and offers a one-tap
          "Seat" that flips the table to OCCUPIED and lands us on the
          order screen. */}
      {reservationDialog && (
        <ReservationActionDialog
          isOpen
          onClose={() => setReservationDialog(null)}
          reservation={reservationDialog.reservation}
          tableNumber={reservationDialog.table.number}
          onSeated={handleReservationSeated}
        />
      )}

      {/* Manual-lock dialog — opens when the waiter taps a RESERVED
          table that is NOT auto-held for an upcoming reservation
          (admin marked it RESERVED with no booking row). Offers a
          one-tap override that flips the table to AVAILABLE and
          drops the waiter on the order screen. */}
      {manualLockDialog && (
        <ManualLockDialog
          isOpen
          onClose={() => setManualLockDialog(null)}
          tableId={manualLockDialog.id}
          tableNumber={manualLockDialog.number}
          onUnlocked={handleManualLockOverride}
        />
      )}
    </div>
  );
};

export default POSPage;
