/**
 * Kuver (cover charge) and servis ücreti (service charge).
 *
 * Both are set per branch in POS settings and apply to DINE_IN orders only:
 *  - cover   = coverChargePerGuest × guestCount
 *  - service = serviceChargePercent % of the items total after discount
 *
 * They are KDV-inclusive like menu prices and are folded into the order's
 * money columns, so every consumer of totalAmount/finalAmount (payments,
 * reports, receipts) sees them without special cases:
 *  - totalAmount = items + cover + service
 *  - discount    = applies to the items only, capped at the items total
 *  - finalAmount = totalAmount − discount
 *  - taxAmount   = items KDV scaled by the discount + KDV inside the charges
 *
 * Pure money math, no I/O.
 */

export interface ChargeSettings {
  coverChargePerGuest?: unknown;
  serviceChargePercent?: unknown;
  chargesTaxRate?: number | null;
}

export interface OrderChargesInput {
  orderType: string;
  guestCount?: number | null;
  /** KDV-inclusive items total (sum of line subtotals). */
  itemsTotal: number;
  /** KDV contained in the items total, before discount. */
  itemsTax: number;
  /** Requested discount (already validated or to be capped by the caller). */
  discount: number;
  settings?: ChargeSettings | null;
  /**
   * Teslimat ücreti already fixed on the order (own online delivery). It is a
   * flat amount, not recomputed from settings, so editing the basket keeps it.
   */
  deliveryFee?: unknown;
}

export interface OrderChargesResult {
  coverCharge: number;
  serviceCharge: number;
  deliveryFee: number;
  totalAmount: number;
  discount: number;
  finalAmount: number;
  taxAmount: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** KDV contained in a KDV-inclusive amount. */
export function includedTax(amount: number, rate: number): number {
  if (amount <= 0 || rate <= 0) return 0;
  return round2((amount * rate) / (100 + rate));
}

export function computeOrderCharges(
  input: OrderChargesInput,
): OrderChargesResult {
  const itemsTotal = round2(Math.max(0, input.itemsTotal));
  const discount = round2(Math.min(Math.max(0, input.discount), itemsTotal));
  const itemsAfterDiscount = round2(itemsTotal - discount);

  const dineIn = input.orderType === "DINE_IN";
  const guests = Math.max(0, Math.floor(Number(input.guestCount ?? 0)));
  const coverCharge = dineIn
    ? round2(num(input.settings?.coverChargePerGuest) * guests)
    : 0;
  const serviceCharge = dineIn
    ? round2(
        (itemsAfterDiscount * num(input.settings?.serviceChargePercent)) / 100,
      )
    : 0;

  const discountRatio = itemsTotal > 0 ? discount / itemsTotal : 0;
  const itemsTax = round2(input.itemsTax * (1 - discountRatio));
  const rate = input.settings?.chargesTaxRate ?? 10;
  const deliveryFee = round2(num(input.deliveryFee));
  const chargesTax = includedTax(
    coverCharge + serviceCharge + deliveryFee,
    rate,
  );

  const totalAmount = round2(
    itemsTotal + coverCharge + serviceCharge + deliveryFee,
  );
  return {
    coverCharge,
    serviceCharge,
    deliveryFee,
    totalAmount,
    discount,
    finalAmount: round2(totalAmount - discount),
    taxAmount: round2(itemsTax + chargesTax),
  };
}

/** Synthetic product code for charge lines on fiscal receipts and invoices. */
export const COVER_CHARGE_CODE = "KUVER";
export const SERVICE_CHARGE_CODE = "SERVIS";
export const DELIVERY_FEE_CODE = "TESLIMAT";

/**
 * Charge lines in the shape the fiscal builder and receipt use, so a fiş
 * still adds up to finalAmount when an order carries a cover or service charge.
 */
export function chargeLines(
  order: {
    coverCharge?: unknown;
    serviceCharge?: unknown;
    deliveryFee?: unknown;
    guestCount?: number | null;
  },
  taxRate = 10,
): Array<{
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  modifierTotal: number;
  taxRate: number;
}> {
  const out: ReturnType<typeof chargeLines> = [];
  const cover = num(order.coverCharge);
  const service = num(order.serviceCharge);
  if (cover > 0) {
    const guests = Math.max(1, Number(order.guestCount ?? 1));
    const perGuest = round2(cover / guests);
    // Keep the line exact: one line per guest when it divides evenly,
    // otherwise a single line for the whole amount.
    const exact = round2(perGuest * guests) === cover;
    out.push({
      productId: COVER_CHARGE_CODE,
      productName: "Kuver",
      quantity: exact ? guests : 1,
      unitPrice: exact ? perGuest : cover,
      modifierTotal: 0,
      taxRate,
    });
  }
  if (service > 0) {
    out.push({
      productId: SERVICE_CHARGE_CODE,
      productName: "Servis ücreti",
      quantity: 1,
      unitPrice: service,
      modifierTotal: 0,
      taxRate,
    });
  }
  const delivery = num(order.deliveryFee);
  if (delivery > 0) {
    out.push({
      productId: DELIVERY_FEE_CODE,
      productName: "Teslimat ücreti",
      quantity: 1,
      unitPrice: delivery,
      modifierTotal: 0,
      taxRate,
    });
  }
  return out;
}

/** The tenant's KDV rate for charges (defaults to 10). */
export async function loadChargesTaxRate(
  prisma: { posSettings?: { findFirst?: (args: any) => Promise<any> } },
  tenantId: string,
): Promise<number> {
  try {
    const row = await prisma.posSettings?.findFirst?.({
      where: { tenantId, branchId: null },
      select: { chargesTaxRate: true },
    });
    return typeof row?.chargesTaxRate === "number" ? row.chargesTaxRate : 10;
  } catch {
    return 10;
  }
}
