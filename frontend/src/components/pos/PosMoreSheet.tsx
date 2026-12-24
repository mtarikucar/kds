import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Bike, Package, Tv, Undo2, Menu, type LucideIcon } from "lucide-react";
import { useOrders } from "../../features/orders/ordersApi";
import {
  DELIVERY_INBOX_ACTIVE_STATUSES,
  isDeliveryOrder,
} from "./deliveryInbox";
import Modal from "../ui/Modal";
import BranchPicker from "../layout/BranchPicker";
import LanguageSwitcher from "../LanguageSwitcher";

interface PosMoreSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onPayments?: () => void;
  onDeliveryInbox: () => void;
  onStartDelivery?: () => void;
  onCustomerDisplay: () => void;
  onOpenMenu?: () => void;
  /** Tills with a stamp card get its button here. */
  stampCard?: ReactNode;
}

/** What a till needs now and then, kept off the screens used all day. */
const PosMoreSheet = ({
  isOpen,
  onClose,
  onPayments,
  onDeliveryInbox,
  onStartDelivery,
  onCustomerDisplay,
  onOpenMenu,
  stampCard,
}: PosMoreSheetProps) => {
  const { t } = useTranslation(["pos", "deliveryOrders"]);
  // The delivery panel's own query, so both share one cached answer. Accepted
  // delivery orders have no other way in, hence the count.
  const { data: orders = [] } = useOrders({
    status: DELIVERY_INBOX_ACTIVE_STATUSES,
  });
  const deliveries = orders.filter(isDeliveryOrder).length;

  const item = (
    label: string,
    Icon: LucideIcon,
    onClick: () => void,
    testId: string,
    n = 0,
  ) => (
    <button
      type="button"
      data-testid={testId}
      onClick={() => {
        onClose();
        onClick();
      }}
      className="flex min-h-12 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 text-start text-sm font-medium text-slate-900 hover:bg-slate-50"
    >
      <Icon className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
      <span className="flex-1">{label}</span>
      {n > 0 && (
        <span className="grid h-6 min-w-6 place-items-center rounded-chip bg-orange-400 px-1.5 text-xs font-bold text-orange-950">
          {n}
        </span>
      )}
    </button>
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t("screen.more")}>
      <div className="grid gap-2 sm:grid-cols-2">
        {onStartDelivery &&
          item(
            t("deliveryOrders:courier.posTitle"),
            Bike,
            onStartDelivery,
            "more-start-delivery",
          )}
        {item(
          t("deliveryOrders:title"),
          Package,
          onDeliveryInbox,
          "open-delivery-inbox",
          deliveries,
        )}
        {onPayments &&
          item(t("refund.open"), Undo2, onPayments, "open-payments")}
        {item(
          t("customerDisplay.open"),
          Tv,
          onCustomerDisplay,
          "open-customer-display",
        )}
        {stampCard}
        {onOpenMenu && item(t("screen.menu"), Menu, onOpenMenu, "open-menu")}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <LanguageSwitcher />
        <BranchPicker />
      </div>
    </Modal>
  );
};

export default PosMoreSheet;
