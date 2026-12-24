import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { toast } from "sonner";
import { useState } from "react";

/**
 * Specs for POSPage — the register orchestrator. Its heavy lifting lives
 * in already-unit-tested helpers (posCart, buildOrderData, posReceipt,
 * useCartPersistence, useTableSelection, usePosTourSync). What's left to
 * pin here is how the screens hang together (tables, bill, payment) and that
 * money is asked for a saved bill, once. The bill and the table board are the
 * real ones; other children and every data hook are stubs.
 */

// --- child components: lightweight stubs --------------------------------
// It needs a graphics chip.
vi.mock('../../features/floor-plan/components/LiveCorner', () => ({ default: () => null }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useHref: (to: string) => to,
  useSearchParams: () => [new URLSearchParams(), () => {}],
}));
vi.mock("../../components/pos/MenuPanel", () => ({
  default: ({ newQuantities }: any) => (
    <div data-testid="menu-panel" data-new={JSON.stringify(newQuantities)} />
  ),
}));
vi.mock("../../components/stampCard/StampCardTillButton", () => ({
  default: () => null,
  StampCardTillDialog: () => null,
}));
vi.mock("../../components/pos/DeliveryDetailsForm", () => ({
  default: () => null,
}));
// PaymentScreen: shows what may be paid and lets a spec send any request.
const payResults: boolean[] = [];
vi.mock("../../components/pos/PaymentScreen", () => ({
  default: ({ bills, activeId, onPay, onSelectBill }: any) => {
    const due = bills.find((b: any) => b.id === activeId)?.due;
    const pay = (id: string, request: object) => (
      <button
        data-testid={id}
        onClick={async () =>
          payResults.push(
            await onPay({ orderId: activeId, amount: due, ...request }),
          )
        }
      />
    );
    return (
      <div data-testid="payment-screen" data-active={activeId} data-due={due}>
        {pay("pay-cash", { method: "CASH" })}
        {pay("pay-card", { method: "CARD" })}
        {pay("pay-meal-part", { method: "MULTINET", amount: 25 })}
        {pay("pay-meal-over", { method: "MULTINET", amount: 999 })}
        {pay("pay-lines", {
          method: "CARD",
          amount: 10,
          items: [{ orderItemId: "i-1", quantity: 1 }],
        })}
        {bills.map((b: any) => (
          <button
            key={b.id}
            data-testid={`bill-${b.id}`}
            onClick={() => onSelectBill(b.id)}
          />
        ))}
      </div>
    );
  },
}));
vi.mock("../../components/pos/ProductOptionsModal", () => ({
  default: () => null,
}));
vi.mock("../../components/pos/BankPaymentAlerts", () => ({
  default: () => null,
}));
vi.mock("../../components/pos/PosMoreSheet", () => ({
  default: ({ onDeliveryInbox }: any) => (
    <button data-testid="delivery-inbox" onClick={onDeliveryInbox} />
  ),
}));
vi.mock("../../components/pos/PendingOrdersPanel", () => ({
  default: ({ isOpen }: any) =>
    isOpen ? <div data-testid="pending-orders-panel" /> : null,
}));
vi.mock("../../components/pos/WaiterRequestsPanel", () => ({
  default: () => null,
}));
vi.mock("../../components/pos/BillRequestsPanel", () => ({
  default: () => null,
}));
// TransferTableModal: expose onConfirm so the transfer spec can complete a
// transfer (the modal itself only renders while a table is selected).
vi.mock("../../components/pos/TransferTableModal", () => ({
  default: ({ onConfirm }: any) => (
    <button data-testid="transfer-confirm" onClick={() => onConfirm("tbl-2")} />
  ),
}));
vi.mock("../../components/pos/TableMergeModal", () => ({
  default: () => null,
}));
vi.mock("../../components/pos/ReservationActionDialog", () => ({
  default: () => null,
}));
vi.mock("../../components/pos/ManualLockDialog", () => ({
  default: () => null,
}));
// TerminalChargeModal: surface the charge state POSPage passes down (status +
// chargeId) and the retry/cancel wires, so the poll-failure/retry specs can
// assert the ERROR state KEEPS the chargeId and Retry cancels before restarting.
vi.mock("../../components/pos/TerminalChargeModal", () => ({
  default: ({ charge, onRetry, onCancel }: any) =>
    charge ? (
      <div
        data-testid="terminal-modal"
        data-status={charge.status}
        data-charge-id={charge.chargeId ?? ""}
      >
        <button data-testid="terminal-retry" onClick={onRetry} />
        <button data-testid="terminal-cancel" onClick={onCancel} />
      </div>
    ) : null,
}));
vi.mock("../../components/ui/Spinner", () => ({
  default: () => <div data-testid="spinner" />,
}));
// Heavy Konva live map — stub it (jsdom has no canvas, and its import chain
// pulls i18n/config which this test's react-i18next mock doesn't initialize).
vi.mock("../../features/floor-plan/components/LiveFloorMap", () => ({
  default: () => <div data-testid="live-floor-map" />,
}));

