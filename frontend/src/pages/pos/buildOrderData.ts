import { OrderType, type CreateOrderDto, type Table } from '../../types';
import type { CartItem } from './posTypes';

/**
 * Build the create/update-order payload from current cart state.
 *
 * Extracted verbatim from POSPage where it was duplicated byte-for-byte
 * between handleCreateOrder and handleCheckout. Pure (apart from the
 * idempotency-key generator, which is injected so tests are deterministic).
 *
 * Behavior preserved exactly:
 *  - order type: TAKEAWAY when tableless-mode AND no selected table, else
 *    DINE_IN (matches `isTablelessMode && !selectedTable ? TAKEAWAY : DINE_IN`).
 *  - empty customerName / orderNotes coerce to undefined (omitted).
 *  - each item carries productId/quantity/notes plus a mapped modifiers array
 *    (modifierId + quantity). The cart item's optional modifiers map through.
 *  - idempotencyKey is a fresh per-click UUID — generated in the handler, NOT
 *    in render, so it is stable across an Axios 401-refresh retry of the same
 *    logical click. The generator is injectable for tests; defaults to
 *    crypto.randomUUID.
 */

/** Runtime shape of the payload — CreateOrderDto plus the modifiers the API also accepts. */
export type BuiltOrderData = CreateOrderDto & {
  items: Array<
    CreateOrderDto['items'][number] & {
      modifiers?: Array<{ modifierId: string; quantity: number }>;
      comboSelections?: Array<{ groupId: string; componentProductId: string }>;
      complimentary?: boolean;
      weightGrams?: number;
    }
  >;
};

export interface BuildOrderDataArgs {
  isTablelessMode: boolean;
  selectedTable: Table | null;
  customerName: string;
  orderNotes: string;
  discount: number;
  cartItems: CartItem[];
  /** Guests at the table (kuver). Omitted from the payload when not set. */
  guestCount?: number | null;
  /** Paket servis: makes the order DELIVERY with the customer's phone/address. */
  delivery?: { phone?: string; address: string };
  /** UUID generator — injected for deterministic tests. */
  generateId?: () => string;
}

/** Cart lines as the API takes them, for a new order and for an edit. */
export function toOrderItems(cartItems: CartItem[]): BuiltOrderData['items'] {
  return cartItems.map((item) => ({
    productId: item.id,
    quantity: item.quantity,
    notes: item.notes,
    modifiers: item.modifiers?.map((m) => ({
      modifierId: m.modifierId,
      quantity: m.quantity,
    })),
    // Review C2: forward the selections field whenever the cart line
    // carries one — INCLUDING an empty array. Collapsing empty → absent
    // made the server re-apply (and charge) the combo's default items after
    // the cashier explicitly deselected an optional default.
    ...(item.comboSelections
      ? { comboSelections: item.comboSelections }
      : {}),
    // Marş / bekletme: only sent when set, so ordinary lines keep the
    // exact payload shape they always had.
    ...(item.held ? { held: true } : {}),
    ...(item.course ? { course: item.course } : {}),
    ...(item.complimentary ? { complimentary: true } : {}),
    ...(item.weightGrams ? { weightGrams: item.weightGrams } : {}),
  }));
}

export function buildOrderData({
  isTablelessMode,
  selectedTable,
  customerName,
  orderNotes,
  discount,
  cartItems,
  guestCount,
  delivery,
  generateId = () => crypto.randomUUID(),
}: BuildOrderDataArgs): BuiltOrderData {
  // Determine order type based on mode
  const orderType = delivery
    ? OrderType.DELIVERY
    : isTablelessMode && !selectedTable
      ? OrderType.TAKEAWAY
      : OrderType.DINE_IN;

  return {
    type: orderType,
    tableId: delivery ? undefined : selectedTable?.id,
    customerName: customerName || undefined,
    notes: orderNotes || undefined,
    ...(delivery
      ? {
          deliveryAddress: delivery.address,
          ...(delivery.phone ? { customerPhone: delivery.phone } : {}),
        }
      : {}),
    discount,
    ...(guestCount != null ? { guestCount } : {}),
    items: toOrderItems(cartItems),
    // Backend dedupes by (tenantId, idempotencyKey). The page passes the same
    // key until the save succeeds, so trying again after a lost answer
    // returns the existing order instead of creating a duplicate.
    idempotencyKey: generateId(),
  };
}
