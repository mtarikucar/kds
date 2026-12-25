import { isMealVoucher } from "../../../common/constants/order-status.enum";
import { apportionDiscount } from "../../orders/services/fiscal-line-builder";
import { AccountCodes, AccountKey } from "./account-codes";

/**
 * Double-entry vouchers ("fiş") for the accounting-program export. Pure
 * arithmetic in integer kuruş; every voucher balances to the kuruş or
 * `makeVoucher` throws, so a file that an accounting program would refuse is
 * never written.
 */

export type VoucherKind =
  | "SALES"
  | "MEAL_CARD_SALES"
  | "PLATFORM_SALES"
  | "HOTEL_SALES"
  | "COLLECTION"
  | "PURCHASE"
  | "PURCHASE_RETURN"
  | "SUPPLIER_PAYMENT"
  | "EXPENSE"
  | "BANK_DEPOSIT";

export interface JournalLine {
  account: string;
  description: string;
  debit: number;
  credit: number;
}

export interface Voucher {
  kind: VoucherKind;
  /** Restaurant-local day, YYYY-MM-DD. */
  date: string;
  description: string;
  documentNo?: string;
  lines: JournalLine[];
}

const debit = (account: string, description: string, cents: number) => ({
  account,
  description,
  debit: cents,
  credit: 0,
});
const credit = (account: string, description: string, cents: number) => ({
  account,
  description,
  debit: 0,
  credit: cents,
});

export function voucherTotal(v: Voucher): number {
  return v.lines.reduce((s, l) => s + l.debit, 0);
}

function makeVoucher(v: Voucher): Voucher {
  const lines = v.lines.filter((l) => l.debit !== 0 || l.credit !== 0);
  const difference = lines.reduce((s, l) => s + l.debit - l.credit, 0);
  if (difference !== 0) {
    throw new Error(
      `Unbalanced ${v.kind} voucher on ${v.date}: ${difference} kuruş`,
    );
  }
  return { ...v, lines };
}

/* ------------------------------------------------------------------ sales */

export type SalesKind = Extract<
  VoucherKind,
  "SALES" | "MEAL_CARD_SALES" | "PLATFORM_SALES" | "HOTEL_SALES"
>;

export interface PaidOrder {
  day: string;
  /** Set when a delivery platform took the order (and the money). */
  source: string | null;
  finalCents: number;
  /** KDV-inclusive value of the bill per KDV rate, before the discount. */
  itemsByRate: Map<number, number>;
  discountCents: number;
  /** Cover, service and delivery fees; the discount does not touch them. */
  chargesByRate: Map<number, number>;
  payments: Array<{ method: string; cents: number }>;
}

const SALES_KINDS: Record<SalesKind, string> = {
  SALES: "Günlük satış",
  MEAL_CARD_SALES: "Yemek kartı satışları",
  PLATFORM_SALES: "Paket servis platformu satışları",
  HOTEL_SALES: "Otel oda hesabına satışlar",
};

const TENDERS: Record<string, { account: AccountKey; label: string }> = {
  CASH: { account: "cash", label: "Nakit" },
  CARD: { account: "cardReceivable", label: "Kredi kartı" },
  DIGITAL: { account: "cardReceivable", label: "Online ödeme" },
  ACCOUNT: { account: "customers", label: "Cari hesap" },
  LOYALTY: { account: "loyalty", label: "Puanla ödeme" },
  ROOM: { account: "hotel", label: "Oda hesabı" },
  UNPAID: { account: "customers", label: "Tahsil edilmemiş" },
};

interface Slice {
  kind: SalesKind;
  tender: string;
  cents: number;
}

/** Value of the bill per KDV rate, adding up to exactly what was charged. */
function chargedByRate(order: PaidOrder): Map<number, number> {
  const rates = [...order.itemsByRate.keys()];
  const values = rates.map((r) => order.itemsByRate.get(r)!);
  const off = apportionDiscount(values, order.discountCents);
  const out = new Map(rates.map((r, i) => [r, values[i] - off[i]]));
  for (const [rate, cents] of order.chargesByRate) {
    out.set(rate, (out.get(rate) ?? 0) + cents);
  }
  const gap = order.finalCents - [...out.values()].reduce((a, b) => a + b, 0);
  // A platform's own fee is not itemised; the invoice books it at 20% too.
  if (gap > 0) out.set(20, (out.get(20) ?? 0) + gap);
  if (gap < 0) {
    const keys = [...out.keys()];
    const less = apportionDiscount([...out.values()], -gap);
    keys.forEach((k, i) => out.set(k, out.get(k)! - less[i]));
  }
  return out;
}

