import { BadRequestException, ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { combosTouched, isDivisibleCombo, pickCombos } from "./combo-units";

/**
 * What each unit on a bill costs its payer ("Alman usulü"), shared by the
 * till's per-item payment, its payable-items list and the QR self-pay flow so
 * all three always show, charge and book the same amount.
 *
 * Rules:
 *  - Prices are KDV-inclusive, `subtotal` already holds options and tax.
 *  - The order discount, cover charge, service charge and delivery fee are
 *    shared over the items in proportion to their price, so the last payer is
 *    not left with the table's whole service charge.
 *  - The amounts of all open units always add up to exactly what is still due.
 *    Money that was taken without naming items (a cash part-payment) lowers
 *    every open unit's share instead of being collected twice.
 */

type Money = Prisma.Decimal | number | string;

export interface SettleItem {
  id: string;
  productId: string;
  parentOrderItemId?: string | null;
  quantity: number;
  subtotal: Money;
}

export interface SettleOrder<T extends SettleItem = SettleItem> {
  finalAmount: Money;
  orderItems: T[];
}

export interface OpenLine {
  /** Units not paid yet. */
  quantity: number;
  /** What those units cost together, in kuruş. */
  cents: number;
}

export interface PayEntry {
  orderItemId: string;
  quantity: number;
}

export interface PricedEntry extends PayEntry {
  amount: Prisma.Decimal;
}

/** One selectable line in a "who pays what" list; a combo is one line. */
export interface PayableLine<T extends SettleItem = SettleItem> {
  item: T;
  children: T[];
  quantity: number;
  paidQuantity: number;
  reservedQuantity: number;
  remainingQuantity: number;
  /** What the next single unit costs. */
  unitAmount: Prisma.Decimal;
  /** What all remaining units cost together. */
  remainingAmount: Prisma.Decimal;
}

const NO_UNITS: ReadonlyMap<string, number> = new Map();
const toCents = (v: Money) =>
  new Prisma.Decimal(v).mul(100).toDecimalPlaces(0).toNumber();
export const fromCents = (c: number) => new Prisma.Decimal(c).div(100);

/** Differences up to this are rounding, not a real part-payment. */
const ROUNDING_CENTS = 5;

/** Units already paid per item, from loaded COMPLETED allocations. */
export function paidUnits(
  items: Array<{ id: string; orderItemPayments?: Array<{ quantity: number }> }>,
): Map<string, number> {
  return new Map(
    items.map((i) => [
      i.id,
      (i.orderItemPayments ?? []).reduce((s, a) => s + a.quantity, 0),
    ]),
  );
}

export function sumPayments(payments: Array<{ amount: Money }>) {
  return payments.reduce<Prisma.Decimal>(
    (s, p) => s.add(p.amount),
    new Prisma.Decimal(0),
  );
}

/**
 * Share out what is still due over the units nobody paid for yet. Free lines
 * (ikram, combo parents, a 100% discount) have nothing to pay and are left
 * out.
 */
export function openLines(
  order: SettleOrder,
  paidAmount: Money,
  paid: ReadonlyMap<string, number>,
): Map<string, OpenLine> {
  const due = Math.max(0, toCents(order.finalAmount) - toCents(paidAmount));
  const itemsTotal = order.orderItems.reduce<Prisma.Decimal>(
    (s, i) => s.add(i.subtotal),
    new Prisma.Decimal(0),
  );
  const lines = new Map<string, OpenLine>();
  if (due === 0 || itemsTotal.lte(0)) return lines;

  const factor = new Prisma.Decimal(order.finalAmount).div(itemsTotal);
  const open = order.orderItems
    .map((i) => ({
      id: i.id,
      quantity: i.quantity - (paid.get(i.id) ?? 0),
      share: new Prisma.Decimal(i.subtotal).mul(factor).mul(100),
      of: i.quantity,
    }))
    .filter((i) => i.quantity > 0 && i.share.gt(0))
    .map((i) => ({ ...i, share: i.share.mul(i.quantity).div(i.of) }));
  if (open.length === 0) return lines;

  const total = open.reduce((s, i) => s.add(i.share), new Prisma.Decimal(0));
  const scale = total.sub(due).abs().lte(ROUNDING_CENTS)
    ? new Prisma.Decimal(1)
    : new Prisma.Decimal(due).div(total);
  let rest = due;
  let largest = open[0].id;
  for (const i of open) {
    const cents = i.share.mul(scale).toDecimalPlaces(0).toNumber();
    lines.set(i.id, { quantity: i.quantity, cents });
    rest -= cents;
    if (cents > lines.get(largest)!.cents) largest = i.id;
  }
  // The odd kuruş goes on the biggest line, so the bill closes exactly.
  lines.get(largest)!.cents += rest;
  return lines;
}

/** Price `quantity` units of an open line; all of them cost the exact rest. */
function unitsCost(line: OpenLine, quantity: number): number {
  return quantity >= line.quantity
    ? line.cents
    : Math.round((line.cents * quantity) / line.quantity);
}

export function priceEntries(
  open: ReadonlyMap<string, OpenLine>,
  entries: PayEntry[],
): { entries: PricedEntry[]; total: Prisma.Decimal } {
  let total = 0;
  const priced = entries.map((e) => {
    const line = open.get(e.orderItemId);
    const cents = line ? unitsCost(line, e.quantity) : 0;
    total += cents;
    return { ...e, amount: fromCents(cents) };
  });
  return { entries: priced, total: fromCents(total) };
}

/** Spread an amount that is already fixed (a card charge) over its entries. */
export function spreadAmount(
  entries: PricedEntry[],
  amount: Prisma.Decimal,
): PricedEntry[] {
  const total = entries.reduce((s, e) => s + toCents(e.amount), 0);
  const target = toCents(amount);
  if (total === target || entries.length === 0) return entries;
  let rest = target;
  const out = entries.map((e) => {
    const cents =
      total > 0 ? Math.floor((toCents(e.amount) * target) / total) : 0;
    rest -= cents;
    return { ...e, amount: fromCents(cents) };
  });
  out[0] = { ...out[0], amount: out[0].amount.add(fromCents(rest)) };
  return out;
}

function childrenByParent<T extends SettleItem>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const i of items) {
    if (!i.parentOrderItemId) continue;
    const kids = map.get(i.parentOrderItemId) ?? [];
    kids.push(i);
    map.set(i.parentOrderItemId, kids);
  }
  return map;
}

