import { ConflictException } from "@nestjs/common";
import { randomUUID } from "crypto";
import {
  childrenPerCombo,
  combosTouched,
  isDivisibleCombo,
} from "./combo-units";
import { weightNote } from "./order-pricing.calculator";

/**
 * Turns "this is what the bill should look like" into the smallest set of
 * changes on the rows already stored.
 *
 * Rows the guest still has are never deleted and re-created: they keep their
 * id (payments and QR payments point at it), their kitchen status and the
 * price they were sold at. Extra units become new lines at today's price;
 * removed units come off the newest, not yet started rows first and never off
 * units someone has already paid for.
 *
 * Pure: no I/O. The caller prices `additions` and writes the plan.
 */

export interface StoredLine {
  id: string;
  parentOrderItemId?: string | null;
  productId: string;
  quantity: number;
  status?: string | null;
  notes?: string | null;
  held?: boolean | null;
  course?: number | null;
  isComplimentary?: boolean | null;
  weightGrams?: number | null;
  unitPrice: unknown;
  modifierTotal?: unknown;
  subtotal: unknown;
  taxRate?: number | null;
  taxAmount?: unknown;
  listUnitPrice?: unknown;
  createdAt?: Date | string | null;
  product?: { name?: string | null } | null;
  modifiers?: Array<{
    modifierId: string;
    quantity: number;
    priceAdjustment?: unknown;
  }>;
}

export interface RequestedLine {
  productId: string;
  quantity: number;
  notes?: string;
  held?: boolean;
  course?: number;
  complimentary?: boolean;
  weightGrams?: number;
  modifiers?: Array<{ modifierId: string; quantity: number }>;
  comboSelections?: Array<{ groupId: string; componentProductId: string }>;
}

/** Final state of one top-level row that survives (or is split off) the edit. */
export interface PlannedRow {
  id: string;
  /** Set when this row is split off an existing one. */
  splitFrom?: string;
  source: StoredLine;
  quantity: number;
  notes: string | null;
  held: boolean;
  course: number | null;
  isComplimentary: boolean;
  unitPrice: number;
  modifierTotal: number;
  subtotal: number;
  taxAmount: number;
  listUnitPrice: number | null;
  children: PlannedChild[];
  changed: boolean;
  /** Was waiting (bekletme) and this edit sends it to the kitchen. */
  fired: boolean;
}

export interface PlannedChild {
  source: StoredLine;
  subtotal: number;
  taxAmount: number;
}

export interface OrderItemPlan {
  rows: PlannedRow[];
  deletedIds: string[];
  /** Units taken off the bill, for the kitchen's cancel ticket. */
  voided: Array<{ source: StoredLine; quantity: number }>;
  additions: Array<{ line: RequestedLine; quantity: number }>;
}

export const PAID_UNITS_MESSAGE =
  "Bu üründen ödenmiş ya da misafirin şu an telefondan ödediği adet var. " +
  "Ödenen adedi azaltmak için önce ödemeyi iade edin.";

const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
const money = (c: number) => Math.round(c) / 100;
const includedTax = (gross: number, rate: number) =>
  Math.round(((gross * rate) / (100 + rate)) * 100) / 100;

const multiset = (ids: string[]) => [...ids].sort().join(",");

function modifierKey(
  mods?: Array<{ modifierId: string; quantity: number }>,
): string {
  const byId = new Map<string, number>();
  for (const m of mods ?? []) {
    byId.set(m.modifierId, (byId.get(m.modifierId) ?? 0) + (m.quantity || 1));
  }
  return [...byId]
    .map(([id, q]) => `${id}:${q}`)
    .sort()
    .join(",");
}

function noteKey(notes?: string | null, grams?: number | null): string {
  return grams ? weightNote(grams, notes ?? "") : (notes ?? "").trim();
}

interface Piece {
  quantity: number;
  notes: string | null;
  held: boolean;
  course: number | null;
  comp: boolean;
}

export interface PlanInput {
  stored: StoredLine[];
  requested: RequestedLine[];
  /** Units per row (children for combos) that are paid or being paid. */
  lockedUnits: Map<string, number>;
  /**
   * The rows the client was looking at. Rows it had not seen yet were added by
   * another device and stay as they are.
   */
  baseItems?: Array<{ id: string; quantity: number }>;
  /** Component multiset of ONE combo for a requested line, when resolvable. */
  resolveCombo?: (line: RequestedLine) => string[] | null;
}

