import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Bell, ChevronLeft, Flame, Minus, Plus } from "lucide-react";
import type { Order, OrderItem } from "../../types";
import { useFormatCurrency } from "../../hooks/useFormatCurrency";
import {
  countUnits,
  isCombo,
  lineDetail,
  splitBill,
  type BillRow,
} from "../../pages/pos/billLines";
import { calculateItemTotal, calculateSubtotal } from "../../pages/pos/posCart";
import type { CartItem } from "../../pages/pos/posTypes";
import BillMainButton, { type BillMainButtonProps } from "./BillMainButton";

export interface BillLineActions {
  onUpdateQuantity: (lineId: string, quantity: number) => void;
  onRemoveItem: (lineId: string) => void;
  // `savedUnits`: how many units of the line were saved before. They are not
  // part of the change.
  onToggleComp: (lineId: string, savedUnits: number) => void;
  onToggleHold: (lineId: string, savedUnits: number) => void;
  onCycleCourse: (lineId: string, savedUnits: number) => void;
  onNote: (lineId: string, note: string, savedUnits: number) => void;
}

interface BillPanelProps {
  items: CartItem[];
  /** The lines as last saved; null while the bill is new. */
  savedItems: CartItem[] | null;
  discount: number;
  charges: { cover: number; service: number };
  /** Set where guests are charged for (kuver): the count is part of the bill. */
  guests?: { count: number | null; onChange: (n: number | null) => void };
  notes?: string;
  customerName?: string;
  paidAmount: number;
  amountDue?: number;
  /** Unsaved work that can be dropped. */
  onRevert?: () => void;
  revertLabel?: string;
  lines: BillLineActions;
  held: { count: number; onFire: () => void; busy: boolean; disabled: boolean };
  /** Guest orders from the QR menu, waiting to be let into the kitchen. */
  guestOrders: Order[];
  onApprove: (orderId: string) => void;
  onReject: (orderId: string) => void;
  guestOrdersBusy?: boolean;
  /** "Asked for the bill" / "calls the waiter", until someone took care of it. */
  requests: { id: string; kind: "bill" | "waiter"; onDone: () => void }[];
  main: BillMainButtonProps;
  onPrint?: () => void;
  onOperations?: () => void;
  /** Phone: the bill lies over the products and needs a way back. */
  onBack?: () => void;
  topSlot?: ReactNode;
}

const secondary =
  "inline-flex h-11 items-center justify-center rounded-btn border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45";
const lineAction =
  "inline-flex h-11 items-center justify-center rounded-btn border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 aria-pressed:border-primary-600 aria-pressed:bg-primary-100 aria-pressed:text-primary-800";