// Payment terminal: controllable (defaults to inert in beforeEach — no active
// terminal → manual-card flow, no useQuery so the test needs no
// QueryClientProvider). The terminal-flow describe flips it active and drives
// the start/poll/cancel fns. isTerminalDone mirrors the real predicate.
let activeTerminalResult: any;
const startTerminalChargeMock = vi.fn();
const pollTerminalChargeMock = vi.fn();
const cancelTerminalChargeMock = vi.fn();
vi.mock("../../features/payment-terminal/paymentTerminalApi", () => ({
  useActiveTerminal: () => activeTerminalResult,
  startTerminalCharge: (...a: unknown[]) => startTerminalChargeMock(...a),
  pollTerminalCharge: (...a: unknown[]) => pollTerminalChargeMock(...a),
  cancelTerminalCharge: (...a: unknown[]) => cancelTerminalChargeMock(...a),
  isTerminalDone: (s: string) =>
    s === "RECORDED" ||
    s === "DECLINED" ||
    s === "TIMEOUT" ||
    s === "ERROR" ||
    s === "CANCELLED",
}));

// --- i18n ----------------------------------------------------------------
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

// --- feature hooks: inert defaults --------------------------------------
let tablesResult: any;
let ordersResult: any[] | undefined;
const refetchOrdersMock = vi.fn(async () => ({ data: ordersResult ?? [] }));
const createOrderMock = vi.fn();
const updateOrderMock = vi.fn();
const createPaymentMock = vi.fn();
const closeOrderMock = vi.fn();
const payByItemsMock = vi.fn();
const approveOrderMock = vi.fn();
const completeBillRequestMock = vi.fn();
let groupResult: any;
let pendingResult: any[] = [];
let billRequestsResult: any[] = [];
const printReceiptMock = vi.fn();
vi.mock("./posReceipt", () => ({
  runReceiptSideEffects: (...a: unknown[]) => printReceiptMock(...a),
}));
vi.mock("../../features/pos/pendingOrderAlarm", () => ({
  usePendingOrderAlarm: () => {},
}));
// Transfer resolves synchronously so the transfer spec can drive the
// onSuccess reset path (view back to table-selection).
const transferTableOrdersMock = vi.fn(
  (_vars: any, opts?: { onSuccess?: () => void }) => opts?.onSuccess?.(),
);
vi.mock("../../features/orders/ordersApi", () => {
  const mutation = () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isPending: false,
  });
  const noOrders: unknown[] = [];
  return {
    PAYMENT_TOAST: "payment",
    useCreateOrder: () => ({ mutate: createOrderMock, isPending: false }),
    useUpdateOrder: () => ({ mutate: updateOrderMock, isPending: false }),
    useFireHeldItems: mutation,
    useCancelOrder: mutation,
    useCloseOrder: () => ({ mutate: closeOrderMock, isPending: false }),
    useRefundPayment: mutation,
    useOrder: () => ({
      data: undefined,
      refetch: vi.fn().mockResolvedValue({ data: undefined }),
    }),
    useOrders: () => ({
      data: ordersResult ?? noOrders,
      isLoading: false,
      refetch: refetchOrdersMock,
    }),
    useTransferTableOrders: () => ({
      mutate: transferTableOrdersMock,
      isPending: false,
    }),
    useGroupBillSummary: () => ({
      data: groupResult,
      refetch: async () => ({ data: groupResult }),
    }),
    useCreatePayment: () => ({ mutateAsync: createPaymentMock }),
    usePayByItems: () => ({ mutateAsync: payByItemsMock }),
    useApproveOrder: () => ({ mutate: approveOrderMock, isPending: false }),
    useCompleteBillRequest: () => ({ mutate: completeBillRequestMock }),
    useCompleteWaiterRequest: mutation,
    usePendingOrders: () => ({ data: pendingResult }),
    useWaiterRequests: () => ({ data: [] }),
    useBillRequests: () => ({ data: billRequestsResult }),
  };
});
vi.mock("../../features/tables/tablesApi", () => {
  const mutation = () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isPending: false,
  });
  return {
    useTables: () => tablesResult,
    useUpdateTableStatus: mutation,
    useMergeTables: mutation,
    useUnmergeTable: mutation,
    useUnmergeAll: mutation,
  };
});
vi.mock("../../hooks/useCountryProfile", () => ({
  useCountryProfile: () => ({ countryCode: "TR" }),
}));
let posSettingsResult: any;
vi.mock("../../features/pos/posApi", () => ({
  useGetPosSettings: () => ({ data: posSettingsResult }),
}));
vi.mock("../../features/hotelPms/hotelPmsApi", () => ({
  useHotelPmsStatus: () => ({ data: { enabled: false } }),
}));
vi.mock("../../features/pos/usePosSocket", () => ({
  usePosSocket: () => ({ isConnected: true }),
}));

