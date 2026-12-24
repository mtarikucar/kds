import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { PayableItemsSummary } from "../../types";
import type { MealCard } from "../../lib/mealCards";

/** Taking money: what is sent must be what is owed, to the kuruş, and only once. */

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock("../../hooks/useFormatCurrency", () => ({
  useFormatCurrency: () => (n: number) => `₺${n.toFixed(2)}`,
}));
vi.mock("./DepositSection", () => ({ default: () => null }));
vi.mock("./LoyaltySection", () => ({ default: () => null }));
vi.mock("../ui/PhoneInput", () => ({ default: () => null }));
vi.mock("./RoomGuestPicker", () => ({
  default: ({ onChange }: any) => (
    <button
      onClick={() =>
        onChange({ reservationRef: "r", roomNumber: "101", guestName: "E" })
      }
    >
      pick-101
    </button>
  ),
}));
vi.mock("./AccountCustomerPicker", () => ({
  default: ({ onChange }: any) => (
    <button onClick={() => onChange({ id: "cust-1", name: "Ahmet" })}>
      pick-customer
    </button>
  ),
}));
let payable: PayableItemsSummary | undefined;
vi.mock("../../features/orders/ordersApi", () => ({
  usePayableItems: () => ({
    data: payable,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

import PaymentScreen, { type PayBill } from "./PaymentScreen";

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
const summary = (remaining: string, items: unknown[]) =>
  ({
    finalAmount: remaining,
    paidAmount: "0.00",
    remainingAmount: remaining,
    items,
    payments: [],
  }) as unknown as PayableItemsSummary;
const bill = (due: number, id = "o-1"): PayBill => ({
  id,
  label: `#${id}`,
  due,
  lines: [],
});

const onPay = vi.fn();
const onCloseBill = vi.fn();
const props = (due: number, over: object = {}) => ({
  bills: [bill(due)],
  activeId: "o-1",
  onSelectBill: vi.fn(),
  onPay,
  onCloseBill,
  onDone: vi.fn(),
  onDepositApplied: vi.fn(),
  ...over,
});
const tap = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const collectButton = () => screen.getByTestId("collect");
const collect = () =>
  act(async () => {
    fireEvent.click(collectButton());
  });
const type = (value: string) =>
  fireEvent.change(
    screen.getByRole("textbox", { name: "screen.payment.mode.amount" }),
    {
      target: { value },
    },
  );

beforeEach(() => {
  vi.clearAllMocks();
  onPay.mockResolvedValue(true);
  payable = summary("100.01", [item("tea", "100.01")]);
});

describe("PaymentScreen", () => {
  it("takes the whole bill, and only after a method is picked", async () => {
    render(<PaymentScreen {...props(100.01)} />);
    expect(collectButton()).toBeDisabled();
    tap("payment.methods.cash");
    await collect();
    expect(onPay).toHaveBeenCalledTimes(1);
    expect(onPay.mock.calls[0][0]).toMatchObject({
      orderId: "o-1",
      amount: 100.01,
      method: "CASH",
    });
  });

  it("a double tap takes the money once, and nothing stays picked for the next one", async () => {
    let finish: (ok: boolean) => void = () => {};
    onPay.mockReturnValue(new Promise((r) => (finish = r)));
    render(<PaymentScreen {...props(100.01)} />);
    tap("payment.methods.card");
    fireEvent.click(collectButton());
    fireEvent.click(collectButton());
    expect(onPay).toHaveBeenCalledTimes(1);
    await act(async () => finish(true));
    expect(collectButton()).toBeDisabled();
  });

  it("keeps everything as it was when the payment is refused", async () => {
    onPay.mockResolvedValueOnce(false);
    render(<PaymentScreen {...props(100.01)} />);
    tap("payment.methods.card");
    await collect();
    await collect();
    expect(onPay.mock.calls[1][0]).toEqual(onPay.mock.calls[0][0]);
  });

  it("works out the change and refuses too little cash", () => {
    render(<PaymentScreen {...props(165)} />);
    tap("payment.methods.cash");
    for (const key of ["1", "0", "0"]) tap(key);
    expect(collectButton()).toBeDisabled();
    tap("₺200.00");
    expect(screen.getByTestId("change")).toHaveTextContent("₺35.00");
    expect(collectButton()).toBeEnabled();
  });

  it("splits by people, the last one pays the odd kuruş", async () => {
    const view = render(<PaymentScreen {...props(100.01)} />);
    tap("screen.payment.mode.people");
    tap("payment.methods.cash");
    await collect();
    view.rerender(<PaymentScreen {...props(50.01)} />);
    tap("payment.methods.card");
    await collect();
    expect(onPay.mock.calls.map(([r]) => [r.amount, r.method])).toEqual([
      [50, "CASH"],
      [50.01, "CARD"],
    ]);
  });

  it("takes any amount up to what is owed, never more", async () => {
    render(<PaymentScreen {...props(150)} />);
    tap("screen.payment.mode.amount");
    tap("payment.methods.cash");
    for (const bad of ["150,01", "0", "abc", "1,234", "-5"]) {
      type(bad);
      expect(collectButton()).toBeDisabled();
    }
    type("60,50");
    expect(screen.getByTestId("pay-rest")).toHaveTextContent("₺89.50");
    await collect();
    expect(onPay.mock.calls[0][0]).toMatchObject({ amount: 60.5 });
  });

  it("pays certain lines at the exact rest the server holds", async () => {
    payable = summary("56.67", [
      item("tea", "6.67", {
        quantity: 3,
        paidQuantity: 1,
        remainingQuantity: 2,
        unitTotal: "3.33",
      }),
      item("soup", "50.00"),
    ]);
    render(<PaymentScreen {...props(56.67)} />);
    tap("screen.payment.mode.items");
    tap("payment.methods.cash");
    expect(collectButton()).toBeDisabled();
    tap("+ tea");
    expect(collectButton()).toBeEnabled();
    tap("+ tea");
    expect(screen.getByRole("button", { name: "+ tea" })).toBeDisabled();
    await collect();
    expect(onPay.mock.calls[0][0]).toMatchObject({
      amount: 6.67,
      items: [{ orderItemId: "tea", quantity: 2 }],
    });
  });

  it("drops a pick that someone else paid meanwhile", async () => {
    payable = summary("20.00", [
      item("tea", "20.00", {
        quantity: 2,
        remainingQuantity: 2,
        unitTotal: "10.00",
      }),
    ]);
    const view = render(<PaymentScreen {...props(20)} />);
    tap("screen.payment.mode.items");
    tap("payment.methods.cash");
    tap("+ tea");
    tap("+ tea");
    payable = summary("10.00", [
      item("tea", "10.00", { quantity: 2, paidQuantity: 1 }),
    ]);
    view.rerender(<PaymentScreen {...props(10)} />);
    await collect();
    expect(onPay.mock.calls[0][0]).toMatchObject({
      amount: 10,
      items: [{ orderItemId: "tea", quantity: 1 }],
    });
  });

  it("needs to know which meal card, and does not ask when there is one", async () => {
    const cards = (mealCards: MealCard[]) => (
      <PaymentScreen {...props(100.01, { mealCards })} />
    );
    const view = render(cards([]));
    expect(
      screen.queryByText("payment.mealCard.title"),
    ).not.toBeInTheDocument();
    view.rerender(cards(["MULTINET", "SETCARD"]));
    tap("payment.mealCard.title");
    expect(collectButton()).toBeDisabled();
    tap("Setcard");
    await collect();
    view.rerender(cards(["EDENRED"]));
    tap("payment.mealCard.title");
    await collect();
    expect(onPay.mock.calls.map(([r]) => r.method)).toEqual([
      "SETCARD",
      "EDENRED",
    ]);
  });

  it("veresiye needs a customer, a room charge its guest, and neither pays by line", async () => {
    render(<PaymentScreen {...props(100.01, { roomChargeEnabled: true })} />);
    tap("payment.methods.account");
    expect(collectButton()).toBeDisabled();
    tap("pick-customer");
    await collect();
    tap("payment.methods.room");
    expect(collectButton()).toBeDisabled();
    tap("pick-101");
    await collect();
    const [account, room] = onPay.mock.calls.map(([r]) => r);
    expect(account).toMatchObject({ method: "ACCOUNT", customerId: "cust-1" });
    expect(room).toMatchObject({
      method: "ROOM",
      roomCharge: { roomNumber: "101" },
    });
    expect(room.customerId).toBeUndefined();
    tap("screen.payment.mode.items");
    expect(
      screen.getByRole("button", { name: "payment.methods.account" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "payment.methods.room" }),
    ).toBeDisabled();
  });

  it("offline only the whole bill can be taken", () => {
    payable = undefined;
    render(<PaymentScreen {...props(80)} />);
    for (const mode of ["items", "people", "amount"]) {
      expect(
        screen.getByRole("button", { name: `screen.payment.mode.${mode}` }),
      ).toBeDisabled();
    }
    tap("payment.methods.cash");
    expect(collectButton()).toBeEnabled();
  });

  it("closes a bill that has nothing left to pay", () => {
    render(<PaymentScreen {...props(0)} />);
    expect(screen.queryByTestId("collect")).not.toBeInTheDocument();
    tap("bills.close");
    expect(onCloseBill).toHaveBeenCalledWith("o-1");
  });

  it("starts afresh on another bill", () => {
    const bills = [bill(30, "o-1"), bill(70, "o-2")];
    const view = render(<PaymentScreen {...props(30, { bills })} />);
    tap("payment.methods.cash");
    view.rerender(<PaymentScreen {...props(70, { bills, activeId: "o-2" })} />);
    expect(collectButton()).toBeDisabled();
    expect(screen.getByTestId("pay-due")).toHaveTextContent("₺70.00");
  });
});