/** The bill: what is new, what the kitchen has, what it costs, what comes next. */
const BillPanel = ({
  items,
  savedItems,
  discount,
  charges,
  guests,
  notes,
  customerName,
  paidAmount,
  amountDue,
  onRevert,
  revertLabel,
  lines,
  held,
  guestOrders,
  onApprove,
  onReject,
  guestOrdersBusy,
  requests,
  main,
  onPrint,
  onOperations,
  onBack,
  topSlot,
}: BillPanelProps) => {
  const { t } = useTranslation("pos");
  const formatPrice = useFormatCurrency();
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");

  const sections = splitBill(savedItems, items);
  const subtotal = calculateSubtotal(items);
  const total = subtotal - discount + charges.cover + charges.service;
  const partPaid = paidAmount > 0 && amountDue !== undefined;
  // A line that is part saved, part new is worked on where its new part is.
  const freshIds = new Set(sections.fresh.map((r) => r.lineId));

  const openEditor = (lineId: string | null) => {
    setOpenLine(lineId);
    setNoteFor(null);
  };

  const rowTotal = (row: BillRow) =>
    row.line.complimentary
      ? 0
      : calculateItemTotal(
          Number(row.line.price),
          row.line.modifiers ?? [],
          row.quantity,
        );

  const editor = (row: BillRow, isNew: boolean) => {
    const { line, lineId } = row;
    const savedPart = line.quantity - row.quantity;
    const saveNote = () => {
      lines.onNote(lineId, noteText, savedPart);
      setNoteFor(null);
    };
    return (
      <div
        className="flex flex-wrap gap-1.5 bg-slate-100 px-3 pb-3"
        data-testid="line-actions"
      >
        <button
          type="button"
          className={lineAction}
          aria-label={`${t("menu.decrease")}: ${line.name}`}
          disabled={line.quantity <= 1}
          onClick={() => lines.onUpdateQuantity(lineId, line.quantity - 1)}
        >
          <Minus className="h-4 w-4" aria-hidden />
        </button>
        <button
          type="button"
          className={lineAction}
          aria-label={`${t("menu.increase")}: ${line.name}`}
          onClick={() => lines.onUpdateQuantity(lineId, line.quantity + 1)}
        >
          <Plus className="h-4 w-4" aria-hidden />
        </button>
        {!isCombo(line) && (
          <button
            type="button"
            className={lineAction}
            aria-pressed={!!line.complimentary}
            onClick={() => {
              lines.onToggleComp(lineId, savedPart);
              openEditor(null);
            }}
          >
            {line.complimentary
              ? t("screen.line.uncomp")
              : t("screen.line.comp")}
          </button>
        )}
        {(isNew || line.held) && (
          <button
            type="button"
            className={lineAction}
            aria-pressed={!!line.held}
            onClick={() => lines.onToggleHold(lineId, savedPart)}
          >
            {line.held ? t("screen.line.release") : t("screen.line.hold")}
          </button>
        )}
        {line.held && (
          <button
            type="button"
            className={lineAction}
            title={t("hold.courseHint")}
            onClick={() => lines.onCycleCourse(lineId, savedPart)}
          >
            {t("screen.line.course", { n: line.course ?? 1 })}
          </button>
        )}
        <button
          type="button"
          className={lineAction}
          aria-expanded={noteFor === lineId}
          onClick={() => {
            setNoteText(line.notes ?? "");
            setNoteFor(noteFor === lineId ? null : lineId);
          }}
        >
          {t("screen.line.note")}
        </button>
        <button
          type="button"
          className="inline-flex h-11 items-center rounded-btn border border-rose-300 bg-white px-3 text-sm font-medium text-rose-700 hover:bg-rose-50"
          aria-label={`${t("removeItem")}: ${line.name}`}
          onClick={() => {
            // Only the new part goes; what the kitchen has is taken off from
            // its own row.
            if (isNew && savedPart > 0)
              lines.onUpdateQuantity(lineId, savedPart);
            else lines.onRemoveItem(lineId);
            openEditor(null);
          }}
        >
          {isNew ? t("screen.line.remove") : t("screen.line.void")}
        </button>
        {noteFor === lineId && (
          <form
            className="flex w-full gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              saveNote();
              openEditor(null);
            }}
          >
            <input
              autoFocus
              value={noteText}
              maxLength={500}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={t("screen.line.notePlaceholder")}
              aria-label={`${t("screen.line.note")}: ${line.name}`}
              className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900"
            />
            <button type="submit" className={lineAction}>
              {t("screen.ok")}
            </button>
          </form>
        )}
      </div>
    );
  };

  const renderRow = (
    row: BillRow,
    kind: "fresh" | "held" | "sent" | "removed",
  ) => {
    const { line, lineId } = row;
    const isNew = kind === "fresh";
    const isOpen = kind !== "removed" && openLine === lineId;
    const hasEditor = isOpen && (isNew || !freshIds.has(lineId));
    const small = [
      lineDetail(line),
      line.complimentary ? t("orderControls.comp") : "",
      line.held
        ? line.course
          ? t("hold.courseLabel", { course: line.course })
          : t("hold.heldLabel")
        : "",
      line.notes ?? "",
    ].filter(Boolean);
    return (
      <li key={`${kind}-${lineId}`}>
        <button
          type="button"
          disabled={kind === "removed"}
          aria-expanded={isOpen}
          onClick={() => openEditor(isOpen ? null : lineId)}
          className={`grid min-h-11 w-full grid-cols-[2rem_1fr_auto] items-center gap-1 px-3 py-1 text-start ${
            hasEditor
              ? "bg-slate-100 text-slate-900"
              : kind === "removed"
                ? "text-slate-500 line-through"
                : isNew
                  ? "bg-primary-50 text-slate-900 hover:bg-primary-100"
                  : "text-slate-900 hover:bg-slate-50"
          }`}
        >
          <span className="font-semibold tabular-nums">{row.quantity}</span>
          <span className="min-w-0 break-words leading-tight">
            {line.name}
            {small.length > 0 && (
              <span
                className="block text-xs text-slate-600"
              >
                {small.join(" · ")}
              </span>
            )}
          </span>
          <span className="whitespace-nowrap tabular-nums">
            {formatPrice(rowTotal(row))}
          </span>
        </button>
        {hasEditor && editor(row, isNew)}
      </li>
    );
  };

  const section = (
    kind: "fresh" | "held" | "sent" | "removed",
    title: string,
    className: string,
    action?: ReactNode,
  ) =>
    sections[kind].length > 0 && (
      <section aria-label={title} data-testid={`bill-${kind}`}>
        <div
          className={`flex min-h-9 items-center justify-between gap-2 px-3 pt-1 text-xs font-semibold ${className}`}
        >
          <h3>{title}</h3>
          {action ?? (
            <span className="shrink-0 font-medium">
              {t("screen.units", { n: countUnits(sections[kind]) })}
            </span>
          )}
        </div>
        <ul>{sections[kind].map((row) => renderRow(row, kind))}</ul>
      </section>
    );

  const isEmpty =
    items.length === 0 &&
    sections.removed.length === 0 &&
    guestOrders.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {onBack && (
        <button
          type="button"
          data-back=""
          onClick={onBack}
          className="flex h-12 shrink-0 items-center gap-1 border-b border-slate-200 px-3 font-medium text-slate-800"
        >
          <ChevronLeft className="h-5 w-5 rtl:rotate-180" aria-hidden />
          {t("screen.backToProducts")}
        </button>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {requests.map((r) => (
          <div
            key={r.id}
            className={`flex items-center justify-between gap-2 py-1.5 pe-2 ps-3 text-sm font-medium ${
              r.kind === "bill"
                ? "bg-rose-700 text-white"
                : "bg-slate-200 text-slate-900"
            }`}
          >
            <span className="flex items-center gap-2">
              <Bell className="h-4 w-4 shrink-0" aria-hidden />
              {t(
                r.kind === "bill"
                  ? "screen.tableAskedBill"
                  : "screen.tableCallsWaiter",
              )}
            </span>
            <button
              type="button"
              onClick={r.onDone}
              className="h-9 shrink-0 rounded-btn bg-white px-3 text-slate-900"
            >
              {t("screen.taken")}
            </button>
          </div>
        ))}
        {topSlot && (
          <div className="border-b border-slate-200 p-3">{topSlot}</div>
        )}

        {guestOrders.map((order) => (
          <section
            key={order.id}
            aria-label={t("screen.guestOrder")}
            data-testid="guest-order"
            className="border-b border-blue-200 bg-blue-50 pb-3"
          >
            <h3 className="px-3 pb-1 pt-2.5 text-xs font-semibold text-blue-800">
              {t("screen.guestOrder")}
            </h3>
            <ul className="px-3 text-slate-900">
              {((order.orderItems ?? order.items ?? []) as OrderItem[])
                .filter((i) => !i.parentOrderItemId)
                .map((i) => (
                  <li
                    key={i.id}
                    className="grid min-h-9 grid-cols-[2rem_1fr_auto] items-center gap-1"
                  >
                    <span className="font-semibold tabular-nums">
                      {i.quantity}
                    </span>
                    <span className="leading-tight">
                      {i.product?.name}
                      {(!!i.modifiers?.length || i.notes) && (
                        <span className="block text-xs text-slate-600">
                          {[
                            ...(i.modifiers ?? []).map((m) => m.modifier?.name),
                            i.notes,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums">
                      {formatPrice(Number(i.subtotal))}
                    </span>
                  </li>
                ))}
            </ul>
            {order.notes && (
              <p className="px-3 pt-1 text-sm text-slate-700">{order.notes}</p>
            )}
            <div className="mt-2 grid grid-cols-[1fr_1.6fr] gap-2 px-3">
              <button
                type="button"
                className={secondary}
                disabled={guestOrdersBusy}
                onClick={() => onReject(order.id)}
              >
                {t("pendingOrders.reject")}
              </button>
              <button
                type="button"
                disabled={guestOrdersBusy}
                onClick={() => onApprove(order.id)}
                className="h-11 rounded-btn bg-blue-700 px-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-45"
              >
                {t("screen.approveAndSend")}
              </button>
            </div>
          </section>
        ))}

        {isEmpty && (
          <p className="px-3 py-5 text-slate-600">{t("screen.emptyBill")}</p>
        )}

        {section("fresh", t("screen.freshTitle"), "text-primary-700")}
        {section("removed", t("screen.removedTitle"), "text-slate-600")}
        {section(
          "held",
          t("screen.heldTitle"),
          "text-amber-800",
          held.count > 0 ? (
            <button
              type="button"
              onClick={held.onFire}
              disabled={held.busy || held.disabled}
              title={held.disabled ? t("hold.saveFirst") : undefined}
              data-testid="fire-held"
              className="inline-flex h-9 items-center gap-1.5 rounded-btn bg-amber-100 px-3 text-amber-900 hover:bg-amber-200 disabled:opacity-45"
            >
              <Flame className="h-4 w-4" aria-hidden />
              {t("hold.fireButton")} ({held.count})
            </button>
          ) : undefined,
        )}
        {section("sent", t("screen.sentTitle"), "text-slate-600")}

        {(customerName || notes) && (
          <p className="border-t border-slate-100 px-3 py-2 text-sm text-slate-600">
            {[customerName, notes].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>

      <div className="grid shrink-0 gap-2 border-t border-slate-200 px-3 pb-3 pt-2.5">
        {(onPrint || onOperations) && (
          <div className="grid auto-cols-fr grid-flow-col gap-2">
            {onPrint && (
              <button type="button" className={secondary} onClick={onPrint}>
                {t("screen.printBill")}
              </button>
            )}
            {onOperations && (
              <button
                type="button"
                className={secondary}
                onClick={onOperations}
              >
                {t("screen.operations")}
              </button>
            )}
          </div>
        )}

        {guests && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-600">{t("charges.guests")}</span>
            <span className="flex items-center gap-1.5">
              <button
                type="button"
                className={`${secondary} w-11 px-0`}
                aria-label={t("charges.guestsLess")}
                disabled={!guests.count}
                onClick={() =>
                  guests.onChange(
                    guests.count && guests.count > 1 ? guests.count - 1 : null,
                  )
                }
              >
                <Minus className="h-4 w-4" aria-hidden />
              </button>
              <span
                className="w-7 text-center font-semibold tabular-nums"
                data-testid="guest-count"
              >
                {guests.count ?? 0}
              </span>
              <button
                type="button"
                className={`${secondary} w-11 px-0`}
                aria-label={t("charges.guestsMore")}
                onClick={() =>
                  guests.onChange(Math.min(500, (guests.count ?? 0) + 1))
                }
              >
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </span>
          </div>
        )}

        {(discount > 0 || charges.cover > 0 || charges.service > 0) && (
          <dl className="grid grid-cols-[1fr_auto] text-sm text-slate-600 [&>dd]:text-end [&>dd]:tabular-nums">
            <dt>{t("subtotal")}</dt>
            <dd>{formatPrice(subtotal)}</dd>
            {discount > 0 && (
              <>
                <dt>{t("discount")}</dt>
                <dd>−{formatPrice(discount)}</dd>
              </>
            )}
            {charges.cover > 0 && (
              <>
                <dt>
                  {t("charges.cover")} ({guests?.count ?? 0})
                </dt>
                <dd>{formatPrice(charges.cover)}</dd>
              </>
            )}
            {charges.service > 0 && (
              <>
                <dt>{t("charges.service")}</dt>
                <dd>{formatPrice(charges.service)}</dd>
              </>
            )}
          </dl>
        )}
        {partPaid && (
          <dl
            className="grid grid-cols-[1fr_auto] text-sm text-slate-600 [&>dd]:text-end [&>dd]:tabular-nums"
            data-testid="bill-due"
          >
            <dt>{t("total")}</dt>
            <dd>{formatPrice(total)}</dd>
            <dt>{t("billSplit.paid")}</dt>
            <dd>{formatPrice(paidAmount)}</dd>
          </dl>
        )}

        <div className="flex items-baseline justify-between">
          <span className="text-slate-600">
            {t(partPaid ? "billSplit.remaining" : "total")}
          </span>
          <span className="font-heading text-[1.65rem] font-semibold leading-none tabular-nums text-slate-900">
            {formatPrice(partPaid ? amountDue : total)}
          </span>
        </div>

        <BillMainButton {...main} />
        {onRevert && (
          <button
            type="button"
            onClick={onRevert}
            className="-my-1 h-9 text-sm font-medium text-slate-600 underline-offset-2 hover:underline"
          >
            {revertLabel}
          </button>
        )}
      </div>
    </div>
  );
};

export default BillPanel;