let startCart: any[] = [];
let savedBase: any = null;
// --- local hooks ---------------------------------------------------------
vi.mock("./useCartPersistence", () => ({
  useCartPersistence: () => {
    const [cartItems, setCartItems] = useState<any[]>(startCart);
    return { cartItems, setCartItems };
  },
}));
vi.mock("./usePosTourSync", () => ({ usePosTourSync: () => {} }));

const handleSelectTable = vi.fn();
// Capture the args POSPage hands to useTableSelection — they carry the page's
// state setters (setCurrentOrderId/-Amount), which the terminal-flow spec uses
// to put the page into a payable state without driving the whole cart UI.
let tableSelectionArgs: any;
let billDirty = false;
const adoptSavedMock = vi.fn();
const releaseBillMock = vi.fn();
vi.mock("./useTableSelection", () => ({
  useTableSelection: (args: any) => {
    tableSelectionArgs = args;
    return {
      handleSelectTable,
      handleReservationSeated: vi.fn(),
      handleManualLockOverride: vi.fn(),
      handleBackToTables: vi.fn(),
      handleTakeawayMode: vi.fn(() => true),
      base: savedBase,
      dirty: billDirty,
      adoptSaved: adoptSavedMock,
      revertChanges: vi.fn(),
      selectBill: vi.fn(),
      startNewBill: vi.fn(),
      releaseBill: releaseBillMock,
    };
  },
}));

vi.mock("../../hooks/useResponsive", () => ({
  useResponsive: () => ({ isDesktop: true }),
}));
// POSPage now calls useFormatCurrency at top level (header total pill). The
// real hook reads i18n.language via useLocale, which the bare react-i18next
// mock above doesn't provide — stub it to a simple formatter.
vi.mock("../../hooks/useFormatCurrency", () => ({
  useFormatCurrency: () => (n: number) => `₺${n}`,
}));
vi.mock("../../lib/tauri", () => ({
  isTauri: () => false,
  HardwareService: {},
}));
vi.mock("../../store/uiStore", () => ({
  useUiStore: { getState: () => ({}) },
}));

import POSPage from "./POSPage";

beforeEach(() => {
  vi.clearAllMocks();
  startCart = [];
  savedBase = null;
  groupResult = null;
  pendingResult = [];
  billRequestsResult = [];
  payResults.length = 0;
  createPaymentMock.mockResolvedValue({ id: "p-1" });
  posSettingsResult = {
    enableTablelessMode: false,
    enableTwoStepCheckout: true,
  };
  ordersResult = undefined;
  billDirty = false;
  activeTerminalResult = { data: { active: false } };
  tablesResult = {
    data: [
      { id: "tbl-1", number: "1", status: "AVAILABLE" },
      { id: "tbl-2", number: "2", status: "OCCUPIED" },
    ],
    isLoading: false,
  };
});

