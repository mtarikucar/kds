import WeighModal from '../../components/pos/WeighModal';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ShoppingBag, ArrowRight, Users, Clock, User, Receipt, LayoutGrid, Map as MapIcon, CalendarClock, Bike, Tv, Undo2 } from 'lucide-react';
import LiveFloorMap from '../../features/floor-plan/components/LiveFloorMap';
import MenuPanel from '../../components/pos/MenuPanel';
import OrderCart from '../../components/pos/OrderCart';
import DeliveryDetailsForm from '../../components/pos/DeliveryDetailsForm';
import PaymentModal from '../../components/pos/PaymentModal';
import ProductOptionsModal, { SelectedModifier } from '../../components/pos/ProductOptionsModal';
import StickyCartBar from '../../components/pos/StickyCartBar';
import CartDrawer from '../../components/pos/CartDrawer';
import DeliveryInboxButton from '../../components/pos/DeliveryInboxButton';
import NotificationBar from '../../components/pos/NotificationBar';
import AwaitingPaymentSection from '../../components/pos/AwaitingPaymentSection';
import PendingOrdersPanel from '../../components/pos/PendingOrdersPanel';
import StampCardTillButton from '../../components/stampCard/StampCardTillButton';
import WaiterRequestsPanel from '../../components/pos/WaiterRequestsPanel';
import BillRequestsPanel from '../../components/pos/BillRequestsPanel';
import { useCreateOrder, useUpdateOrder, useFireHeldItems, useOrder, useOrders, useCancelOrder, useCloseOrder, useTransferTableOrders, useSplitBill, useGroupBillSummary } from '../../features/orders/ordersApi';
import { useCreatePayment, usePendingOrders, useWaiterRequests, useBillRequests } from '../../features/orders/ordersApi';
import TransferTableModal from '../../components/pos/TransferTableModal';
import TableMergeModal from '../../components/pos/TableMergeModal';
import BillSplitModal from '../../components/pos/BillSplitModal';
import ProgressiveSplitModal from '../../components/pos/ProgressiveSplitModal';
import OpenBillsBar from '../../components/pos/OpenBillsBar';
import BillPaymentsModal from '../../components/pos/BillPaymentsModal';
import ReservationActionDialog from '../../components/pos/ReservationActionDialog';
import ManualLockDialog from '../../components/pos/ManualLockDialog';
import { useTables, useUpdateTableStatus, useMergeTables, useUnmergeTable, useUnmergeAll } from '../../features/tables/tablesApi';
import { useGetPosSettings } from '../../features/pos/posApi';
import { usePosSocket } from '../../features/pos/usePosSocket';
import { usePendingOrderAlarm } from '../../features/pos/pendingOrderAlarm';
import { Product, Table, TableStatus, OrderStatus, SplitType, SplitPaymentEntry, Payment, type Order, ComboSelectionInput, RoomChargeTarget, type OrderItem } from '../../types';
import { useResponsive, BREAKPOINTS } from '../../hooks/useResponsive';
import { useHref } from 'react-router-dom';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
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
import Spinner from '../../components/ui/Spinner';
import { HardwareService, isTauri } from '../../lib/tauri';
import { BrowserPrint } from '../../lib/browserPrint';
import { useUiStore } from '../../store/uiStore';
import {
  calculateSubtotal,
  canProceedToPayment as computeCanProceedToPayment,
  paymentBlockedReason as computePaymentBlockedReason,
  resolvePaymentTarget,
  mergeCartItem,
  addWeighedLine,
  normalizeCartLines,
  orderPaidAmount,
  orderRemainingDue,
  getCartLineId,
  removeLine,
  setLineHold,
  setLineComplimentary,
  stepProductLine,
  updateLineQuantity,
  computeCartCharges,
} from './posCart';
import { useCartPersistence } from './useCartPersistence';
import { usePosTourSync } from './usePosTourSync';
import { runReceiptSideEffects } from './posReceipt';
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

