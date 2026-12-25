import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Bell, ChevronLeft, Menu, MoreHorizontal } from "lucide-react";
import Modal from "../ui/Modal";

export interface WaitingWork {
  orders: number;
  waiter: number;
  bill: number;
}

interface PosTopBarProps {
  title: string;
  details?: string;
  /** Leads back one step; without it the menu button takes its place. */
  back?: { label: string; onClick: () => void };
  onOpenMenu?: () => void;
  waiting: WaitingWork;
  onShowOrders: () => void;
  onShowWaiter: () => void;
  onShowBills: () => void;
  onMore: () => void;
  children?: ReactNode;
}

const button =
  "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-btn px-3 font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600";

/** The one bar of the POS: where you are, what waits, and everything else. */
const PosTopBar = ({
  title,
  details,
  back,
  onOpenMenu,
  waiting,
  onShowOrders,
  onShowWaiter,
  onShowBills,
  onMore,
  children,
}: PosTopBarProps) => {
  const { t } = useTranslation("pos");
  const [choosing, setChoosing] = useState(false);
  const kinds = [
    { key: "waitingOrders", count: waiting.orders, show: onShowOrders },
    { key: "waitingWaiter", count: waiting.waiter, show: onShowWaiter },
    { key: "waitingBill", count: waiting.bill, show: onShowBills },
  ];
  const total = kinds.reduce((sum, k) => sum + k.count, 0);
  const active = kinds.filter((k) => k.count > 0);

  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-2 sm:px-3">
      {back ? (
        <button
          type="button"
          data-back=""
          onClick={back.onClick}
          className={`${button} ps-2`}
        >
          <ChevronLeft className="h-5 w-5 rtl:rotate-180" aria-hidden />
          {back.label}
        </button>
      ) : (
        <button
          type="button"
          onClick={onOpenMenu}
          className={button}
          aria-label={t("screen.menu")}
          title={t("screen.menu")}
        >
          <Menu className="h-5 w-5" aria-hidden />
        </button>
      )}
      <h1 className="min-w-0 truncate px-1 font-heading text-lg font-semibold md:shrink-0">
        {title}
      </h1>
      <p className="hidden min-w-0 truncate text-sm text-slate-600 md:block">
        {details}
      </p>
      <span className="ms-auto" />
      {children}
      <button
        type="button"
        data-tour="notifications"
        className={button}
        aria-label={`${t("screen.waiting")}: ${total}`}
        onClick={() =>
          active.length === 1 ? active[0].show() : setChoosing(true)
        }
      >
        <Bell className="h-5 w-5 sm:hidden" aria-hidden />
        <span className="hidden sm:inline">{t("screen.waiting")}</span>
        {total > 0 && (
          <span className="grid h-6 min-w-6 place-items-center rounded-full bg-pink-600 px-1.5 text-sm font-semibold text-white">
            {total}
          </span>
        )}
      </button>
      <button
        type="button"
        className={button}
        onClick={onMore}
        aria-label={t("screen.more")}
      >
        <MoreHorizontal className="h-5 w-5 sm:hidden" aria-hidden />
        <span className="hidden sm:inline">{t("screen.more")}</span>
      </button>

      <Modal
        isOpen={choosing}
        onClose={() => setChoosing(false)}
        title={t("screen.waiting")}
        size="sm"
      >
        {total === 0 ? (
          <p className="text-slate-600">{t("screen.waitingNone")}</p>
        ) : (
          <div className="grid gap-2">
            {active.map((k) => (
              <button
                key={k.key}
                type="button"
                className="flex min-h-12 items-center justify-between rounded-2xl bg-slate-100 px-4 text-start font-medium text-slate-900 hover:bg-slate-200"
                onClick={() => {
                  setChoosing(false);
                  k.show();
                }}
              >
                {t(`screen.${k.key}`)}
                <span className="font-bold">{k.count}</span>
              </button>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default PosTopBar;