const soup = { id: "soup", name: "Soup", price: 40, quantity: 1 };
const bill = (over: object = {}) => ({
  id: "o-1",
  orderNumber: "A-1",
  status: "PENDING",
  finalAmount: 40,
  payments: [],
  orderItems: [],
  ...over,
});
/** The order view with a table selected, through the setters POSPage hands to
 *  the mocked useTableSelection. */
const enterOrderViewWithTable = (over: object = {}) => {
  act(() => {
    tableSelectionArgs.setSelectedTable({
      id: "tbl-1",
      number: "1",
      status: "OCCUPIED",
      capacity: 4,
      ...over,
    });
    tableSelectionArgs.setCurrentView("order");
  });
};
/** A table whose bill is saved and unchanged. */
const openBill = (over?: object) => {
  enterOrderViewWithTable(over);
  act(() => tableSelectionArgs.order.setCurrentOrderId("o-1"));
};
const click = async (id: string) => {
  await act(async () => {
    fireEvent.click(screen.getByTestId(id));
  });
};
const paying = () => screen.queryByTestId("payment-screen");
const onTables = () =>
  screen.queryByRole("heading", { name: "screen.tables" }) !== null;

describe("POSPage — tables", () => {
  it("shows every table and opens the tapped one", () => {
    render(<POSPage />);
    expect(onTables()).toBe(true);
    const tile = (number: string) =>
      screen
        .getAllByText(number)
        .find((el) => el.closest("[data-tone]"))!
        .closest("button")!;
    expect(tile("2")).toHaveAttribute("data-tone", "open");
    fireEvent.click(tile("1"));
    expect(handleSelectTable).toHaveBeenCalledWith(
      expect.objectContaining({ id: "tbl-1", number: "1" }),
    );
  });

  it("shows the spinner while tables are loading", () => {
    tablesResult = { data: undefined, isLoading: true };
    render(<POSPage />);
    expect(screen.getByTestId("spinner")).toBeInTheDocument();
  });

  it("opens the delivery orders from the tables and from a bill", () => {
    render(<POSPage />);
    enterOrderViewWithTable();
    fireEvent.click(screen.getByTestId("delivery-inbox"));
    expect(screen.getByTestId("pending-orders-panel")).toBeInTheDocument();
  });

  it("goes back to the tables after moving a bill", () => {
    render(<POSPage />);
    enterOrderViewWithTable();
    expect(onTables()).toBe(false);
    fireEvent.click(screen.getByTestId("transfer-confirm"));
    expect(transferTableOrdersMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceTableId: "tbl-1",
        targetTableId: "tbl-2",
      }),
      expect.anything(),
    );
    expect(onTables()).toBe(true);
  });

  it("lets a guest order in from the table it was sent from", () => {
    pendingResult = [
      { ...bill({ id: "q-1" }), tableId: "tbl-1", createdAt: "2026-12-24T10:00:00Z" },
      { ...bill({ id: "q-2" }), tableId: "tbl-2", createdAt: "2026-12-24T10:00:00Z" },
    ];
    render(<POSPage />);
    enterOrderViewWithTable();
    expect(screen.getAllByTestId("guest-order")).toHaveLength(1);
    fireEvent.click(screen.getByText("screen.approveAndSend"));
    expect(approveOrderMock).toHaveBeenCalledWith("q-1");
  });
});

/**
 * Integrated card-terminal flow (money path). Pins the double-charge guards:
 * a mid-poll failure must KEEP the chargeId (so the still-live PENDING charge
 * stays cancellable), and Retry must cancel the prior charge BEFORE opening a
 * new one (a retry runs with a fresh idempotency key, so an un-cancelled prior
 * charge could settle alongside the new one).
 */