/**
 * Turn the selected lines into the rows that carry the money: a combo line
 * becomes the children of that many whole combos.
 */
export function expandCombos(
  items: SettleItem[],
  entries: PayEntry[],
  paid: ReadonlyMap<string, number>,
  reserved: ReadonlyMap<string, number> = NO_UNITS,
): PayEntry[] {
  const byParent = childrenByParent(items);
  const byId = new Map(items.map((i) => [i.id, i]));
  return entries.flatMap((e) => {
    const kids = byParent.get(e.orderItemId);
    if (!kids?.length) return [e];
    const parent = byId.get(e.orderItemId)!;
    // Not evenly divisible (old rows): the line is paid as one piece.
    const units = isDivisibleCombo(parent.quantity, kids) ? parent.quantity : 1;
    const isPaid = (id: string) => (paid.get(id) ?? 0) > 0;
    const isTaken = (id: string) => isPaid(id) || (reserved.get(id) ?? 0) > 0;
    const picked = pickCombos(units, kids, e.quantity, isTaken);
    if (!picked) {
      if (pickCombos(units, kids, e.quantity, isPaid)) {
        throw new ConflictException(
          "Bu menü için misafir şu an telefonundan ödeme yapıyor. Ödeme bitince (en fazla 15 dakika) tekrar deneyin.",
        );
      }
      throw new BadRequestException("Bu menünün ödenmemiş adedi kalmadı.");
    }
    return picked.map((k) => ({ orderItemId: k.id, quantity: k.quantity }));
  });
}

/** The bill as a list of lines people can pick to pay. */
export function payableLines<T extends SettleItem>(
  order: SettleOrder<T>,
  paidAmount: Money,
  paid: ReadonlyMap<string, number>,
  reserved: ReadonlyMap<string, number> = NO_UNITS,
): PayableLine<T>[] {
  const open = openLines(order, paidAmount, paid);
  const byParent = childrenByParent(order.orderItems);
  return order.orderItems
    .filter((i) => !i.parentOrderItemId)
    .map((item) => {
      const children = byParent.get(item.id) ?? [];
      if (children.length === 0) {
        const line = open.get(item.id);
        const unpaid = line?.quantity ?? 0;
        const held = Math.min(unpaid, reserved.get(item.id) ?? 0);
        const remainingQuantity = unpaid - held;
        return {
          item,
          children,
          quantity: item.quantity,
          paidQuantity: item.quantity - unpaid,
          reservedQuantity: held,
          remainingQuantity,
          unitAmount: fromCents(line ? unitsCost(line, 1) : 0),
          remainingAmount: fromCents(
            line ? unitsCost(line, remainingQuantity) : 0,
          ),
        };
      }
      const units = isDivisibleCombo(item.quantity, children)
        ? item.quantity
        : 1;
      const isPaid = (id: string) => (paid.get(id) ?? 0) > 0;
      const isTaken = (id: string) => isPaid(id) || (reserved.get(id) ?? 0) > 0;
      const free = children.some((c) => (open.get(c.id)?.cents ?? 0) > 0);
      const paidQuantity = free
        ? combosTouched(units, children, isPaid)
        : units;
      const taken = free ? combosTouched(units, children, isTaken) : units;
      const remainingQuantity = units - taken;
      const cost = (n: number) =>
        fromCents(
          (pickCombos(units, children, n, isTaken) ?? []).reduce(
            (s, c) => s + (open.get(c.id)?.cents ?? 0),
            0,
          ),
        );
      return {
        item,
        children,
        quantity: units,
        paidQuantity,
        reservedQuantity: taken - paidQuantity,
        remainingQuantity,
        unitAmount: cost(Math.min(1, remainingQuantity)),
        remainingAmount: cost(remainingQuantity),
      };
    });
}
