import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { CartItem } from "../../pages/pos/posTypes";
import { mergeCartItem } from "../../pages/pos/posCart";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock("../../hooks/useFormatCurrency", () => ({
  useFormatCurrency: () => (n: number) => `₺${n}`,
}));

import BillPanel from "./BillPanel";

const add = (cart: CartItem[], id: string, quantity: number) =>
  mergeCartItem(cart, { id, name: id, price: 10 } as any, quantity, []);
const saved = add(add([], "tea", 2), "soup", 1);
const lines = {
  onUpdateQuantity: vi.fn(),
  onRemoveItem: vi.fn(),
  onToggleComp: vi.fn(),
  onToggleHold: vi.fn(),
  onCycleCourse: vi.fn(),
  onNote: vi.fn(),
};
const show = (
  items: CartItem[],
  savedItems: CartItem[] | null,
  over: object = {},
) =>
  render(
    <BillPanel
      items={items}
      savedItems={savedItems}
      discount={0}
      charges={{ cover: 0, service: 0 }}
      paidAmount={0}
      lines={lines}
      held={{ count: 0, onFire: vi.fn(), busy: false, disabled: false }}
      guestOrders={[]}
      onApprove={vi.fn()}
      onReject={vi.fn()}
      requests={[]}
      main={{ action: "pay", toKitchen: 0, onSave: vi.fn(), onPay: vi.fn() }}
      {...over}
    />,
  );
const part = (kind: string) => within(screen.getByTestId(`bill-${kind}`));

beforeEach(() => vi.clearAllMocks());

describe("BillPanel", () => {
  it("keeps what is new apart from what the kitchen has", () => {
    show(add(add(saved, "tea", 1), "kebab", 1), saved);
    const names = (kind: string) =>
      part(kind)
        .getAllByRole("listitem")
        .map((li) => li.textContent);
    expect(names("fresh")).toEqual(["1tea₺10", "1kebab₺10"]);
    expect(names("sent")).toEqual(["2tea₺20", "1soup₺10"]);
  });

  it("shows the line buttons only on the tapped line", () => {
    show(saved, saved);
    expect(screen.queryByTestId("line-actions")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("soup"));
    expect(screen.getAllByTestId("line-actions")).toHaveLength(1);
    fireEvent.click(screen.getByText("screen.line.void"));
    expect(lines.onRemoveItem).toHaveBeenCalledWith(saved[1].lineId);
  });

  it("removing new tea leaves the tea the kitchen already has", () => {
    show(add(saved, "tea", 3), saved);
    fireEvent.click(part("fresh").getByText("tea"));
    fireEvent.click(screen.getByText("screen.line.remove"));
    expect(lines.onUpdateQuantity).toHaveBeenCalledWith(saved[0].lineId, 2);
    expect(lines.onRemoveItem).not.toHaveBeenCalled();
  });

  it("says how much of the line was saved when the new tea is given free", () => {
    show(add(saved, "tea", 1), saved);
    fireEvent.click(part("fresh").getByText("tea"));
    fireEvent.click(screen.getByText("screen.line.comp"));
    expect(lines.onToggleComp).toHaveBeenCalledWith(saved[0].lineId, 2);
  });

  it("gives the whole line free when nothing on it is new", () => {
    show(saved, saved);
    fireEvent.click(screen.getByText("tea"));
    fireEvent.click(screen.getByText("screen.line.comp"));
    expect(lines.onToggleComp).toHaveBeenCalledWith(saved[0].lineId, 0);
  });

  it("saves a kitchen note on a line", () => {
    show(add([], "tea", 1), null);
    fireEvent.click(screen.getByText("tea"));
    fireEvent.click(screen.getByText("screen.line.note"));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "az şekerli" },
    });
    fireEvent.click(screen.getByText("screen.ok"));
    expect(lines.onNote).toHaveBeenCalledWith(
      saved[0].lineId,
      "az şekerli",
      0,
    );
  });

  it("shows what is left on a partly paid bill, not the full total", () => {
    show(saved, saved, { paidAmount: 12, amountDue: 18 });
    expect(
      screen.getByText("billSplit.remaining").nextSibling,
    ).toHaveTextContent("₺18");
    expect(screen.getByTestId("bill-due")).toHaveTextContent("₺30");
  });
});
