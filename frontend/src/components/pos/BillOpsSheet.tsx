import { useTranslation } from "react-i18next";
import { Minus, Plus } from "lucide-react";
import Modal from "../ui/Modal";
import Input from "../ui/Input";

interface BillOpsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  /** Set for a table: how many sit there. */
  guests?: { count: number | null; onChange: (n: number | null) => void };
  customerName: string;
  onCustomerName: (value: string) => void;
  notes: string;
  onNotes: (value: string) => void;
  discount: number;
  subtotal: number;
  onDiscount: (value: number) => void;
  onTransfer?: () => void;
  onMerge?: () => void;
  onNewBill?: () => void;
  onCancelBill?: () => void;
}

const action =
  "min-h-12 rounded-lg border border-slate-200 bg-white px-3 text-start text-sm font-medium text-slate-900 hover:bg-slate-50";

/** Everything that can be done with a table or its bill, away from the bill itself. */
const BillOpsSheet = ({
  isOpen,
  onClose,
  title,
  guests,
  customerName,
  onCustomerName,
  notes,
  onNotes,
  discount,
  subtotal,
  onDiscount,
  onTransfer,
  onMerge,
  onNewBill,
  onCancelBill,
}: BillOpsSheetProps) => {
  const { t } = useTranslation("pos");
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title}>
      <div className="grid gap-4">
        {(onTransfer || onMerge || onNewBill || onCancelBill) && (
          <div className="grid grid-cols-2 gap-2">
            {onTransfer && (
              <button
                type="button"
                className={action}
                onClick={run(onTransfer)}
              >
                {t("screen.ops.transfer")}
              </button>
            )}
            {onMerge && (
              <button type="button" className={action} onClick={run(onMerge)}>
                {t("screen.ops.merge")}
              </button>
            )}
            {onNewBill && (
              <button
                type="button"
                className={action}
                onClick={run(onNewBill)}
                data-testid="new-bill"
              >
                {t("bills.new")}
              </button>
            )}
            {onCancelBill && (
              <button
                type="button"
                className={`${action} text-rose-700`}
                onClick={run(onCancelBill)}
                data-testid="cancel-bill"
              >
                {t("bills.cancel")}
              </button>
            )}
          </div>
        )}

        {guests && (
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-700">
              {t("charges.guests")}
            </span>
            <span className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={t("charges.guestsLess")}
                disabled={!guests.count}
                onClick={() =>
                  guests.onChange(
                    guests.count && guests.count > 1 ? guests.count - 1 : null,
                  )
                }
                className="grid h-11 w-11 place-items-center rounded-lg border border-slate-200 disabled:opacity-40"
              >
                <Minus className="h-4 w-4" aria-hidden />
              </button>
              <span className="w-8 text-center font-semibold tabular-nums">
                {guests.count ?? 0}
              </span>
              <button
                type="button"
                aria-label={t("charges.guestsMore")}
                onClick={() =>
                  guests.onChange(Math.min(500, (guests.count ?? 0) + 1))
                }
                className="grid h-11 w-11 place-items-center rounded-lg border border-slate-200"
              >
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </span>
          </div>
        )}

        <Input
          label={t("discount")}
          type="number"
          min="0"
          max={subtotal}
          step="0.01"
          value={discount || ""}
          placeholder="0"
          // Clamped on every keystroke: `min`/`max` are only advice to a phone
          // keyboard, and a discount may not go below 0 or above the products.
          onChange={(e) => {
            const raw = parseFloat(e.target.value) || 0;
            onDiscount(Math.max(0, Math.min(raw, subtotal)));
          }}
        />
        <Input
          label={t("customerNameLabel")}
          type="text"
          placeholder={t("customerNamePlaceholder")}
          value={customerName}
          onChange={(e) => onCustomerName(e.target.value)}
        />
        <label className="grid gap-1.5 text-sm font-medium text-slate-700">
          {t("orderNotesLabel")}
          <textarea
            rows={2}
            maxLength={1000}
            placeholder={t("orderNotesPlaceholder")}
            value={notes}
            onChange={(e) => onNotes(e.target.value)}
            className="w-full resize-none rounded-lg border border-slate-200 px-3.5 py-2.5 font-normal text-slate-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
          />
        </label>
        <button
          type="button"
          onClick={onClose}
          className="h-12 rounded-lg bg-slate-900 font-semibold text-white"
        >
          {t("screen.ok")}
        </button>
      </div>
    </Modal>
  );
};

export default BillOpsSheet;
