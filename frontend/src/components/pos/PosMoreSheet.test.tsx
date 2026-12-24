import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DELIVERY_INBOX_ACTIVE_STATUSES } from "./deliveryInbox";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock("../layout/BranchPicker", () => ({ default: () => null }));
vi.mock("../LanguageSwitcher", () => ({ default: () => null }));
const delivery = (id: string, status: string) => ({
  id,
  status,
  source: "TRENDYOL",
  externalOrderId: id,
});
const useOrders = vi.fn((_filters: unknown) => ({
  data: [
    delivery("1", "PREPARING"),
    delivery("2", "READY"),
    { id: "3", status: "PENDING_APPROVAL" },
  ],
}));
vi.mock("../../features/orders/ordersApi", () => ({
  useOrders: (f: unknown) => useOrders(f),
}));

import PosMoreSheet from "./PosMoreSheet";

it("leads to the delivery orders and counts the accepted ones too", () => {
  const onClose = vi.fn();
  const onDeliveryInbox = vi.fn();
  render(
    <PosMoreSheet
      isOpen
      onClose={onClose}
      onDeliveryInbox={onDeliveryInbox}
      onCustomerDisplay={vi.fn()}
    />,
  );
  const button = screen.getByTestId("open-delivery-inbox");
  expect(button).toHaveTextContent("2");
  // The same query as the panel's own, so both share one cached answer.
  expect(useOrders).toHaveBeenCalledWith({
    status: DELIVERY_INBOX_ACTIVE_STATUSES,
  });
  fireEvent.click(button);
  expect(onClose).toHaveBeenCalled();
  expect(onDeliveryInbox).toHaveBeenCalled();
  // Refunds are for managers.
  expect(screen.queryByTestId("open-payments")).not.toBeInTheDocument();
});
