export enum OrderStatus {
  PENDING_APPROVAL = "PENDING_APPROVAL",
  PENDING = "PENDING",
  PREPARING = "PREPARING",
  READY = "READY",
  SERVED = "SERVED",
  PAID = "PAID",
  CANCELLED = "CANCELLED",
}

export enum OrderType {
  DINE_IN = "DINE_IN",
  TAKEAWAY = "TAKEAWAY",
  DELIVERY = "DELIVERY",
  COUNTER = "COUNTER",
}

export enum TableStatus {
  AVAILABLE = "AVAILABLE",
  OCCUPIED = "OCCUPIED",
  RESERVED = "RESERVED",
}

export enum PaymentMethod {
  CASH = "CASH",
  CARD = "CARD",
  DIGITAL = "DIGITAL",
  /**
   * House loss / write-off pseudo-method. Created ONLY by the
   * `POST /orders/:id/write-off` endpoint when a manager absorbs the
   * remaining balance (no-show, comp, dispute). Never selectable in
   * the customer-facing payment UIs; surfaces in the Z-report under
   * its own bucket so the operator can reconcile losses.
   */
  HOUSE = "HOUSE",

  /**
   * Cari hesap (veresiye): the sale is put on a customer's account and paid
   * later. Requires `customerId` on the payment; the amount is added to
   * Customer.accountBalance through the account ledger in the same
   * transaction. Whole-bill payments only (not split / pay-by-items).
   */
  ACCOUNT = "ACCOUNT",

  /**
   * Oda hesabı: the bill is posted to a hotel guest's folio in the hotel PMS
   * (HotelRunner) and settled at checkout. Requires `roomCharge` on the
   * payment; the PMS post must succeed before the payment is recorded.
   * Whole-bill payments only (not split / pay-by-items). The hotel invoices
   * the folio, so no fiş or e-Arşiv is issued for the order here.
   */
  ROOM = "ROOM",

  /**
   * Puanla ödeme: the customer's loyalty points pay (part of) the bill.
   * Requires `customerId`; 10 points = 1 lira (LOYALTY_CONFIG). The points
   * are spent in the payment transaction and given back on refund. Not
   * available for split / pay-by-items. On the fiş it is a "DİĞER" tender.
   */
  LOYALTY = "LOYALTY",

  // Meal-voucher (yemek çeki / yemek kartı) tenders. First-class TR tender
  // types so they reconcile as their own line in the payment-method breakdown
  // and the Z-report instead of collapsing into "CARD". The guest gets no fiş
  // or e-Arşiv for this part of the bill (VUK Genel Tebliği 382, 1.3): the
  // restaurant invoices the card company, so documenting it here as well
  // would report the same sale twice.
  MULTINET = "MULTINET",
  SODEXO = "SODEXO", // Pluxee (formerly Sodexo)
  EDENRED = "EDENRED", // Ticket Restaurant (Edenred)
  SETCARD = "SETCARD",
  METROPOL = "METROPOL",
  TOKENFLEX = "TOKENFLEX",
  PAYE = "PAYE",
  IWALLET = "IWALLET",
  MEAL_OTHER = "MEAL_OTHER", // any other meal card
}

/** Meal-voucher (yemek çeki/kartı) tender methods. */
export const MEAL_VOUCHER_METHODS: readonly PaymentMethod[] = [
  PaymentMethod.MULTINET,
  PaymentMethod.SODEXO,
  PaymentMethod.EDENRED,
  PaymentMethod.SETCARD,
  PaymentMethod.METROPOL,
  PaymentMethod.TOKENFLEX,
  PaymentMethod.PAYE,
  PaymentMethod.IWALLET,
  PaymentMethod.MEAL_OTHER,
];

/** Names as printed on receipts and reports. */
export const MEAL_VOUCHER_LABELS: Record<string, string> = {
  MULTINET: "Multinet",
  SODEXO: "Pluxee (Sodexo)",
  EDENRED: "Edenred Ticket",
  SETCARD: "Setcard",
  METROPOL: "MetropolCard",
  TOKENFLEX: "TokenFlex",
  PAYE: "Paye Kart",
  IWALLET: "iWallet",
  MEAL_OTHER: "Yemek Kartı",
};

/** True when a payment method is a meal-voucher tender. */
export function isMealVoucher(method: string): boolean {
  return (MEAL_VOUCHER_METHODS as readonly string[]).includes(method);
}

export enum PaymentStatus {
  PENDING = "PENDING",
  COMPLETED = "COMPLETED",
  FAILED = "FAILED",
  REFUNDED = "REFUNDED",
}

export enum StockMovementType {
  IN = "IN",
  OUT = "OUT",
  ADJUSTMENT = "ADJUSTMENT",
}