export function planOrderItems(input: PlanInput): OrderItemPlan {
  const { stored, requested, lockedUnits } = input;
  const childrenOf = new Map<string, StoredLine[]>();
  for (const row of stored) {
    if (!row.parentOrderItemId) continue;
    const kids = childrenOf.get(row.parentOrderItemId) ?? [];
    kids.push(row);
    childrenOf.set(row.parentOrderItemId, kids);
  }
  const top = stored.filter((r) => !r.parentOrderItemId);

  let editable = top;
  if (input.baseItems) {
    const seen = new Map(input.baseItems.map((b) => [b.id, b.quantity]));
    const current = new Map(top.map((r) => [r.id, r.quantity]));
    for (const [id, quantity] of seen) {
      if (current.get(id) !== quantity) {
        throw new ConflictException(
          "Adisyon bu arada başka bir cihazdan değiştirildi. Güncel hali yüklendi, değişikliğinizi tekrar yapın.",
        );
      }
    }
    editable = top.filter((r) => seen.has(r.id));
  }

  const isLockedChild = (id: string) => (lockedUnits.get(id) ?? 0) > 0;
  const locked = (row: StoredLine): number => {
    const kids = childrenOf.get(row.id);
    return kids?.length
      ? combosTouched(row.quantity, kids, isLockedChild)
      : Math.min(row.quantity, lockedUnits.get(row.id) ?? 0);
  };

  const comboMatches = (line: RequestedLine, row: StoredLine): boolean => {
    const kids = childrenOf.get(row.id) ?? [];
    if (kids.length === 0) return !line.comboSelections?.length;
    const all = multiset(kids.map((k) => k.productId));
    const one = multiset(
      [...childrenPerCombo(row.quantity, kids)].flatMap(([id, n]) =>
        Array<string>(n).fill(id),
      ),
    );
    const resolved = input.resolveCombo?.(line);
    if (resolved && multiset(resolved) === one) return true;
    // A re-opened cart sends back the stored components themselves, for one
    // combo or (older clients) for the whole line.
    const sent = line.comboSelections?.map((s) => s.componentProductId);
    return !!sent && (multiset(sent) === one || multiset(sent) === all);
  };

  const sameProduct = (line: RequestedLine, row: StoredLine) =>
    line.productId === row.productId &&
    modifierKey(line.modifiers) === modifierKey(row.modifiers) &&
    (row.weightGrams ?? null) ===
      (row.weightGrams == null ? null : (line.weightGrams ?? null)) &&
    comboMatches(line, row);
  const sameComp = (line: RequestedLine, row: StoredLine) =>
    !!line.complimentary === !!row.isComplimentary;
  const sameDetails = (line: RequestedLine, row: StoredLine) =>
    noteKey(line.notes, row.weightGrams) ===
      noteKey(row.notes, row.weightGrams) &&
    !!line.held === !!row.held &&
    (line.course ?? null) === (row.course ?? null);

  // Rows to keep first: paid, then started in the kitchen, then the oldest.
  const time = (r: StoredLine) =>
    r.createdAt ? new Date(r.createdAt).getTime() : 0;
  const rows = [...editable].sort(
    (a, b) =>
      locked(b) - locked(a) ||
      Number((b.status ?? "PENDING") !== "PENDING") -
        Number((a.status ?? "PENDING") !== "PENDING") ||
      time(a) - time(b),
  );
  const free = new Map(rows.map((r) => [r.id, r.quantity]));
  const pieces = new Map<string, Piece[]>(rows.map((r) => [r.id, []]));
  const need = requested.map((l) => l.quantity);

  const take = (
    row: StoredLine,
    index: number,
    limit: number,
    piece: Omit<Piece, "quantity">,
  ) => {
    const n = Math.min(need[index], free.get(row.id)!, limit);
    if (n <= 0) return;
    need[index] -= n;
    free.set(row.id, free.get(row.id)! - n);
    const own = pieces.get(row.id)!;
    const same = own.find(
      (p) =>
        p.notes === piece.notes &&
        p.held === piece.held &&
        p.course === piece.course &&
        p.comp === piece.comp,
    );
    if (same) same.quantity += n;
    else own.push({ ...piece, quantity: n });
  };
  const own = (row: StoredLine): Omit<Piece, "quantity"> => ({
    notes: row.notes ?? null,
    held: !!row.held,
    course: row.course ?? null,
    comp: !!row.isComplimentary,
  });
  const wanted = (
    line: RequestedLine,
    row: StoredLine,
  ): Omit<Piece, "quantity"> => ({
    notes: noteKey(line.notes, row.weightGrams) || null,
    held: !!line.held,
    course: line.course ?? null,
    comp: !!line.complimentary,
  });

  // 1) unchanged, 2) only note / hold / course changed, 3) made or unmade ikram.
  requested.forEach((line, i) => {
    for (const row of rows) {
      if (
        sameProduct(line, row) &&
        sameComp(line, row) &&
        sameDetails(line, row)
      ) {
        take(row, i, Infinity, own(row));
      }
    }
  });
  requested.forEach((line, i) => {
    for (const row of rows) {
      if (sameProduct(line, row) && sameComp(line, row)) {
        take(row, i, Infinity, wanted(line, row));
      }
    }
  });
  requested.forEach((line, i) => {
    for (const row of rows) {
      if (childrenOf.has(row.id) || !sameProduct(line, row)) continue;
      const covered = pieces
        .get(row.id)!
        .reduce((s, p) => s + (p.comp ? 0 : p.quantity), 0);
      const open = free.get(row.id)! - Math.max(0, locked(row) - covered);
      take(row, i, open, wanted(line, row));
    }
  });

  const plan: OrderItemPlan = {
    rows: [],
    deletedIds: [],
    voided: [],
    additions: requested
      .map((line, i) => ({ line, quantity: need[i] }))
      .filter((a) => a.quantity > 0),
  };

  for (const row of top) {
    const kids = childrenOf.get(row.id) ?? [];
    if (!pieces.has(row.id)) {
      // Added by another device since the client loaded the bill.
      plan.rows.push(untouched(row, kids));
      continue;
    }
    const parts = pieces.get(row.id)!;
    const kept = parts.reduce((s, p) => s + p.quantity, 0);
    const lockedHere = locked(row);
    if (kept < lockedHere) throw new ConflictException(PAID_UNITS_MESSAGE);
    if (kept < row.quantity) {
      if (kids.length && kept > 0 && !isDivisibleCombo(row.quantity, kids)) {
        throw new ConflictException(
          "Bu kombonun adedi azaltılamıyor; satırı silip yeniden ekleyin.",
        );
      }
      plan.voided.push({ source: row, quantity: row.quantity - kept });
    }
    if (kept === 0) {
      plan.deletedIds.push(row.id);
      continue;
    }

    // The stored row keeps the biggest part that can hold every paid unit;
    // payments point at its id, so paid units can not move to a new row.
    parts.sort(
      (a, b) => Number(a.comp) - Number(b.comp) || b.quantity - a.quantity,
    );
    const main = parts[0];
    for (let i = parts.length - 1; i > 0 && main.quantity < lockedHere; i--) {
      if (parts[i].comp !== main.comp) continue;
      const move = Math.min(parts[i].quantity, lockedHere - main.quantity);
      parts[i].quantity -= move;
      main.quantity += move;
    }
    const live = parts.filter((p) => p.quantity > 0);

    if (kids.length === 0) {
      live.forEach((p, i) =>
        plan.rows.push(plannedLine(row, p, i === 0 ? undefined : randomUUID())),
      );
      continue;
    }
    if (live.length > 1 && !isDivisibleCombo(row.quantity, kids)) {
      live[0].quantity = kept;
      live.length = 1;
    }
    plan.rows.push(...plannedCombos(row, kids, live, kept, isLockedChild));
    if (kept < row.quantity) {
      const keptKids = new Set(
        plan.rows
          .filter((r) => r.source.id === row.id)
          .flatMap((r) => r.children.map((c) => c.source.id)),
      );
      plan.deletedIds.push(
        ...kids.filter((k) => !keptKids.has(k.id)).map((k) => k.id),
      );
    }
  }
  return plan;
}