describe("POSPage — terminal charge", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    activeTerminalResult = { data: { active: true, simulator: true } };
    startCart = [soup];
    ordersResult = [bill()];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const charge = (chargeId: string, status: string) => ({
    chargeId,
    status,
    error: null,
    orderId: "o-1",
    amount: 40,
  });

  /** Fire a CARD payment whose START returns PENDING chg-1, then fail the
   *  first poll → ERROR state. */
  const driveToPollFailure = async () => {
    startTerminalChargeMock.mockResolvedValue(charge("chg-1", "PENDING"));
    pollTerminalChargeMock.mockRejectedValue(
      new Error("network blew up mid-poll"),
    );
    render(<POSPage />);
    openBill();
    await click("bill-main");
    await click("pay-card");
    // Advance past the 2s poll delay so the first (rejecting) poll runs.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
  };

  it("a mid-poll failure keeps the charge cancellable, and cancelling frees the screen", async () => {
    await driveToPollFailure();
    const modal = screen.getByTestId("terminal-modal");
    expect(modal.dataset.status).toBe("ERROR");
    expect(modal.dataset.chargeId).toBe("chg-1");
    expect(startTerminalChargeMock).toHaveBeenCalledTimes(1);
    expect(payResults).toEqual([]);
    await click("terminal-cancel");
    expect(cancelTerminalChargeMock).toHaveBeenCalledWith("o-1", "chg-1");
    expect(payResults).toEqual([false]);
    expect(paying()).toBeInTheDocument();
  });

  it("Retry cancels the prior charge BEFORE starting a new one, whose success ends the payment", async () => {
    await driveToPollFailure();
    cancelTerminalChargeMock.mockResolvedValue({ status: "CANCELLED" });
    startTerminalChargeMock.mockClear();
    startTerminalChargeMock.mockResolvedValue(charge("chg-2", "RECORDED"));
    ordersResult = [];
    await click("terminal-retry");
    expect(cancelTerminalChargeMock).toHaveBeenCalledWith("o-1", "chg-1");
    expect(startTerminalChargeMock).toHaveBeenCalledTimes(1);
    expect(cancelTerminalChargeMock.mock.invocationCallOrder[0]).toBeLessThan(
      startTerminalChargeMock.mock.invocationCallOrder[0],
    );
    expect(payResults).toEqual([true]);
    expect(onTables()).toBe(true);
    // The server recorded it; the till must not record it again.
    expect(createPaymentMock).not.toHaveBeenCalled();
  });

  it("Retry still starts (with a warning) when cancelling the prior charge fails", async () => {
    await driveToPollFailure();
    cancelTerminalChargeMock.mockRejectedValue(new Error("bridge offline"));
    startTerminalChargeMock.mockClear();
    startTerminalChargeMock.mockResolvedValue(charge("chg-3", "DECLINED"));
    await click("terminal-retry");
    expect(toast.warning).toHaveBeenCalled();
    // The backend START guard is the hard stop for a still-live duplicate.
    expect(startTerminalChargeMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("terminal-modal").dataset.status).toBe(
      "DECLINED",
    );
  });

  it("picked lines are recorded as lines, not sent to the terminal", async () => {
    payByItemsMock.mockResolvedValue({
      payment: { id: "p-1" },
      orderFullyPaid: false,
    });
    render(<POSPage />);
    openBill();
    await click("bill-main");
    await click("pay-lines");
    expect(startTerminalChargeMock).not.toHaveBeenCalled();
    expect(payByItemsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "o-1",
        method: "CARD",
        items: [{ orderItemId: "i-1", quantity: 1 }],
        idempotencyKey: expect.any(String),
      }),
    );
    expect(paying()).toBeInTheDocument();
  });
});

/**
 * Saving and paying: what the cashier pays is the saved bill, once, and a
 * failed attempt can be repeated without ordering or charging twice.
 */