const POSPage = () => {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();

  // View state: table-selection or order
  const [currentView, setCurrentView] = useState<POSView>('table-selection');
  // Table-selection layout: classic grid, or the live 2D floor map.
  const [tableViewMode, setTableViewMode] = useState<'grid' | 'map'>('grid');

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
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isSettlingPart, setIsSettlingPart] = useState(false);
  const [currentOrderId, setCurrentOrderId] = useState<string | null>(null);
  const [currentOrderAmount, setCurrentOrderAmount] = useState<number | null>(null);
  // The last answer to a save. Stands in for the bill until the lists have it,
  // and for as long as the POS is offline.
  const [savedOrder, setSavedOrder] = useState<Order | null>(null);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [payingOrderAmount, setPayingOrderAmount] = useState<number | null>(null);
  const [isCartDrawerOpen, setIsCartDrawerOpen] = useState(false);
  const [isPendingOrdersPanelOpen, setIsPendingOrdersPanelOpen] = useState(false);
  const [isWaiterRequestsPanelOpen, setIsWaiterRequestsPanelOpen] = useState(false);
  const [isBillRequestsPanelOpen, setIsBillRequestsPanelOpen] = useState(false);
  const [isProductOptionsModalOpen, setIsProductOptionsModalOpen] = useState(false);
  const [productForOptions, setProductForOptions] = useState<Product | null>(null);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [isBillSplitModalOpen, setIsBillSplitModalOpen] = useState(false);
  const [isProgressiveModalOpen, setIsProgressiveModalOpen] = useState(false);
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
    target: { orderId: string; amount: number; wasExistingOrderPayment: boolean };
  } | null>(null);

  // Responsive hook. `width` lets us pick the POS split threshold independently
  // of the shared `isDesktop` (>=1024) flag: landscape tablets (>=768/md) now
  // get the side-by-side menu+cart layout instead of falling back to the mobile
  // drawer. Phones (<768) keep the drawer. `width` may be undefined under the
  // POSPage unit test (which stubs useResponsive); we fall back to isDesktop.
  const { isDesktop, width } = useResponsive();
  const useSideBySideLayout =
    typeof width === 'number' ? width >= BREAKPOINTS.md : isDesktop;

  // A device rotating/resizing from the drawer band (<md) into the
  // side-by-side band (>=md) would otherwise leave the cart drawer open WHILE
  // the side panel also renders the cart — two carts plus a stuck body
  // scroll-lock. Close the drawer whenever the side-by-side layout activates.
  useEffect(() => {
    if (useSideBySideLayout && isCartDrawerOpen) setIsCartDrawerOpen(false);
  }, [useSideBySideLayout, isCartDrawerOpen]);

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

  // Get notifications for a specific table
  const getTableNotifications = useCallback((tableId: string) => {
    const orders = pendingOrders.filter(order => order.tableId === tableId).length;
    const waiter = waiterRequests.filter(req => req.tableId === tableId).length;
    const bill = billRequests.filter(req => req.tableId === tableId).length;
    return { orders, waiter, bill };
  }, [pendingOrders, waiterRequests, billRequests]);

  const { mutate: createOrder, isPending: isCreatingOrder } = useCreateOrder();
  const { mutate: updateOrder, isPending: isUpdatingOrder } = useUpdateOrder();
  const { mutate: fireHeldItems, isPending: isFiring } = useFireHeldItems();
  const { mutate: cancelOrder, isPending: isCancellingOrder } = useCancelOrder();
  const { mutate: closeOrder, isPending: isClosingOrder } = useCloseOrder();
  const { mutate: createPayment, isPending: isCreatingPayment } = useCreatePayment();
  const { data: hotelPmsStatus } = useHotelPmsStatus();
  const { mutate: updateTableStatus } = useUpdateTableStatus();
  const { mutate: transferTableOrders, isPending: isTransferring } = useTransferTableOrders();
  const { mutate: mergeTables, isPending: isMerging } = useMergeTables();
  const { mutate: unmergeTable, isPending: isUnmergingTable } = useUnmergeTable();
  const { mutate: unmergeAll, isPending: isUnmergingAll } = useUnmergeAll();
  const { mutate: splitBill, isPending: isSplitting } = useSplitBill();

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

  // Other READY or SERVED bills of the table; the one in the cart is paid there.
  const readyOrServedOrders = openOrders.filter(
    (order) =>
      order.id !== serverOrderId &&
      (order.status === OrderStatus.SERVED || order.status === OrderStatus.READY),
  );

  // When the selected table is part of a merged group, pull the
  // group-wide order list so the progressive-payment tab strip can
  // surface every table's open orders, not just the one we clicked.
  // Hook fires only when groupId is non-null (handled by enabled:!!).
  const { data: groupSummary } = useGroupBillSummary(selectedTable?.groupId ?? null);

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

  // Live payable amounts. `currentOrderAmount`/`payingOrderAmount` are
  // snapshots captured when the order was created/loaded or when "collect
  // payment" was tapped; a socket-driven `tableOrders` refetch (another
  // cashier adding items, a QR top-up) never re-synced them, so the modal
  // could charge a stale-low total — the backend accepts any amount ≤
  // remaining and records a silent PARTIAL payment. Resolve against the
  // freshest server row at render, falling back to the snapshot only while
  // the live row isn't loaded. The live amount is the REMAINING due
  // (finalAmount − COMPLETED payments), not the gross total: after a
  // partial/progressive payment the backend rejects anything above the
  // remainder, so charging finalAmount would dead-end the settle-up.
  const liveCurrentOrderAmount = currentOrder
    ? orderRemainingDue(currentOrder)
    : currentOrderAmount;
  const livePayingOrderAmount = useMemo(() => {
    if (!payingOrderId) return payingOrderAmount;
    const live = tableOrders?.find((o) => o.id === payingOrderId);
    return live ? orderRemainingDue(live) : payingOrderAmount;
  }, [payingOrderId, payingOrderAmount, tableOrders]);

  // Payment eligibility calculation for two-step checkout. The gate logic
  // (order-type + dine-in requireServed) is the pure computeCanProceedToPayment
  // in posCart.ts; kept inside a useMemo so referential identity is unchanged.
  const canProceedToPayment = useMemo(
    () =>
      computeCanProceedToPayment({
        currentOrderId,
        currentOrder,
        requireServedForDineInPayment: !!posSettings?.requireServedForDineInPayment,
      }),
    [currentOrderId, currentOrder, posSettings?.requireServedForDineInPayment],
  );

  // Reason why payment is blocked (for user feedback)
  const paymentBlockedReason = useMemo(
    () =>
      computePaymentBlockedReason({
        currentOrderId,
        currentOrder,
        requireServedForDineInPayment: !!posSettings?.requireServedForDineInPayment,
      }),
    [currentOrderId, currentOrder, posSettings?.requireServedForDineInPayment],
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
  const handleToggleHold = (lineId: string) => {
    setCartItems((prev) => {
      const line = prev.find((it) => getCartLineId(it) === lineId);
      return setLineHold(prev, lineId, !line?.held, line?.held ? undefined : 2);
    });
  };

  // İkram: give a line free. The server checks the ITEM_COMP permission and
  // asks for a manager PIN + reason through the order-control dialog.
  const handleToggleComp = (lineId: string) => {
    setCartItems((prev) => {
      const line = prev.find((it) => getCartLineId(it) === lineId);
      if (!line || (line.comboSelections && line.comboSelections.length > 0)) return prev;
      return setLineComplimentary(prev, lineId, !line.complimentary);
    });
  };

  const handleCycleCourse = (lineId: string) => {
    setCartItems((prev) => {
      const line = prev.find((it) => getCartLineId(it) === lineId);
      if (!line?.held) return prev;
      const next = !line.course || line.course >= 5 ? 2 : line.course + 1;
      return setLineHold(prev, lineId, true, next);
    });
  };

  // In-cart quantity per product id (summed across lines) for the MenuPanel
  // card badges. Built from the live cart so the badge tracks adds/removes.
  const cartQuantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cartItems) {
      map[item.id] = (map[item.id] ?? 0) + item.quantity;
    }
    return map;
  }, [cartItems]);

  // Inline +/- from a MenuPanel card. Only wired for non-modifier items (the
  // panel hides the steppers for required-modifier products/combos), which
  // merge into a single plain line. stepProductLine resolves that ONE line
  // (never a sibling modifier line a reopened order may have added).
  const handleMenuIncrement = (productId: string) => {
    setCartItems((prev) => stepProductLine(prev, productId, 1));
  };

  const handleMenuDecrement = (productId: string) => {
    setCartItems((prev) => stepProductLine(prev, productId, -1));
  };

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
      setIsPaymentModalOpen(true);
    } else {
      handleCloseBill(order.id);
    }
  };

  const handleCloseBill = (orderId: string) => {
    if (isLocalId(orderId)) {
      toast.error(t('bills.needsConnection'));
      return;
    }
    closeOrder(orderId, { onSuccess: () => void completePaidOrder(orderId) });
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

  // Handle collecting payment from SERVED orders
  const handleCollectPayment = (orderId: string, amount: number) => {
    if (amount <= 0) {
      handleCloseBill(orderId);
      return;
    }
    setPayingOrderId(orderId);
    setPayingOrderAmount(amount);
    setIsPaymentModalOpen(true);
  };

  // ── Integrated card terminal (charge BEFORE record) ───────────────────
  // On RECORDED the backend has ALREADY written the Payment via the money-safe
  // rail (PaymentsService.create), so we only finalize the UI here — mirroring
  // the manual onSuccess table-release race guard (refetch → re-check remaining
  // → free table). DECLINED/ERROR/TIMEOUT keep the order open for retry.
  const startCardTerminalCharge = async (target: {
    orderId: string;
    amount: number;
    wasExistingOrderPayment: boolean;
  }) => {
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
        await completePaidOrder(target.orderId);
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

  const handleTerminalClose = () => setTerminalCharge(null);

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

  // After money was taken. The server frees the table when its last bill is
  // paid; offline nothing tells it to, so the POS queues that itself.
  const completePaidOrder = async (orderId: string, offline = false) => {
    setIsPaymentModalOpen(false);
    setPayingOrderId(null);
    setPayingOrderAmount(null);

    if (offline) {
      if (selectedTable && openOrders.every((o) => o.id === orderId)) {
        updateTableStatus({ id: selectedTable.id, status: TableStatus.AVAILABLE });
      }
    } else {
      const fresh = selectedTable
        ? (await refetchOrders()).data
        : [(await refetchTakeaway()).data].filter((o): o is Order => !!o);
      const still = fresh?.find((o) => o.id === resolveOrderId(orderId));
      if (still && still.status !== OrderStatus.PAID && orderRemainingDue(still) > 0) {
        toast.success(t('bills.partPaid', { amount: formatPrice(orderRemainingDue(still)) }));
        return;
      }
    }
    leaveBill(orderId);
    toast.success(t('orderCompletedSuccess'));
  };

  const handlePaymentConfirm = (data: { method: string; transactionId?: string; customerPhone?: string; customerId?: string; roomCharge?: RoomChargeTarget; amount?: number }) => {
    // Determine which order to pay: SERVED order (payingOrderId) or cart order
    // (currentOrderId). Returns null (and we bail) when nothing is chargeable.
    const target = resolvePaymentTarget({
      payingOrderId,
      payingOrderAmount: livePayingOrderAmount,
      currentOrderId,
      currentOrderAmount: liveCurrentOrderAmount,
    });
    if (!target) return;
    const orderIdToPay = target.orderId;
    // A meal card may cover only part of the bill, never more than it.
    const amountToPay = Math.min(data.amount ?? target.amount, target.amount);
    const partial = amountToPay < target.amount;

    // Card + an active terminal → drive the terminal (charge before record).
    // No active terminal → unchanged manual-card flow below (zero regression).
    if (data.method === 'CARD' && activeTerminal?.active) {
      void startCardTerminalCharge(target);
      return;
    }

    const action = `pay:${orderIdToPay}`;
    const request = {
      orderId: orderIdToPay,
      amount: amountToPay,
      method: data.method as any,
      transactionId: data.transactionId,
      customerPhone: data.customerPhone || undefined,
      customerId: data.method === 'ACCOUNT' ? data.customerId : undefined,
      ...(data.method === 'ROOM' && data.roomCharge ? { roomCharge: data.roomCharge } : {}),
    };
    createPayment(
      {
        ...request,
        partial,
        // Same idempotency rationale as createOrder: backend has a partial
        // unique index on (orderId, idempotencyKey) — a double-tap, or trying
        // again after a lost answer, returns the existing payment instead of
        // charging twice.
        idempotencyKey: attempts.keyFor(action, request),
      },
      {
        onSuccess: async (payment: Payment) => {
          attempts.done(action);
          if (partial) {
            // The window stays open for the rest. It must not take a second
            // payment while it still shows the old amount.
            setIsSettlingPart(true);
            try {
              await (selectedTable ? refetchOrders() : refetchTakeaway());
            } finally {
              setIsSettlingPart(false);
            }
            return;
          }
          // Auto-print on the desktop POS terminal. Gated on isTauri()
          // and a configured default printer; web users see no prints.
          // Failures are toasted with a one-tap Reprint action — the
          // snapshot is persisted on the backend so a manual reprint
          // never re-derives content (it matches the original
          // byte-for-byte even if the order is edited later). Side-effect
          // logic lives in posReceipt.runReceiptSideEffects (unit-tested).
          runReceiptSideEffects(payment, data.method, {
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

          await completePaidOrder(
            orderIdToPay,
            !!(payment as { isOffline?: boolean }).isOffline,
          );
          publishPaid(amountToPay);
        },
      }
    );
  };

  // A reservation deposit (kapora) was counted against the bill in the
  // payment modal. Fully covered → same close-out as a payment; otherwise the
  // refreshed order shows the smaller amount still due.
  const handleDepositApplied = async (res: { orderFullyPaid: boolean }) => {
    if (res.orderFullyPaid) {
      const orderId = payingOrderId ?? currentOrderId;
      if (orderId) await completePaidOrder(orderId);
    } else {
      await (selectedTable ? refetchOrders() : refetchTakeaway());
    }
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

  // One bill's part of a split. Resolves with whether that bill is now closed.
  const handleBillSplit = (orderId: string, splitType: SplitType, payments: SplitPaymentEntry[]) => {
    const action = `split:${orderId}`;
    return new Promise<void>((resolve, reject) => {
      splitBill(
        {
          orderId,
          splitType,
          payments,
          idempotencyKey: attempts.keyFor(action, { splitType, payments }),
        },
        {
          onSuccess: () => {
            attempts.done(action);
            resolve();
          },
          onError: (err) => reject(err),
        },
      );
    });
  };

  // Closing a payment window that settled the table leaves nothing to show.
  const afterSplit = async () => {
    const fresh = (await refetchOrders()).data ?? [];
    const newCart = !currentOrderId && cartItems.length > 0;
    if (selectedTable && fresh.length === 0 && !newCart) {
      setSavedOrder(null);
      releaseBill();
      setSelectedTable(null);
      setCurrentView('table-selection');
    }
  };

  // Calculate totals (including modifier prices). Money math lives in
  // posCart.ts so it shares a single tested arithmetic surface with
  // cartStore.calculateItemTotal and can never drift.
  const subtotal = calculateSubtotal(cartItems);
  // deep-review FL3: re-clamp the stored discount to the LIVE subtotal at the
  // single source of truth. The OrderCart input clamps on keystroke, but if the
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
  const hasCartItems = cartItems.length > 0;
  const isBusy = isCreatingOrder || isUpdatingOrder || isCancellingOrder || isClosingOrder;

  // Customer-facing second screen: mirror the cart, the amount due while the
  // payment modal is open, and a thank-you once paid.
  const brandName = useAuthStore((st) => st.user?.tenantName ?? null);
  const customerDisplayHref = useHref(CUSTOMER_DISPLAY_PATH);
  const { publishPaid } = useCustomerDisplayPublisher({
    cartItems,
    subtotal,
    discount: effectiveDiscount,
    cover: cartCharges.cover,
    service: cartCharges.service,
    total,
    dueAmount: isPaymentModalOpen
      ? (livePayingOrderAmount ?? liveCurrentOrderAmount ?? total)
      : null,
    brandName,
    format: formatPrice,
  });
  const canRefund = ['ADMIN', 'MANAGER'].includes(
    useAuthStore((st) => st.user?.role ?? ''),
  );
  const paymentsButton = canRefund && (
    <button
      type="button"
      onClick={() => setIsPaymentsModalOpen(true)}
      title={t('refund.open')}
      aria-label={t('refund.open')}
      data-testid="open-payments"
      className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
    >
      <Undo2 className="h-4 w-4" />
    </button>
  );
  const customerDisplayButton = (
    <button
      type="button"
      onClick={() => void openCustomerDisplayWindow(isTauri(), customerDisplayHref)}
      title={t('customerDisplay.open')}
      aria-label={t('customerDisplay.open')}
      data-testid="open-customer-display"
      className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
    >
      <Tv className="h-4 w-4" />
    </button>
  );

  // Table card status styles
  const getStatusStyles = (status: TableStatus) => {
    switch (status) {
      case TableStatus.AVAILABLE:
        return 'border-green-200 hover:border-green-300 hover:shadow-green-100/50';
      case TableStatus.OCCUPIED:
        return 'border-amber-200 hover:border-amber-300 hover:shadow-amber-100/50';
      case TableStatus.RESERVED:
        return 'border-slate-300 hover:border-slate-400';
      default:
        return 'border-slate-200';
    }
  };

  const getStatusBadgeStyles = (status: TableStatus) => {
    switch (status) {
      case TableStatus.AVAILABLE:
        return 'bg-green-100 text-green-700';
      case TableStatus.OCCUPIED:
        return 'bg-amber-100 text-amber-700';
      case TableStatus.RESERVED:
        return 'bg-slate-100 text-slate-600';
      default:
        return 'bg-slate-100 text-slate-600';
    }
  };

  return (
    // A column that fills the shell's content area exactly: the alert bar is
    // a fixed row and whichever screen is active takes the rest, so the POS
    // never needs to guess the viewport (it used to say calc(100vh-12rem),
    // which double-counted the header and ignored the banners entirely).
    <div className="flex h-full min-h-0 flex-col pb-20 md:pb-0">
      {/* Notification Bar */}
      <NotificationBar
        onShowPendingOrders={() => setIsPendingOrdersPanelOpen(true)}
        onShowWaiterRequests={() => setIsWaiterRequestsPanelOpen(true)}
        onShowBillRequests={() => setIsBillRequestsPanelOpen(true)}
      />

      {/* Masadan banka POS'u ile ödenip sonucu gelmeyenler */}
      <BankPaymentAlerts />

      {/* ========== STEP 1: TABLE SELECTION SCREEN ========== */}
      {currentView === 'table-selection' && !isTablelessMode && (
        <div className={`min-h-0 flex-1 flex flex-col ${tableViewMode === 'map' ? 'overflow-y-auto' : ''}`}>
          {/* Header */}
          <div className="mb-6 flex items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl md:text-3xl font-heading font-bold text-slate-900">
                {t('tableSelection.title')}
              </h1>
              <p className="text-sm md:text-base text-slate-500 mt-1">
                {t('tableSelection.description')}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleStartDelivery}
                className="flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:border-primary-300 hover:text-primary-700"
                data-testid="start-delivery-order"
              >
                <Bike className="w-4 h-4" />
                <span className="hidden sm:inline">{t('deliveryOrders:courier.posTitle')}</span>
              </button>
              {/* Persistent delivery-inbox opener — the NotificationBar hides
                  itself at 0 pending counts, but accepted delivery orders
                  (PREPARING/READY) still need a way into the panel. */}
              <DeliveryInboxButton onOpen={() => setIsPendingOrdersPanelOpen(true)} />
              <StampCardTillButton />
              {paymentsButton}
              {customerDisplayButton}
              {/* Grid / live-map view toggle */}
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setTableViewMode('grid')}
                  aria-pressed={tableViewMode === 'grid'}
                  aria-label={t('tableSelection.viewGrid', 'Izgara')}
                  className={`flex items-center justify-center w-10 h-9 rounded-md transition-colors ${tableViewMode === 'grid' ? 'bg-primary-50 text-primary-700' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setTableViewMode('map')}
                  aria-pressed={tableViewMode === 'map'}
                  aria-label={t('tableSelection.viewMap', 'Plan')}
                  className={`flex items-center justify-center w-10 h-9 rounded-md transition-colors ${tableViewMode === 'map' ? 'bg-primary-50 text-primary-700' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  <MapIcon className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Takeaway Hero Card (if tableless mode enabled) */}
          {isTablelessMode && (
            <button
              onClick={() => handleTakeawayMode()}
              className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-5 md:p-6 mb-6 shadow-lg hover:shadow-xl transition-all duration-300 text-left w-full"
            >
              <div className="absolute inset-0 bg-gradient-to-r from-primary-500/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              <div className="relative flex items-center gap-4">
                <div className="p-3 bg-white/10 rounded-xl backdrop-blur-sm">
                  <ShoppingBag className="h-7 w-7 md:h-8 md:w-8 text-white" />
                </div>
                <div className="flex-1">
                  <h2 className="text-lg md:text-xl font-bold text-white">
                    {t('tableSelection.takeawayOrder')}
                  </h2>
                  <p className="text-slate-400 text-sm">
                    {t('tableSelection.takeawayDescription')}
                  </p>
                </div>
                <ArrowRight className="h-5 w-5 text-slate-400 group-hover:text-white group-hover:translate-x-1 transition-all" />
              </div>
            </button>
          )}

          {/* Loading State */}
          {isLoadingTables && (
            <div className="flex-1 flex items-center justify-center">
              <Spinner />
            </div>
          )}

          {/* Tables Grid */}
          {!isLoadingTables && tables && tableViewMode === 'grid' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 md:gap-4 auto-rows-max overflow-auto pb-4" data-tour="table-grid">
              {tables.map((table) => {
                const notifications = getTableNotifications(table.id);
                const hasNotifications = notifications.orders > 0 || notifications.waiter > 0 || notifications.bill > 0;

                return (
                  <button
                    key={table.id}
                    onClick={() => handleSelectTable(table)}
                    className={`group relative flex flex-col p-4 md:p-5 bg-white rounded-xl border-2 transition-all duration-200 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 outline-none ${getStatusStyles(table.status)}`}
                  >
                    {/* Notification Badges - Top Right Corner */}
                    {hasNotifications && (
                      <div className="absolute -top-2 -right-2 flex gap-1">
                        {notifications.orders > 0 && (
                          <div className="bg-amber-500 text-white rounded-full h-6 w-6 flex items-center justify-center shadow-lg ring-2 ring-white">
                            <Clock className="h-3 w-3" />
                          </div>
                        )}
                        {notifications.waiter > 0 && (
                          <div className="bg-blue-500 text-white rounded-full h-6 w-6 flex items-center justify-center shadow-lg ring-2 ring-white">
                            <User className="h-3 w-3" />
                          </div>
                        )}
                        {notifications.bill > 0 && (
                          <div className="bg-purple-500 text-white rounded-full h-6 w-6 flex items-center justify-center shadow-lg ring-2 ring-white">
                            <Receipt className="h-3 w-3" />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Table Number & Status */}
                    <div className="flex items-start justify-between mb-3">
                      <span className="text-2xl md:text-3xl font-bold text-slate-900">
                        {table.number}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getStatusBadgeStyles(table.status)}`}>
                        {t(`tableGrid.status.${table.status}`)}
                      </span>
                    </div>

                    {/* Capacity */}
                    <div className="flex items-center gap-1.5 text-slate-500 text-sm">
                      <Users className="h-4 w-4" />
                      <span>{t('tableSelection.seats', { count: table.capacity })}</span>
                    </div>

                    {/* Upcoming reservation chip — warns the waiter this table
                        is booked soon even while it still reads AVAILABLE. */}
                    {table.upcomingReservation && (
                      <div className="mt-2">
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-xs font-semibold ring-1 ring-inset ring-amber-200/60"
                          title={t('tableGrid.upcomingReservationTitle', {
                            customerName: table.upcomingReservation.customerName,
                          })}
                          aria-label={t('tableGrid.upcomingReservationTitle', {
                            customerName: table.upcomingReservation.customerName,
                          })}
                        >
                          <CalendarClock className="h-3 w-3" />
                          {t('tableGrid.reservationChip', {
                            startTime: table.upcomingReservation.startTime,
                            guestCount: table.upcomingReservation.guestCount,
                          })}
                        </span>
                      </div>
                    )}

                    {/* Notification Details */}
                    {hasNotifications && (
                      <div className="mt-3 pt-3 border-t border-slate-100 space-y-1">
                        {notifications.orders > 0 && (
                          <div className="text-xs font-medium text-amber-600 flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {notifications.orders} {t('tableSelection.pendingOrders', { count: notifications.orders })}
                          </div>
                        )}
                        {notifications.waiter > 0 && (
                          <div className="text-xs font-medium text-blue-600 flex items-center gap-1">
                            <User className="h-3 w-3" />
                            {notifications.waiter} {t('tableSelection.waiterCalls', { count: notifications.waiter })}
                          </div>
                        )}
                        {notifications.bill > 0 && (
                          <div className="text-xs font-medium text-purple-600 flex items-center gap-1">
                            <Receipt className="h-3 w-3" />
                            {notifications.bill} {t('tableSelection.billRequests', { count: notifications.bill })}
                          </div>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Live 2D floor map — tap a table to start/resume its order. Looks
              up the full Table by id so handleSelectTable keeps every branch
              (reservation dialog, manual-lock, load-existing-order). */}
          {!isLoadingTables && tableViewMode === 'map' && (
            <div className="flex-1 min-h-[24rem] rounded-2xl border border-slate-200 overflow-hidden bg-white">
              <LiveFloorMap
                onTableClick={(fpt) => {
                  const full = tables?.find((tb) => tb.id === fpt.id);
                  if (full) handleSelectTable(full);
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* ========== STEP 2: ORDER SCREEN ========== */}
      {currentView === 'order' && (
        <div className="min-h-0 flex-1 flex flex-col">
          {/* Header with Back Button and Table Info */}
          <div className="flex items-center gap-4 mb-4 pb-4 border-b border-slate-200">
            {/* Back button - only show when tableless mode is NOT active */}
            {!isTablelessMode && (
              <button
                onClick={handleBackToTables}
                className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                aria-label={t('tableSelection.backToTables')}
              >
                <ArrowLeft className="h-5 w-5 text-slate-600" />
              </button>
            )}
            <div className="flex-1">
              <h1 className="text-xl md:text-2xl font-bold text-slate-900">
                {selectedTable ? (
                  <>
                    {t('table')} {selectedTable.number}
                  </>
                ) : deliveryMode ? (
                  t('deliveryOrders:courier.posTitle')
                ) : (
                  t('tableSelection.takeawayOrder')
                )}
              </h1>
              <p className="text-sm text-slate-500">
                {selectedTable ? (
                  <>
                    {t('tableSelection.seats', { count: selectedTable.capacity })} • {t(`tableGrid.status.${tables?.find((tb) => tb.id === selectedTable.id)?.status ?? selectedTable.status}`)}
                  </>
                ) : (
                  t('tableSelection.takeawayDescription')
                )}
              </p>
            </div>
            {/* Persistent delivery-inbox opener — mirrored from the
                table-selection header so it stays reachable mid-order and in
                tableless mode (where table-selection never renders). */}
            {!selectedTable && (
              <button
                type="button"
                onClick={() => setDeliveryMode((v) => !v)}
                aria-pressed={deliveryMode}
                className={`flex items-center gap-1.5 h-9 px-3 rounded-lg border text-sm font-medium ${deliveryMode ? 'border-primary-300 bg-primary-50 text-primary-700' : 'border-slate-200 bg-white text-slate-700'}`}
              >
                <Bike className="w-4 h-4" />
                <span className="hidden sm:inline">{t('deliveryOrders:courier.posTitle')}</span>
              </button>
            )}
            <DeliveryInboxButton onOpen={() => setIsPendingOrdersPanelOpen(true)} />
            <StampCardTillButton />
            {paymentsButton}
            {customerDisplayButton}
            {/* Cart pill for mobile (only when the side cart is hidden). Now
                surfaces the running TOTAL alongside the count so the cashier
                can glance the bill without opening the drawer. */}
            {!useSideBySideLayout && hasCartItems && (
              <button
                onClick={() => setIsCartDrawerOpen(true)}
                className="flex items-center gap-2 pl-3 pr-4 py-2.5 bg-primary-600 text-white rounded-xl shadow-sm active:scale-95 transition-transform"
                aria-label={t('cart.yourOrder')}
              >
                <span className="relative">
                  <ShoppingBag className="h-5 w-5" />
                  <span className="absolute -top-2 -right-2 bg-white text-primary-700 text-[10px] font-bold rounded-full h-4 min-w-[1rem] px-1 flex items-center justify-center">
                    {cartItems.length}
                  </span>
                </span>
                <span className="font-bold tabular-nums">{formatPrice(total)}</span>
              </button>
            )}
          </div>

          {selectedTable && openOrders.length > 0 && (
            <OpenBillsBar
              orders={openOrders}
              currentOrderId={serverOrderId}
              onSelect={selectBill}
              onNew={startNewBill}
            />
          )}

          {/* Awaiting Payment Section - READY or SERVED orders that need payment */}
          {selectedTable && readyOrServedOrders.length > 0 && (
            <AwaitingPaymentSection
              orders={readyOrServedOrders}
              onCollectPayment={handleCollectPayment}
            />
          )}

          {/* DESKTOP + LANDSCAPE TABLET (>=768): 2/3 Menu + 1/3 Cart Layout */}
          {useSideBySideLayout && (
            <div className="flex-1 grid grid-cols-3 gap-4 lg:gap-6 min-h-0">
              {/* Menu Panel - 2/3 width. Rendered chrome-free (no redundant
                  "Menu" Card header) so the product grid uses the FULL column
                  height — MenuPanel has its own header (search + categories)
                  and internal scroll. */}
              <div className="col-span-2 min-h-0" data-tour="menu-panel">
                <MenuPanel
                  onAddItem={handleAddItem}
                  cartQuantities={cartQuantities}
                  onIncrement={handleMenuIncrement}
                  onDecrement={handleMenuDecrement}
                />
              </div>

              {/* Order Cart - 1/3 width. min-h-0 like its sibling: without it
                  this column's automatic minimum size is the whole cart's
                  min-content (header + every line + totals + buttons), which
                  sizes the grid row and pushes the row past the grid box —
                  a long order dragged the bottom of the cart out of reach. */}
              <div className="col-span-1 min-h-0" data-tour="order-cart">
                <div className="sticky top-0 h-full">
                  <OrderCart
                    items={cartItems}
                    discount={effectiveDiscount}
                    charges={cartCharges}
                    guestCount={guestCount}
                    showGuestCount={coverEnabled && !!selectedTable}
                    onUpdateGuestCount={setGuestCount}
                    customerName={customerName}
                    orderNotes={orderNotes}
                    onUpdateQuantity={handleUpdateQuantity}
                    onRemoveItem={handleRemoveItem}
                    onUpdateDiscount={setDiscount}
                    onUpdateCustomerName={setCustomerName}
                    onUpdateOrderNotes={setOrderNotes}
                    onClearCart={handleClearCart}
                    onCheckout={handleCheckout}
                    onCreateOrder={handleCreateOrder}
                    onTransferTable={whenSaved(handleTransferTable)}
                    onMergeTables={() => setIsMergeModalOpen(true)}
                    onSplitBill={whenSaved(() => setIsBillSplitModalOpen(true))}
                    onProgressivePay={whenSaved(() => setIsProgressiveModalOpen(true))}
                    isCheckingOut={isBusy}
                    isTwoStepCheckout={isTwoStepCheckout || deliveryMode}
                    hasActiveOrder={!!currentOrderId}
                    hasSelectedTable={!!selectedTable}
                    canProceedToPayment={canProceedToPayment}
                    paymentBlockedReason={paymentBlockedReason}
                    cartDirty={cartDirty}
                    paidAmount={cartDirty || !currentOrder ? 0 : orderPaidAmount(currentOrder)}
                    amountDue={
                      currentOrder && !cartDirty ? orderRemainingDue(currentOrder) : undefined
                    }
                    onCancelBill={handleCancelBill}
                    onToggleHold={handleToggleHold}
                    onToggleComp={handleToggleComp}
                    onCycleCourse={handleCycleCourse}
                    onFireHeld={handleFireHeld}
                    heldCount={heldCountToFire}
                    isFiring={isFiring}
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
                </div>
              </div>
            </div>
          )}

          {/* PHONE: Full-screen Menu (cart lives in the drawer). Chrome-free
              for the same reason as the side-by-side branch — MenuPanel owns
              its header + scroll and fills the full height. */}
          {!useSideBySideLayout && (
            <div className="flex-1 min-h-0">
              <MenuPanel
                onAddItem={handleAddItem}
                cartQuantities={cartQuantities}
                onIncrement={handleMenuIncrement}
                onDecrement={handleMenuDecrement}
              />
            </div>
          )}
        </div>
      )}

      {/* STICKY BOTTOM CART BAR - phones only (order view); hidden once the
          side-by-side cart is shown (>=768) so a tablet doesn't get two carts. */}
      {currentView === 'order' && !useSideBySideLayout && (
        <StickyCartBar
          itemCount={cartItems.length}
          total={total}
          onViewCart={() => setIsCartDrawerOpen(true)}
          onCheckout={handleCheckout}
          onCreateOrder={handleCreateOrder}
          isCheckingOut={isBusy}
          hasItems={hasCartItems}
          isTwoStepCheckout={isTwoStepCheckout || deliveryMode}
          hasActiveOrder={!!currentOrderId}
          canProceedToPayment={canProceedToPayment}
          cartDirty={cartDirty}
        />
      )}

      {/* CART DRAWER - Mobile only */}
      <CartDrawer
        isOpen={isCartDrawerOpen}
        onClose={() => setIsCartDrawerOpen(false)}
      >
        <OrderCart
          items={cartItems}
          discount={effectiveDiscount}
          charges={cartCharges}
          guestCount={guestCount}
          showGuestCount={coverEnabled && !!selectedTable}
          onUpdateGuestCount={setGuestCount}
          customerName={customerName}
          orderNotes={orderNotes}
          onUpdateQuantity={handleUpdateQuantity}
          onRemoveItem={handleRemoveItem}
          onUpdateDiscount={setDiscount}
          onUpdateCustomerName={setCustomerName}
          onUpdateOrderNotes={setOrderNotes}
          onClearCart={handleClearCart}
          onCheckout={() => {
            setIsCartDrawerOpen(false);
            handleCheckout();
          }}
          onCreateOrder={handleCreateOrder}
          onTransferTable={whenSaved(() => {
            setIsCartDrawerOpen(false);
            handleTransferTable();
          })}
          // Same table-ops the desktop cart gets — phone waiters need
          // merge/split/progressive too. The modals are page-level siblings
          // of the drawer, so close the drawer first (the established
          // checkout/transfer pattern) rather than stacking them over it.
          onMergeTables={() => {
            setIsCartDrawerOpen(false);
            setIsMergeModalOpen(true);
          }}
          onSplitBill={whenSaved(() => {
            setIsCartDrawerOpen(false);
            setIsBillSplitModalOpen(true);
          })}
          onProgressivePay={whenSaved(() => {
            setIsCartDrawerOpen(false);
            setIsProgressiveModalOpen(true);
          })}
          isCheckingOut={isBusy}
          isTwoStepCheckout={isTwoStepCheckout || deliveryMode}
          hasActiveOrder={!!currentOrderId}
          hasSelectedTable={!!selectedTable}
          canProceedToPayment={canProceedToPayment}
          paymentBlockedReason={paymentBlockedReason}
          cartDirty={cartDirty}
          paidAmount={cartDirty || !currentOrder ? 0 : orderPaidAmount(currentOrder)}
          amountDue={
            currentOrder && !cartDirty ? orderRemainingDue(currentOrder) : undefined
          }
          onCancelBill={handleCancelBill}
          onToggleHold={handleToggleHold}
          onToggleComp={handleToggleComp}
          onCycleCourse={handleCycleCourse}
          onFireHeld={handleFireHeld}
          heldCount={heldCountToFire}
          isFiring={isFiring}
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
      </CartDrawer>

      {/* Payment Modal */}
      <IncomingCallPopup
        calls={incomingCalls}
        onTakeDelivery={handleTakeDeliveryFromCall}
        onDismiss={dismissCall}
      />

      <PaymentModal
        isOpen={isPaymentModalOpen}
        onClose={() => {
          setIsPaymentModalOpen(false);
          setPayingOrderId(null);
          setPayingOrderAmount(null);
        }}
        total={livePayingOrderAmount ?? liveCurrentOrderAmount ?? total}
        orderId={payingOrderId ?? currentOrderId}
        onDepositApplied={handleDepositApplied}
        onConfirm={handlePaymentConfirm}
        isLoading={isCreatingPayment || isSettlingPart}
        mealCards={mealCards}
        roomChargeEnabled={Boolean(hotelPmsStatus?.enabled)}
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
          orderCount={tableOrders?.filter(
            (order) =>
              order.status !== OrderStatus.PAID &&
              order.status !== OrderStatus.CANCELLED
          ).length || 0}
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

      {/* Bill Split Modal */}
      {tableOrders && (
        <BillSplitModal
          isOpen={isBillSplitModalOpen}
          onClose={() => setIsBillSplitModalOpen(false)}
          orders={tableOrders}
          onConfirm={handleBillSplit}
          onDone={() => {
            setIsBillSplitModalOpen(false);
            void afterSplit();
          }}
          isLoading={isSplitting}
          mealCards={mealCards}
        />
      )}

      {/* Progressive ("Dutch-style") Payment Modal */}
      {/*
       * Source of orders:
       *  - Standalone table: just tableOrders (active, this table).
       *  - Merged group (selectedTable.groupId set): all active orders
       *    across every table in the group, so the modal's tab strip
       *    actually has >1 entry. groupBillSummary returns table
       *    numbers per order so each tab can show its source table.
       */}
      {(() => {
        const groupId = selectedTable?.groupId ?? null;
        // Hooks fire unconditionally; gate the modal render on isOpen
        // so we don't pay for the network call when it's closed.
        const groupOrders = (groupSummary?.orders || []).map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          tableNumber: groupSummary?.tables.find((t) => t.id === o.tableId)?.number,
        }));
        const standaloneOrders = (tableOrders || [])
          .filter((o) => o.status !== 'PAID' && o.status !== 'CANCELLED')
          .map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            tableNumber: selectedTable?.number,
          }));
        const orders = groupId && groupSummary ? groupOrders : standaloneOrders;
        // Never unmount while the modal is OPEN: paying the last items flips
        // the order PAID, the status-filtered refetch empties `orders`, and
        // unmounting here would destroy the modal at that exact moment — its
        // own fullyPaid confirmation (which it renders from the still-loaded
        // payable summary) could never be seen.
        if (!orders.length && !isProgressiveModalOpen) return null;
        return (
          <ProgressiveSplitModal
            isOpen={isProgressiveModalOpen}
            onClose={() => {
              setIsProgressiveModalOpen(false);
              void afterSplit();
            }}
            orders={orders}
            mealCards={mealCards}
          />
        );
      })()}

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