function untouched(row: StoredLine, kids: StoredLine[]): PlannedRow {
  return {
    id: row.id,
    source: row,
    quantity: row.quantity,
    notes: row.notes ?? null,
    held: !!row.held,
    course: row.course ?? null,
    isComplimentary: !!row.isComplimentary,
    unitPrice: Number(row.unitPrice ?? 0),
    modifierTotal: Number(row.modifierTotal ?? 0),
    subtotal: Number(row.subtotal ?? 0),
    taxAmount: Number(row.taxAmount ?? 0),
    listUnitPrice: row.listUnitPrice == null ? null : Number(row.listUnitPrice),
    children: kids.map((k) => ({
      source: k,
      subtotal: Number(k.subtotal ?? 0),
      taxAmount: Number(k.taxAmount ?? 0),
    })),
    changed: false,
    fired: false,
  };
}

function detailsChanged(row: StoredLine, p: Piece): boolean {
  return (
    p.quantity !== row.quantity ||
    p.notes !== (row.notes ?? null) ||
    p.held !== !!row.held ||
    p.course !== (row.course ?? null) ||
    p.comp !== !!row.isComplimentary
  );
}

function plannedLine(row: StoredLine, p: Piece, newId?: string): PlannedRow {
  const base = untouched(row, []);
  if (!newId && !detailsChanged(row, p)) return base;

  let { unitPrice, modifierTotal, listUnitPrice } = base;
  if (p.comp && !base.isComplimentary) {
    // İkram: free now; keep what the guest would have paid.
    listUnitPrice = money(cents(unitPrice) + cents(modifierTotal));
    unitPrice = 0;
    modifierTotal = 0;
  } else if (!p.comp && base.isComplimentary) {
    const value = cents(listUnitPrice);
    const mods = (row.modifiers ?? []).reduce(
      (s, m) => s + cents(m.priceAdjustment) * m.quantity,
      0,
    );
    modifierTotal = money(mods <= value ? mods : 0);
    unitPrice = money(value - cents(modifierTotal));
    listUnitPrice = null;
  }
  const subtotal = money(
    p.quantity * (cents(unitPrice) + cents(modifierTotal)),
  );
  return {
    ...base,
    id: newId ?? row.id,
    ...(newId ? { splitFrom: row.id } : {}),
    quantity: p.quantity,
    notes: p.notes,
    held: p.held,
    course: p.course,
    isComplimentary: p.comp,
    unitPrice,
    modifierTotal,
    listUnitPrice,
    subtotal,
    taxAmount: includedTax(subtotal, row.taxRate ?? 10),
    changed: true,
    fired: !!row.held && !p.held,
  };
}