describe("POSPage — saving and paying a bill", () => {
  const main = () => screen.getByTestId("bill-main");

  it("repeats a failed save under the same key and takes a new one after success", async () => {
    startCart = [soup];
    render(<POSPage />);
    enterOrderViewWithTable();
    expect(main().dataset.action).toBe("send");
    await click("bill-main");
    await click("bill-main");
    const [first, second] = createOrderMock.mock.calls;
    expect(second[0].idempotencyKey).toBe(first[0].idempotencyKey);

    act(() => second[1].onSuccess(bill()));
    expect(adoptSavedMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "o-1" }),
      expect.objectContaining({ cart: [soup] }),
    );
    expect(paying()).not.toBeInTheDocument();
    await click("bill-main");
    expect(createOrderMock.mock.calls[2][0].idempotencyKey).not.toBe(
      first[0].idempotencyKey,
    );
  });

  it("sends and asks for payment in one tap", async () => {
    startCart = [soup];
    render(<POSPage />);
    enterOrderViewWithTable();
    await click("bill-second");
    expect(paying()).not.toBeInTheDocument();
    act(() => createOrderMock.mock.calls[0][1].onSuccess(bill()));
    // The till follows the bill it just saved, as useTableSelection makes it.
    act(() => tableSelectionArgs.order.setCurrentOrderId("o-1"));
    expect(paying()!.dataset.due).toBe("40");
  });

  it("opens the payment of an unchanged bill without saving it again", async () => {
    startCart = [soup];
    savedBase = { cart: [soup] };
    ordersResult = [bill()];
    render(<POSPage />);
    openBill();
    expect(main().dataset.action).toBe("pay");
    expect(screen.getByTestId("bill-sent")).toHaveTextContent("Soup");
    expect(screen.queryByTestId("bill-fresh")).not.toBeInTheDocument();
    await click("bill-main");
    expect(updateOrderMock).not.toHaveBeenCalled();
    expect(paying()).toBeInTheDocument();
  });

  it("sends a changed bill first; the payment comes after", async () => {
    startCart = [{ ...soup, quantity: 3 }];
    savedBase = { cart: [soup] };
    ordersResult = [bill()];
    billDirty = true;
    render(<POSPage />);
    openBill();
    expect(main().dataset.action).toBe("send");
    expect(screen.getByTestId("menu-panel").dataset.new).toBe('{"soup":2}');
    await click("bill-second");
    expect(updateOrderMock).toHaveBeenCalledTimes(1);
    expect(paying()).not.toBeInTheDocument();
    act(() => updateOrderMock.mock.calls[0][1].onSuccess(bill()));
    expect(paying()).toBeInTheDocument();
  });

  it("pay-on-the-spot tills save and take the money with the main button", async () => {
    posSettingsResult = {
      enableTablelessMode: false,
      enableTwoStepCheckout: false,
    };
    startCart = [soup];
    render(<POSPage />);
    enterOrderViewWithTable();
    expect(main().dataset.action).toBe("pay");
    await click("bill-main");
    act(() => createOrderMock.mock.calls[0][1].onSuccess(bill()));
    act(() => tableSelectionArgs.order.setCurrentOrderId("o-1"));
    expect(paying()).toBeInTheDocument();
  });

  it("closes a bill that owes nothing instead of asking for 0", async () => {
    startCart = [soup];
    ordersResult = [bill({ finalAmount: 0 })];
    render(<POSPage />);
    openBill();
    await click("bill-main");
    expect(closeOrderMock).toHaveBeenCalledWith("o-1", expect.anything());
    expect(paying()).not.toBeInTheDocument();
  });

  it("does not take money before the food is served where that is required", () => {
    posSettingsResult = {
      enableTwoStepCheckout: true,
      requireServedForDineInPayment: true,
    };
    startCart = [soup];
    ordersResult = [bill({ type: "DINE_IN" })];
    render(<POSPage />);
    openBill();
    expect(main()).toBeDisabled();
  });

  it("charges only what is still owed, prints once and leaves the table when all is paid", async () => {
    startCart = [soup];
    ordersResult = [
      bill({
        finalAmount: 100,
        payments: [
          { id: "p-0", method: "CASH", status: "COMPLETED", amount: 30 },
        ],
      }),
    ];
    billRequestsResult = [
      { id: "r-1", tableId: "tbl-1", createdAt: "2026-12-24T10:00:00Z" },
      { id: "r-2", tableId: "tbl-2", createdAt: "2026-12-24T10:00:00Z" },
    ];
    render(<POSPage />);
    openBill();
    await click("bill-main");
    createPaymentMock.mockImplementation(async () => {
      ordersResult = [];
      return { id: "p-1", receiptSnapshot: { items: [] } };
    });
    await click("pay-cash");
    expect(createPaymentMock.mock.calls[0][0]).toMatchObject({
      orderId: "o-1",
      amount: 70,
      partial: false,
    });
    expect(printReceiptMock).toHaveBeenCalledTimes(1);
    expect(printReceiptMock.mock.calls[0][0].receiptSnapshot).toEqual({
      items: [],
    });
    expect(releaseBillMock).toHaveBeenCalled();
    expect(onTables()).toBe(true);
    // The table asked for its bill and got it.
    expect(completeBillRequestMock.mock.calls).toEqual([["r-1"]]);
  });

  it("a part payment leaves the payment open for the rest, without a receipt", async () => {
    startCart = [soup];
    ordersResult = [bill()];
    const view = render(<POSPage />);
    openBill();
    await click("bill-main");
    createPaymentMock.mockImplementation(async () => {
      ordersResult = [
        bill({
          payments: [
            { id: "p-1", method: "MULTINET", status: "COMPLETED", amount: 25 },
          ],
        }),
      ];
      return { id: "p-1", receiptSnapshot: { items: [] } };
    });
    await click("pay-meal-part");
    expect(createPaymentMock.mock.calls[0][0]).toMatchObject({
      method: "MULTINET",
      amount: 25,
      partial: true,
    });
    expect(toast.success).toHaveBeenCalledWith("bills.partPaid", {
      id: "payment",
    });
    view.rerender(<POSPage />);
    expect(paying()!.dataset.due).toBe("15");
    expect(releaseBillMock).not.toHaveBeenCalled();
    expect(printReceiptMock.mock.calls[0][0].receiptSnapshot).toBeNull();
  });

  it("keeps the bill when the answer after a part payment is lost", async () => {
    startCart = [soup];
    ordersResult = [bill()];
    render(<POSPage />);
    openBill();
    await click("bill-main");
    refetchOrdersMock.mockResolvedValueOnce({
      data: undefined,
      isError: true,
    } as any);
    await click("pay-meal-part");
    expect(paying()).toBeInTheDocument();
    expect(releaseBillMock).not.toHaveBeenCalled();
  });

  it("repeats a refused payment under the same key", async () => {
    startCart = [soup];
    ordersResult = [bill()];
    render(<POSPage />);
    openBill();
    await click("bill-main");
    createPaymentMock.mockRejectedValueOnce(new Error("timeout"));
    await click("pay-cash");
    expect(payResults).toEqual([false]);
    expect(paying()).toBeInTheDocument();
    await click("pay-cash");
    const [first, second] = createPaymentMock.mock.calls;
    expect(second[0].idempotencyKey).toBe(first[0].idempotencyKey);
  });

  it("never takes more than the bill from a meal card", async () => {
    startCart = [soup];
    ordersResult = [bill()];
    render(<POSPage />);
    openBill();
    await click("bill-main");
    await click("pay-meal-over");
    expect(createPaymentMock.mock.calls[0][0]).toMatchObject({
      amount: 40,
      partial: false,
    });
  });

  it("goes on to the bills of the merged tables, then back to the tables", async () => {
    const other = {
      id: "o-2",
      orderNumber: "A-2",
      tableId: "tbl-2",
      finalAmount: "70.00",
      paidAmount: "0",
    };
    // What useTableSelection does when a bill is done with.
    releaseBillMock.mockImplementationOnce(() => {
      tableSelectionArgs.order.setCurrentOrderId(null);
      tableSelectionArgs.order.setCartItems([]);
    });
    groupResult = { tables: [{ id: "tbl-2", number: "2" }], orders: [other] };
    startCart = [soup];
    ordersResult = [bill()];
    render(<POSPage />);
    openBill({ groupId: "g-1" });
    await click("bill-main");
    createPaymentMock.mockImplementationOnce(async () => {
      ordersResult = [];
      return { id: "p-1" };
    });
    await click("pay-cash");
    expect(paying()!.dataset).toMatchObject({ active: "o-2", due: "70" });
    createPaymentMock.mockImplementationOnce(async () => {
      groupResult = { ...groupResult, orders: [] };
      return { id: "p-2" };
    });
    await click("pay-cash");
    expect(
      createPaymentMock.mock.calls.map(([r]) => [r.orderId, r.amount]),
    ).toEqual([
      ["o-1", 40],
      ["o-2", 70],
    ]);
    expect(paying()).not.toBeInTheDocument();
    expect(onTables()).toBe(true);
  });
});
