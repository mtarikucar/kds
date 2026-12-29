import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Banknote,
  BedDouble,
  BookOpen,
  Check,
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  Smartphone,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { useFormatCurrency } from "../../hooks/useFormatCurrency";
import { usePayableItems } from "../../features/orders/ordersApi";
import type { ApplyDepositResult } from "../../features/reservations/reservationsApi";
import { paymentMethodLabel, type MealCard } from "../../lib/mealCards";
import { isLocalId } from "../../lib/offline/localOrder";
import {
  cashSuggestions,
  nextShareKurus,
  parseKurus,
  pickedKurus,
  pickedUnits,
  toKurus,
} from "../../pages/pos/paymentMath";
import { computeChangeDue, isTenderSufficient } from "../../pages/pos/posCart";
import {
  PaymentMethod,
  type PayItemEntry,
  type RoomChargeTarget,
} from "../../types";
import Input from "../ui/Input";
import PhoneInput from "../ui/PhoneInput";
import AccountCustomerPicker from "./AccountCustomerPicker";
import DepositSection from "./DepositSection";
import LoyaltySection from "./LoyaltySection";
import MealCardPicker from "./MealCardPicker";
import NumericKeypad from "./NumericKeypad";
import RoomGuestPicker from "./RoomGuestPicker";
import { rewardsHere } from "../../features/nativeApp/appPages";

/** A bill that can be paid on this screen. */
export interface PayBill {
  id: string;
  label: string;
  /** Still owed, as last known to the till. */
  due: number;
  /** Shown while the server's own lines are not at hand (offline). */
  lines: { name: string; quantity: number; total: number }[];
}

export interface PaymentRequest {
  orderId: string;
  /** What is taken now; never more than what is owed. */
  amount: number;
  method: PaymentMethod;
  /** Set when certain lines are paid. */
  items?: PayItemEntry[];
  transactionId?: string;
  customerPhone?: string;
  customerId?: string;
  roomCharge?: RoomChargeTarget;
  notes?: string;
}

interface PaymentScreenProps {
  bills: PayBill[];
  activeId: string;
  onSelectBill: (orderId: string) => void;
  /**
   * Takes the money. Resolves true once it is recorded and `bills` shows what
   * is left, false when nothing was taken.
   */
  onPay: (request: PaymentRequest) => Promise<boolean>;
  /** A bill that owes nothing is closed instead of paid. */
  onCloseBill: (orderId: string) => void;
  closing?: boolean;
  onDone: () => void;
  onDepositApplied: (result: ApplyDepositResult) => void;
  /** What the guest is about to pay, for the customer display. */
  onAmountChange?: (amount: number) => void;
  mealCards?: MealCard[];
  roomChargeEnabled?: boolean;
  /** Card payments go to the connected card terminal by themselves. */
  terminalActive?: boolean;
}

const MODES = ["all", "items", "people", "amount"] as const;
type Mode = (typeof MODES)[number];

const ICONS: Partial<Record<PaymentMethod, LucideIcon>> = {
  [PaymentMethod.CASH]: Banknote,
  [PaymentMethod.CARD]: CreditCard,
  [PaymentMethod.MEAL_OTHER]: UtensilsCrossed,
  [PaymentMethod.ACCOUNT]: BookOpen,
  [PaymentMethod.DIGITAL]: Smartphone,
  [PaymentMethod.ROOM]: BedDouble,
};

/** These are charged to one person's account, not against lines of a bill. */
const NOT_BY_ITEM: PaymentMethod[] = [
  PaymentMethod.ACCOUNT,
  PaymentMethod.ROOM,
];

const heading = "text-sm font-semibold text-slate-700";

/**
 * Taking money, all of it on one screen: how much on the left (everything,
 * certain lines, a person's share, any amount), how on the right.
 */