function plannedCombos(
  row: StoredLine,
  kids: StoredLine[],
  parts: Piece[],
  kept: number,
  isLocked: (id: string) => boolean,
): PlannedRow[] {
  const base = untouched(row, kids);
  if (parts.length === 1 && !detailsChanged(row, parts[0])) return [base];

  const per = childrenPerCombo(row.quantity, kids);
  // Paid children stay on the stored row, then the ones the kitchen started.
  const pool = new Map(
    [...per.keys()].map((productId) => [
      productId,
      kids
        .filter((k) => k.productId === productId)
        .sort(
          (a, b) =>
            Number(isLocked(b.id)) - Number(isLocked(a.id)) ||
            Number((b.status ?? "PENDING") !== "PENDING") -
              Number((a.status ?? "PENDING") !== "PENDING"),
        ),
    ]),
  );
  const planned = parts.map((p, i): PlannedRow => {
    const children = [...per].flatMap(([productId, n]) =>
      pool
        .get(productId)!
        .splice(
          0,
          kept === row.quantity && parts.length === 1
            ? Infinity
            : n * p.quantity,
        )
        .map((k) => ({
          source: k,
          subtotal: Number(k.subtotal ?? 0),
          taxAmount: Number(k.taxAmount ?? 0),
        })),
    );
    const newId = i === 0 ? undefined : randomUUID();
    return {
      ...base,
      id: newId ?? row.id,
      ...(newId ? { splitFrom: row.id } : {}),
      quantity: p.quantity,
      notes: p.notes,
      held: p.held,
      course: p.course,
      children,
      changed: true,
      fired: !!row.held && !p.held,
    };
  });

  // The package price was shared out over every combo on the line to the
  // kuruş; after removing some, put the odd kuruş back so N menus still cost
  // exactly N times the menu.
  if (kept < row.quantity) {
    const total = kids.reduce((s, k) => s + cents(k.subtotal), 0);
    const target = Math.round((total * kept) / row.quantity);
    const all = planned.flatMap((r) => r.children);
    const drift = target - all.reduce((s, c) => s + cents(c.subtotal), 0);
    const open = all
      .filter((c) => !isLocked(c.source.id))
      .sort((a, b) => b.subtotal - a.subtotal)[0];
    if (drift !== 0 && open && cents(open.subtotal) + drift >= 0) {
      open.subtotal = money(cents(open.subtotal) + drift);
      open.taxAmount = includedTax(open.subtotal, open.source.taxRate ?? 10);
    }
  }
  return planned;
}
