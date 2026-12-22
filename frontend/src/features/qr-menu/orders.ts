import type { CartModifier, Order, OrderItem, Product } from '../../types';

/** Where the order is on the guest's four-step bar; null = not on it. */
const STEPS: Record<string, number> = {
  PENDING_APPROVAL: 1,
  PENDING: 2,
  PREPARING: 3,
  READY: 4,
};
export const ORDER_STEP_COUNT = 4;
export const orderStep = (status: string): number | null => STEPS[status] ?? null;
export const isActiveOrder = (order: Order): boolean => orderStep(order.status) !== null;

/** i18n key under `orderStatus.` for each state an order can be in. */
export function orderStatusKey(order: Order): string {
  if (order.type === 'DELIVERY' && order.deliveryStatus === 'ON_THE_WAY') return 'onTheWay';
  const keys: Record<string, string> = {
    PENDING_APPROVAL: 'pendingApproval',
    PENDING: 'pending',
    PREPARING: 'preparing',
    READY: 'ready',
    SERVED: 'served',
    PAID: 'paid',
    CANCELLED: 'cancelled',
  };
  return keys[order.status] ?? 'pending';
}

export const orderTotal = (order: Order): number =>
  Number(order.finalAmount ?? order.totalAmount) || 0;

export interface OrderLine {
  id: string;
  name: string;
  quantity: number;
  /** Weighed dishes carry grams instead of a count. */
  weightGrams: number | null;
  total: number;
  details: string[];
  notes: string | null;
}

const lineName = (item: OrderItem) => item.product?.name ?? '';
const lineTotal = (item: OrderItem) => Number(item.subtotal ?? 0) || 0;
const modifierNames = (item: OrderItem) =>
  (item.modifiers ?? []).flatMap((m) => (m.modifier?.displayName ? [m.modifier.displayName] : []));

/**
 * Lines as the guest ordered them. A combo is stored as a 0 parent plus the
 * children that carry the money; shown raw it read "Mega Menü 0,00".
 */
export function orderLines(order: Order): OrderLine[] {
  const rows = order.orderItems ?? [];
  const ids = new Set(rows.map((r) => r.id));
  const children = new Map<string, OrderItem[]>();
  for (const row of rows) {
    if (row.parentOrderItemId && ids.has(row.parentOrderItemId)) {
      children.set(row.parentOrderItemId, [...(children.get(row.parentOrderItemId) ?? []), row]);
    }
  }
  return rows
    .filter((row) => !row.parentOrderItemId || !ids.has(row.parentOrderItemId))
    .map((row) => {
      const parts = children.get(row.id) ?? [];
      return {
        id: row.id,
        name: lineName(row),
        quantity: row.quantity,
        weightGrams: row.weightGrams ?? null,
        total: lineTotal(row) + parts.reduce((sum, part) => sum + lineTotal(part), 0),
        details: [...parts.map(lineName).filter(Boolean), ...modifierNames(row)],
        notes: row.notes,
      };
    });
}

export interface ReorderLine {
  product: Product;
  quantity: number;
  modifiers: CartModifier[];
  notes?: string;
}

/**
 * The same order from TODAY's menu: current price, current options. What can
 * no longer be ordered as it was is named, not silently dropped. Combos are
 * re-picked from the menu, because their slots may have changed.
 */
export function reorderFromMenu(
  order: Order,
  products: Product[],
): { lines: ReorderLine[]; skipped: string[]; skippedCombo: boolean } {
  const rows = order.orderItems ?? [];
  const parents = new Set(rows.flatMap((r) => (r.parentOrderItemId ? [r.parentOrderItemId] : [])));
  const menu = new Map(products.map((p) => [p.id, p]));
  const lines: ReorderLine[] = [];
  const skipped: string[] = [];
  let skippedCombo = false;

  for (const row of rows) {
    if (row.parentOrderItemId) {
      skippedCombo = true;
      continue;
    }
    const product = menu.get(row.product?.id ?? row.productId);
    if (row.product?.productType === 'COMBO' || product?.productType === 'COMBO' || parents.has(row.id)) {
      skippedCombo = true;
      continue;
    }
    if (!product || product.isAvailable === false || product.soldByWeight) {
      skipped.push(lineName(row));
      continue;
    }
    const options = new Map(
      (product.modifierGroups ?? []).flatMap((g) => g.modifiers).map((m) => [m.id, m]),
    );
    const picked = (row.modifiers ?? []).map((m) => ({ row: m, now: options.get(m.modifierId) }));
    if (picked.some((p) => !p.now)) {
      skipped.push(lineName(row));
      continue;
    }
    lines.push({
      product,
      quantity: row.quantity,
      modifiers: picked.map(({ row: m, now }) => ({
        id: now!.id,
        name: now!.name,
        displayName: now!.displayName,
        priceAdjustment: Number(now!.priceAdjustment),
        quantity: m.quantity || 1,
      })),
      notes: row.notes || undefined,
    });
  }
  return { lines, skipped, skippedCombo };
}