/** Who owes or paid the bill, in slices that add up to the bill. */
function paidSlices(order: PaidOrder): { slices: Slice[]; unpaid: number } {
  if (order.source) {
    return {
      slices: [
        {
          kind: "PLATFORM_SALES",
          tender: order.source,
          cents: order.finalCents,
        },
      ],
      unpaid: 0,
    };
  }
  const slices = order.payments
    .filter((p) => p.cents > 0)
    .map(
      (p): Slice => ({
        kind: isMealVoucher(p.method)
          ? "MEAL_CARD_SALES"
          : p.method === "ROOM"
            ? "HOTEL_SALES"
            : "SALES",
        tender: p.method,
        cents: p.cents,
      }),
    );
  const gap = order.finalCents - slices.reduce((s, x) => s + x.cents, 0);
  // Payments may miss the bill by a kuruş when guests split it.
  if (Math.abs(gap) <= 1 && slices.length > 0) {
    slices.reduce((a, b) => (b.cents > a.cents ? b : a)).cents += gap;
    return { slices, unpaid: 0 };
  }
  if (gap > 0) slices.push({ kind: "SALES", tender: "UNPAID", cents: gap });
  if (gap < 0) {
    const less = apportionDiscount(
      slices.map((s) => s.cents),
      -gap,
    );
    slices.forEach((s, i) => (s.cents -= less[i]));
  }
  return { slices, unpaid: Math.max(0, gap) };
}

/**
 * One voucher per day and kind of sale. Meal-card, platform and hotel sales
 * stay apart because their own invoices document them: the accountant can
 * leave those vouchers out where the invoice is booked instead.
 */
export function salesVouchers(
  orders: PaidOrder[],
  codes: AccountCodes,
  tenderLabel: (method: string) => string,
): { vouchers: Voucher[]; unpaid: { count: number; cents: number } } {
  type Bucket = {
    tenders: Map<string, number>;
    net: Map<number, number>;
    vat: Map<number, number>;
  };
  const days = new Map<string, Map<SalesKind, Bucket>>();
  const unpaid = { count: 0, cents: 0 };

  for (const order of orders) {
    if (order.finalCents <= 0) continue;
    const { slices, unpaid: open } = paidSlices(order);
    if (open > 0) {
      unpaid.count += 1;
      unpaid.cents += open;
    }
    const left = chargedByRate(order);
    for (const slice of slices) {
      const rates = [...left.keys()];
      const share = apportionDiscount([...left.values()], slice.cents);
      rates.forEach((r, i) => left.set(r, left.get(r)! - share[i]));
      // A write-off is not a sale: nobody paid it and no document exists.
      if (slice.tender === "HOUSE") continue;

      const kinds = days.get(order.day) ?? new Map<SalesKind, Bucket>();
      days.set(order.day, kinds);
      const bucket: Bucket = kinds.get(slice.kind) ?? {
        tenders: new Map(),
        net: new Map(),
        vat: new Map(),
      };
      kinds.set(slice.kind, bucket);
      add(bucket.tenders, slice.tender, slice.cents);
      rates.forEach((rate, i) => {
        const vat = Math.round((share[i] * rate) / (100 + rate));
        add(bucket.vat, rate, vat);
        add(bucket.net, rate, share[i] - vat);
      });
    }
  }

  const vouchers: Voucher[] = [];
  for (const [date, kinds] of days) {
    for (const kind of Object.keys(SALES_KINDS) as SalesKind[]) {
      const bucket = kinds.get(kind);
      if (!bucket) continue;
      const lines: JournalLine[] = [];
      for (const [tender, cents] of bucket.tenders) {
        const known = TENDERS[tender];
        const account =
          kind === "MEAL_CARD_SALES"
            ? codes.mealCards
            : kind === "PLATFORM_SALES"
              ? codes.platforms
              : codes[known?.account ?? "customers"];
        lines.push(debit(account, known?.label ?? tenderLabel(tender), cents));
      }
      for (const rate of [...bucket.net.keys()].sort((a, b) => a - b)) {
        lines.push(
          credit(
            codes[rateKey("sales", rate)],
            `Satış %${rate} KDV matrahı`,
            bucket.net.get(rate)!,
          ),
          credit(
            codes[rateKey("salesVat", rate)],
            `Hesaplanan KDV %${rate}`,
            bucket.vat.get(rate)!,
          ),
        );
      }
      vouchers.push(
        makeVoucher({ kind, date, description: SALES_KINDS[kind], lines }),
      );
    }
  }
  return { vouchers, unpaid };
}