const PaymentScreen = ({
  bills,
  activeId,
  onSelectBill,
  onPay,
  onCloseBill,
  closing = false,
  onDone,
  onDepositApplied,
  onAmountChange,
  mealCards = [],
  roomChargeEnabled = false,
  terminalActive = false,
}: PaymentScreenProps) => {
  const { t } = useTranslation("pos");
  const formatPrice = useFormatCurrency();
  const money = (kurus: number) => formatPrice(kurus / 100);

  const bill = bills.find((b) => b.id === activeId);
  const {
    data: payable,
    isFetching,
    refetch,
  } = usePayableItems(bill && !isLocalId(activeId) ? activeId : null);

  const [mode, setMode] = useState<Mode>("all");
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [people, setPeople] = useState({ all: 2, left: 2 });
  const [typed, setTyped] = useState("");
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [tendered, setTendered] = useState("");
  const [pickedCard, setPickedCard] = useState<MealCard | null>(null);
  const [customerId, setCustomerId] = useState<string>();
  const [room, setRoom] = useState<RoomChargeTarget | null>(null);
  const [details, setDetails] = useState({
    transactionId: "",
    phone: "",
    payer: "",
  });
  const [showDetails, setShowDetails] = useState(false);
  const [paying, setPaying] = useState(false);
  // Flips within the same tap, before React shows the button as busy.
  const inflight = useRef(false);

  // The next payment starts with nothing picked: a second tap on the button
  // must never take money the cashier did not ask for.
  const startNextPayment = () => {
    setPicks({});
    setTyped("");
    setMethod(null);
    setTendered("");
    setPickedCard(null);
    setCustomerId(undefined);
    setRoom(null);
    setDetails({ transactionId: "", phone: "", payer: "" });
    setShowDetails(false);
  };
  useEffect(() => {
    startNextPayment();
    setMode("all");
    setPeople({ all: 2, left: 2 });
  }, [activeId]);

  const dueKurus = toKurus(bill?.due ?? 0);
  const items = payable?.items ?? [];
  const typedKurus = parseKurus(typed);
  const amountKurus = {
    all: dueKurus,
    items: Math.min(pickedKurus(items, picks), dueKurus),
    people: nextShareKurus(dueKurus, people.left),
    amount: typedKurus > 0 && typedKurus <= dueKurus ? typedKurus : 0,
  }[mode];
  const typedTooMuch = mode === "amount" && typed !== "" && amountKurus === 0;
  const amount = amountKurus / 100;
  useEffect(() => {
    onAmountChange?.(amount > 0 ? amount : dueKurus / 100);
  }, [amount, dueKurus, onAmountChange]);

  const isCash = method === PaymentMethod.CASH;
  const isMeal = method === PaymentMethod.MEAL_OTHER;
  const mealCard = mealCards.length === 1 ? mealCards[0] : pickedCard;
  const tenderedAmount = (parseKurus(tendered) || 0) / 100;
  const cashShort =
    isCash && tendered !== "" && !isTenderSufficient(amount, tenderedAmount);

  const ready =
    amountKurus > 0 &&
    !!method &&
    !cashShort &&
    !(isMeal && !mealCard) &&
    !(method === PaymentMethod.ACCOUNT && !customerId) &&
    !(method === PaymentMethod.ROOM && !room) &&
    // Lines on screen may already be paid until the fresh ones are in.
    !(mode === "items" && isFetching);

  const chooseMode = (next: Mode) => {
    setMode(next);
    if (next === "items" && method && NOT_BY_ITEM.includes(method))
      setMethod(null);
  };

  const collect = async () => {
    if (!ready || !method || inflight.current) return;
    inflight.current = true;
    setPaying(true);
    try {
      const paid = await onPay({
        orderId: activeId,
        amount,
        method: isMeal ? (mealCard as unknown as PaymentMethod) : method,
        ...(mode === "items" && {
          items: items
            .map((i) => ({
              orderItemId: i.orderItemId,
              quantity: pickedUnits(picks, i),
            }))
            .filter((i) => i.quantity > 0),
        }),
        transactionId: isCash
          ? undefined
          : details.transactionId.trim() || undefined,
        customerPhone: details.phone || undefined,
        customerId: method === PaymentMethod.ACCOUNT ? customerId : undefined,
        ...(method === PaymentMethod.ROOM && room ? { roomCharge: room } : {}),
        notes: details.payer.trim() || undefined,
      });
      if (!paid) return;
      if (mode === "people")
        setPeople((p) => ({ ...p, left: Math.max(1, p.left - 1) }));
      startNextPayment();
      if (payable) await refetch();
    } finally {
      inflight.current = false;
      setPaying(false);
    }
  };

  const methods: { value: PaymentMethod; label: string }[] = [
    { value: PaymentMethod.CASH, label: t("payment.methods.cash") },
    { value: PaymentMethod.CARD, label: t("payment.methods.card") },
    ...(mealCards.length > 0
      ? [
          {
            value: PaymentMethod.MEAL_OTHER,
            label: t("payment.mealCard.title"),
          },
        ]
      : []),
    { value: PaymentMethod.ACCOUNT, label: t("payment.methods.account") },
    { value: PaymentMethod.DIGITAL, label: t("payment.methods.digital") },
    ...(roomChargeEnabled
      ? [{ value: PaymentMethod.ROOM, label: t("payment.methods.room") }]
      : []),
  ];

  const tabs = bills.length > 1 && (
    <div
      className="flex shrink-0 gap-2 overflow-x-auto [scrollbar-width:none]"
      role="group"
    >
      {bills.map((b) => (
        <button
          key={b.id}
          type="button"
          aria-pressed={b.id === activeId}
          disabled={paying}
          onClick={() => onSelectBill(b.id)}
          className={`h-11 shrink-0 rounded-btn border px-3 text-sm font-medium ${
            b.id === activeId
              ? "border-primary-600 bg-primary-50 text-primary-800"
              : "border-slate-200 bg-white text-slate-700"
          }`}
        >
          {b.label} · <span className="tabular-nums">{formatPrice(b.due)}</span>
        </button>
      ))}
    </div>
  );

  if (!bill || dueKurus <= 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
        {tabs}
        <div className="m-auto grid max-w-sm justify-items-center gap-4 text-center">
          <CheckCircle2 className="h-12 w-12 text-teal-700" aria-hidden />
          <p className="text-lg font-semibold text-slate-900">
            {t(bill ? "screen.payment.nothingDue" : "progressive.fullyPaid")}
          </p>
          <button
            type="button"
            disabled={closing}
            onClick={() => (bill ? onCloseBill(bill.id) : onDone())}
            className="btn-main min-h-12 px-6 disabled:opacity-45"
          >
            {t(bill ? "bills.close" : "screen.ok")}
          </button>
        </div>
      </div>
    );
  }

  const lineRow = (
    name: string,
    detail: string,
    quantity: number,
    total: string,
    paid: boolean,
  ) => (
    <>
      <span className="font-semibold tabular-nums">{quantity}</span>
      <span className="min-w-0 break-words leading-tight">
        {name}
        {detail && (
          <span className="block text-xs text-slate-600">{detail}</span>
        )}
      </span>
      <span className="flex items-center gap-1.5 tabular-nums">
        {paid && <Check className="h-4 w-4 text-teal-700" aria-hidden />}
        {total}
      </span>
    </>
  );
  const lineClass =
    "grid min-h-11 grid-cols-[2rem_1fr_auto] items-center gap-1 py-1";

  const lines = (
    <ul className="divide-y divide-slate-100">
      {payable
        ? items.map((item) => {
            const detail = [
              item.isCombo ? (item.comboItems ?? []).join(" + ") : "",
              item.modifierLabels.join(", "),
              item.paidQuantity > 0
                ? t("progressive.unitsRemaining", {
                    paid: item.paidQuantity,
                    total: item.quantity,
                  })
                : "",
              item.reservedQuantity > 0
                ? t("progressive.reserved", { count: item.reservedQuantity })
                : "",
            ]
              .filter(Boolean)
              .join(" · ");
            const name = item.productName ?? "—";
            const picked = pickedUnits(picks, item);
            const isPaid =
              item.remainingQuantity === 0 && item.paidQuantity > 0;
            if (mode !== "items" || item.remainingQuantity === 0) {
              return (
                <li
                  key={item.orderItemId}
                  className={`${lineClass} ${item.remainingQuantity === 0 ? "text-slate-500" : ""}`}
                >
                  {lineRow(
                    name,
                    detail,
                    item.quantity,
                    // The server prices what is left, so a paid line has no amount.
                    isPaid ? "" : formatPrice(Number(item.itemTotal)),
                    isPaid,
                  )}
                </li>
              );
            }
            const step = (by: number) =>
              setPicks((p) => ({
                ...p,
                [item.orderItemId]: Math.max(
                  0,
                  Math.min(item.remainingQuantity, picked + by),
                ),
              }));
            return (
              <li
                key={item.orderItemId}
                className={`flex min-h-12 items-center gap-2 py-1 ${picked > 0 ? "bg-teal-50" : ""}`}
              >
                <span className="min-w-0 flex-1 break-words leading-tight">
                  {name}
                  <span className="block text-xs text-slate-600">
                    {[detail, formatPrice(Number(item.unitTotal))]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`- ${name}`}
                  disabled={picked === 0}
                  onClick={() => step(-1)}
                  className="grid h-11 w-11 place-items-center rounded-btn border border-slate-200 bg-white disabled:opacity-30"
                >
                  <Minus className="h-4 w-4" aria-hidden />
                </button>
                <span className="w-12 text-center font-semibold tabular-nums">
                  {picked}/{item.remainingQuantity}
                </span>
                <button
                  type="button"
                  aria-label={`+ ${name}`}
                  disabled={picked >= item.remainingQuantity}
                  onClick={() => step(1)}
                  className="grid h-11 w-11 place-items-center rounded-btn bg-primary-600 text-white disabled:opacity-30"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                </button>
              </li>
            );
          })
        : bill.lines.map((line, i) => (
            <li key={i} className={lineClass}>
              {lineRow(
                line.name,
                "",
                line.quantity,
                formatPrice(line.total),
                false,
              )}
            </li>
          ))}
    </ul>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)] md:overflow-hidden">
      {/* How much */}
      <section
        aria-label={t("screen.payment.howMuch")}
        className="flex min-h-0 shrink-0 flex-col gap-3 p-3 md:shrink md:border-e md:border-slate-200"
      >
        {tabs}
        <div
          className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4"
          role="group"
        >
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              // Part of a bill can only be taken with the server there to agree.
              disabled={paying || (m !== "all" && !payable)}
              onClick={() => chooseMode(m)}
              className={`h-12 rounded-btn border px-2 text-sm font-semibold disabled:opacity-40 ${
                mode === m
                  ? "border-primary-600 bg-primary-50 text-primary-800"
                  : "border-slate-200 bg-white text-slate-800 hover:border-slate-300"
              }`}
            >
              {t(`screen.payment.mode.${m}`)}
            </button>
          ))}
        </div>

        {mode === "people" && (
          <div className="flex shrink-0 items-center justify-between gap-3 rounded-2xl bg-slate-100 px-3 py-2">
            <span className="font-medium text-slate-900">
              {people.left === people.all
                ? t("screen.payment.howManyPeople")
                : t("screen.payment.personOf", {
                    n: people.all - people.left + 1,
                    all: people.all,
                  })}
            </span>
            {people.left === people.all && (
              <span className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={t("charges.guestsLess")}
                  disabled={people.all <= 2}
                  onClick={() =>
                    setPeople({ all: people.all - 1, left: people.all - 1 })
                  }
                  className="grid h-11 w-11 place-items-center rounded-btn border border-slate-200 bg-white disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" aria-hidden />
                </button>
                <span className="w-8 text-center text-lg font-bold tabular-nums">
                  {people.all}
                </span>
                <button
                  type="button"
                  aria-label={t("charges.guestsMore")}
                  disabled={people.all >= 50}
                  onClick={() =>
                    setPeople({ all: people.all + 1, left: people.all + 1 })
                  }
                  className="grid h-11 w-11 place-items-center rounded-btn border border-slate-200 bg-white disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                </button>
              </span>
            )}
          </div>
        )}
        {mode === "amount" && (
          <div className="grid shrink-0 gap-2 sm:max-w-sm">
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              inputMode="none"
              autoFocus
              aria-label={t("screen.payment.mode.amount")}
              aria-invalid={typedTooMuch}
              placeholder={bill.due.toFixed(2)}
              className="h-14 rounded-2xl border-2 border-slate-200 bg-white px-3 text-end text-2xl font-bold tabular-nums"
            />
            {typedTooMuch && (
              <p role="alert" className="text-sm text-rose-700">
                {t("payment.mealCard.amountInvalid", {
                  total: formatPrice(bill.due),
                })}
              </p>
            )}
            <NumericKeypad
              value={typed}
              onChange={setTyped}
              ariaLabel={t("screen.payment.mode.amount")}
            />
          </div>
        )}
        {mode === "items" && (
          <button
            type="button"
            onClick={() =>
              setPicks(
                Object.fromEntries(
                  items.map((i) => [i.orderItemId, i.remainingQuantity]),
                ),
              )
            }
            className="h-9 shrink-0 self-end text-sm font-medium text-slate-700 underline underline-offset-2"
          >
            {t("screen.payment.pickAll")}
          </button>
        )}

        <div
          className={`min-h-0 md:block md:flex-1 md:overflow-y-auto ${
            mode === "items" ? "" : "hidden"
          }`}
        >
          {lines}
        </div>

        <dl className="grid shrink-0 grid-cols-[1fr_auto] gap-y-0.5 border-t border-slate-200 pt-2 text-sm text-slate-600 [&>dd]:text-end [&>dd]:tabular-nums">
          {payable && Number(payable.paidAmount) > 0 && (
            <>
              <dt>{t("total")}</dt>
              <dd>{formatPrice(Number(payable.finalAmount))}</dd>
              {payable.payments.map((p) => (
                <div
                  key={p.id}
                  className="contents [&>dd]:text-end [&>dd]:tabular-nums"
                >
                  <dt>
                    {[paymentMethodLabel(p.method, t), p.notes]
                      .filter(Boolean)
                      .join(" · ")}
                  </dt>
                  <dd>−{formatPrice(Number(p.amount))}</dd>
                </div>
              ))}
            </>
          )}
          <dt className="text-base font-medium text-slate-900">
            {t("billSplit.remaining")}
          </dt>
          <dd
            className="text-xl font-bold text-slate-900"
            data-testid="pay-due"
          >
            {formatPrice(bill.due)}
          </dd>
        </dl>
      </section>

      {/* How */}
      <section
        aria-label={t("payment.method")}
        // On a phone its parts sit straight in the scrolling page, so that the bar
        // at the bottom stays in sight and never lies over the methods for good.
        className="contents md:flex md:min-h-0 md:flex-col"
      >
        <div className="grid shrink-0 grow content-start gap-3 p-3 md:min-h-0 md:shrink md:basis-0 md:overflow-y-auto">
          <div
            className="grid grid-cols-3 gap-2"
            role="group"
            aria-label={t("payment.method")}
          >
            {methods.map(({ value, label }) => {
              const Icon = ICONS[value] ?? Banknote;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={method === value}
                  disabled={
                    paying || (mode === "items" && NOT_BY_ITEM.includes(value))
                  }
                  onClick={() => {
                    setMethod(value);
                    setTendered("");
                  }}
                  className={`flex h-[3.75rem] flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-1 text-sm font-semibold leading-tight disabled:opacity-35 ${
                    method === value
                      ? "border-teal-700 bg-teal-50 text-teal-900"
                      : "border-slate-200 bg-white text-slate-800 hover:border-slate-300"
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden />
                  {label}
                </button>
              );
            })}
          </div>

          {isCash && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`${heading} me-auto`}>
                  {t("payment.amountTendered")}
                </span>
                {cashSuggestions(amountKurus).map((note) => (
                  <button
                    key={note}
                    type="button"
                    onClick={() => setTendered(String(note))}
                    className="h-11 rounded-btn border border-slate-200 bg-white px-3 text-sm font-semibold tabular-nums hover:border-slate-300"
                  >
                    {formatPrice(note)}
                  </button>
                ))}
              </div>
              <NumericKeypad
                value={tendered}
                onChange={setTendered}
                ariaLabel={t("payment.amountTendered")}
              />
            </>
          )}
          {isMeal && (
            <div className="grid gap-2">
              {mealCards.length > 1 && (
                <>
                  <p className={heading}>{t("payment.mealCard.pick")}</p>
                  <MealCardPicker
                    cards={mealCards}
                    value={mealCard}
                    onChange={setPickedCard}
                  />
                </>
              )}
              <p className="text-xs text-slate-600">
                {t("payment.mealCard.note")}
              </p>
              {mode !== "amount" && payable && (
                <button
                  type="button"
                  onClick={() => chooseMode("amount")}
                  className="h-9 justify-self-start text-sm font-medium text-slate-800 underline underline-offset-2"
                >
                  {t("screen.payment.cardNotEnough")}
                </button>
              )}
            </div>
          )}
          {method === PaymentMethod.ACCOUNT && (
            <AccountCustomerPicker
              value={customerId}
              amount={amount}
              onChange={(c) => setCustomerId(c?.id)}
            />
          )}
          {method === PaymentMethod.ROOM && (
            <div className="grid gap-1.5">
              <p className={heading}>{t("payment.room.pick")}</p>
              <RoomGuestPicker value={room} onChange={setRoom} />
              <p className="text-xs text-slate-600">
                {t("payment.room.note")}
              </p>
            </div>
          )}
          {method === PaymentMethod.CARD && (
            <p className="text-xs text-slate-600">
              {t(
                terminalActive && mode !== "items"
                  ? "screen.payment.cardOnTerminal"
                  : "screen.payment.cardByHand",
              )}
            </p>
          )}

          <DepositSection orderId={activeId} onApplied={onDepositApplied} />
          {payable && rewardsHere() && (
            <LoyaltySection
              orderId={activeId}
              total={bill.due}
              onPaid={(r) =>
                onDepositApplied({
                  ...r,
                  appliedAmount: "0",
                  leftoverToRefund: "0",
                })
              }
            />
          )}
          {showDetails ? (
            <div className="grid gap-3 rounded-2xl border border-slate-200 p-3">
              <PhoneInput
                value={details.phone}
                onChange={(phone) => setDetails((d) => ({ ...d, phone }))}
                label={t("payment.customerPhone")}
              />
              <Input
                label={t("progressive.customerLabel")}
                placeholder={t("progressive.customerLabelPlaceholder")}
                maxLength={120}
                value={details.payer}
                onChange={(e) =>
                  setDetails((d) => ({ ...d, payer: e.target.value }))
                }
              />
              {!isCash && (
                <Input
                  label={t("payment.transactionIdLabel")}
                  placeholder={t("payment.transactionIdPlaceholder")}
                  maxLength={128}
                  value={details.transactionId}
                  onChange={(e) =>
                    setDetails((d) => ({ ...d, transactionId: e.target.value }))
                  }
                />
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowDetails(true)}
              className="h-11 rounded-btn border border-slate-200 bg-white px-3 text-start text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              {t("screen.payment.details")}
            </button>
          )}
        </div>

        <div className="sticky bottom-0 grid shrink-0 gap-2 border-t border-slate-200 bg-white p-3">
          {isCash && tendered !== "" && (
            <div
              role="status"
              className={`flex items-baseline justify-between text-sm font-medium ${
                cashShort ? "text-rose-700" : "text-slate-700"
              }`}
            >
              <span>
                {t("payment.amountTendered")}{" "}
                <span className="tabular-nums">
                  {formatPrice(tenderedAmount)}
                </span>
              </span>
              <span>
                {cashShort ? (
                  t("payment.insufficientCash")
                ) : (
                  <>
                    {t("payment.changeDue")}{" "}
                    <strong
                      className="text-2xl tabular-nums text-slate-900"
                      data-testid="change"
                    >
                      {formatPrice(computeChangeDue(amount, tenderedAmount))}
                    </strong>
                  </>
                )}
              </span>
            </div>
          )}
          {amountKurus > 0 && amountKurus < dueKurus && (
            <p
              className="flex justify-between text-sm text-slate-600"
              data-testid="pay-rest"
            >
              <span>{t("screen.payment.leftAfter")}</span>
              <span className="tabular-nums">
                {money(dueKurus - amountKurus)}
              </span>
            </p>
          )}
          <button
            type="button"
            data-testid="collect"
            onClick={() => void collect()}
            disabled={!ready || paying}
            aria-busy={paying}
            className="btn-main min-h-14 px-3 text-lg disabled:opacity-45"
          >
            {amountKurus === 0
              ? t(
                  mode === "items"
                    ? "screen.payment.pickLines"
                    : "screen.payment.enterAmount",
                )
              : !method
                ? `${money(amountKurus)} · ${t("screen.payment.pickMethod")}`
                : t("screen.payment.collect", { amount: money(amountKurus) })}
          </button>
        </div>
      </section>
    </div>
  );
};

export default PaymentScreen;
