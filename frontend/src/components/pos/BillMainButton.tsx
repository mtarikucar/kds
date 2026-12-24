import { useTranslation } from "react-i18next";
import type { BillAction } from "../../pages/pos/billLines";

export interface BillMainButtonProps {
  action: BillAction;
  /** New units the kitchen gets on sending. */
  toKitchen: number;
  /** Nothing is owed: the bill is closed instead of paid. */
  nothingDue?: boolean;
  payDisabled?: boolean;
  /** Why the payment cannot be taken yet (translation key). */
  blockedReason?: string | null;
  isBusy?: boolean;
  onSave: () => void;
  onPay: () => void;
  /** Send and go on to the payment in one tap. */
  onSaveAndPay?: () => void;
  /** Pay-on-the-spot mode: keep the changes without taking money yet. */
  onSaveOnly?: () => void;
  /** Phone bar: the button alone. */
  compact?: boolean;
}

/** The bill's one main button. It always says what happens next. */
const BillMainButton = ({
  action,
  toKitchen,
  nothingDue,
  payDisabled,
  blockedReason,
  isBusy,
  onSave,
  onPay,
  onSaveAndPay,
  onSaveOnly,
  compact,
}: BillMainButtonProps) => {
  const { t } = useTranslation("pos");
  const isPay = action === "pay" || action === "none";
  const label = isPay
    ? t(nothingDue ? "bills.close" : "screen.pay")
    : action === "send"
      ? t("screen.send", { n: toKitchen })
      : t("screen.save");
  const extra = isPay ? onSaveOnly : onSaveAndPay;

  return (
    <div className="grid gap-2">
      <button
        type="button"
        data-testid="bill-main"
        data-action={action}
        onClick={isPay ? onPay : onSave}
        disabled={
          isBusy || action === "none" || (action === "pay" && payDisabled)
        }
        aria-busy={isBusy}
        className={`w-full rounded-lg px-3 text-[17px] font-semibold text-white disabled:opacity-45 ${
          compact ? "min-h-[50px]" : "min-h-14"
        } ${isPay ? "bg-teal-700 hover:bg-teal-800" : "bg-orange-700 hover:bg-orange-800"}`}
      >
        {label}
      </button>
      {!compact && action === "pay" && payDisabled && blockedReason && (
        <p className="text-center text-sm text-amber-800">{t(blockedReason)}</p>
      )}
      {!compact && extra && action !== "none" && (
        <button
          type="button"
          data-testid="bill-second"
          onClick={extra}
          disabled={isBusy}
          className="h-11 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45"
        >
          {t(isPay ? "screen.save" : "screen.sendAndPay")}
        </button>
      )}
    </div>
  );
};

export default BillMainButton;