/** Food is sold at 1, 10 or 20%; an old rate goes with the nearest above. */
function rateKey(prefix: "sales" | "salesVat", rate: number): AccountKey {
  return `${prefix}${rate <= 1 ? 1 : rate <= 10 ? 10 : 20}` as AccountKey;
}

function add<K>(map: Map<K, number>, key: K, cents: number) {
  map.set(key, (map.get(key) ?? 0) + cents);
}

/* --------------------------------------------------------- everything else */

export function collectionVoucher(
  row: { date: string; customer: string; method: string; cents: number },
  codes: AccountCodes,
): Voucher {
  const text = `Cari tahsilat: ${row.customer}`;
  const tender = TENDERS[row.method] ?? TENDERS.CARD;
  return makeVoucher({
    kind: "COLLECTION",
    date: row.date,
    description: text,
    lines: [
      debit(codes[tender.account], text, row.cents),
      credit(codes.customers, text, row.cents),
    ],
  });
}

export function purchaseVoucher(
  row: {
    date: string;
    number: string;
    supplier: string;
    supplierCode: string | null;
    netCents: number;
    vatCents: number;
    totalCents: number;
  },
  codes: AccountCodes,
): Voucher {
  const text = `${row.supplier} ${row.number} alış faturası`;
  return makeVoucher({
    kind: "PURCHASE",
    date: row.date,
    documentNo: row.number,
    description: text,
    lines: [
      debit(codes.goods, text, row.netCents),
      debit(codes.inputVat, `İndirilecek KDV ${row.number}`, row.vatCents),
      credit(row.supplierCode ?? codes.suppliers, text, row.totalCents),
    ],
  });
}

export function purchaseReturnVoucher(
  row: {
    date: string;
    number: string;
    documentNo?: string;
    supplier: string;
    supplierCode: string | null;
    netCents: number;
    vatCents: number;
    totalCents: number;
  },
  codes: AccountCodes,
): Voucher {
  const text = `${row.supplier} ${row.number} faturasından iade`;
  return makeVoucher({
    kind: "PURCHASE_RETURN",
    date: row.date,
    documentNo: row.documentNo,
    description: text,
    lines: [
      debit(row.supplierCode ?? codes.suppliers, text, row.totalCents),
      credit(codes.goods, text, row.netCents),
      credit(codes.returnVat, `Alış iadesi KDV ${row.number}`, row.vatCents),
    ],
  });
}

/** Where money that left the restaurant came from. */
function paidFrom(method: string | null, codes: AccountCodes): string {
  if (method === "CASH") return codes.cash;
  if (method === "BANK_TRANSFER") return codes.bank;
  if (method === "CARD") return codes.businessCard;
  return codes.otherPayable;
}

export function supplierPaymentVoucher(
  row: {
    date: string;
    supplier: string;
    supplierCode: string | null;
    number: string;
    method: string;
    cents: number;
  },
  codes: AccountCodes,
): Voucher {
  const text = `${row.supplier} ${row.number} ödemesi`;
  return makeVoucher({
    kind: "SUPPLIER_PAYMENT",
    date: row.date,
    description: text,
    lines: [
      debit(row.supplierCode ?? codes.suppliers, text, row.cents),
      credit(paidFrom(row.method, codes), text, row.cents),
    ],
  });
}

const EXPENSE_ACCOUNTS: Record<string, AccountKey> = {
  RENT: "expenseRent",
  SALARY: "expenseSalary",
  UTILITIES: "expenseUtilities",
  SUPPLIES: "expenseSupplies",
  MAINTENANCE: "expenseMaintenance",
  MARKETING: "expenseMarketing",
  TAX: "expenseTax",
};

export function expenseVoucher(
  row: {
    date: string;
    category: string;
    description: string;
    method: string | null;
    totalCents: number;
    vatCents: number;
  },
  codes: AccountCodes,
): Voucher {
  return makeVoucher({
    kind: "EXPENSE",
    date: row.date,
    description: row.description,
    lines: [
      debit(
        codes[EXPENSE_ACCOUNTS[row.category] ?? "expenseOther"],
        row.description,
        row.totalCents - row.vatCents,
      ),
      debit(codes.inputVat, "İndirilecek KDV", row.vatCents),
      credit(paidFrom(row.method, codes), row.description, row.totalCents),
    ],
  });
}

export function bankDepositVoucher(
  row: { date: string; cents: number },
  codes: AccountCodes,
): Voucher {
  const text = "Kasadan bankaya yatan";
  return makeVoucher({
    kind: "BANK_DEPOSIT",
    date: row.date,
    description: text,
    lines: [
      debit(codes.bank, text, row.cents),
      credit(codes.cash, text, row.cents),
    ],
  });
}
