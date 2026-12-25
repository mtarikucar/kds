export interface AccountingSettings {
  id: string;
  tenantId: string;
  autoGenerateInvoice: boolean;
  companyName?: string;
  companyTaxId?: string;
  companyTaxOffice?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyEmail?: string;
  provider: string;
  autoSync: boolean;
  hasParasutCredentials: boolean;
  hasLogoCredentials: boolean;
  hasForibaCredentials: boolean;
  hasNilveraCredentials: boolean;
  hasNesCredentials?: boolean;
  // Non-secret provider credential fields — returned by sanitize() so the
  // settings form can hydrate them (secrets are never returned).
  parasutCompanyId?: string;
  parasutClientId?: string;
  parasutUsername?: string;
  logoApiUrl?: string;
  logoUsername?: string;
  logoFirmNumber?: string;
  foribaApiUrl?: string;
  foribaUsername?: string;
  foribaServiceType?: string;
  nilveraApiUrl?: string;
  nesApiUrl?: string;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  defaultPaymentTermDays: number;
}

/** KDV kırılımı — keyed by tax rate (e.g. "10", "20"). */
export type TaxBreakdown = Record<
  string,
  { taxableAmount: number; taxAmount: number }
>;

export interface SalesInvoice {
  id: string;
  invoiceNumber: string;
  type: string;
  status: string;
  /** For REFUND documents: the SALES invoice this credit note reverses. */
  originalInvoiceId?: string | null;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerTaxId?: string;
  customerTaxOffice?: string;
  // Issuer/seller identity snapshotted from AccountingSettings at build time.
  sellerName?: string | null;
  sellerTaxId?: string | null;
  sellerTaxOffice?: string | null;
  sellerAddress?: string | null;
  sellerPhone?: string | null;
  sellerEmail?: string | null;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  discount: number;
  currency: string;
  taxBreakdown?: TaxBreakdown | null;
  withholdingTaxAmount?: number | null;
  withholdingCode?: string | null;
  paymentMethod?: string;
  orderId?: string | null;
  externalId?: string | null;
  externalProvider?: string;
  externalStatus?: string;
  syncedAt?: string;
  syncError?: string;
  issueDate: string;
  dueDate?: string;
  items: SalesInvoiceItem[];
}

export interface SalesInvoiceItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  taxAmount: number;
  subtotal: number;
  total: number;
}

const REFUND_OUTCOMES = [
  'ORIGINAL_CANCELLED',
  'CANCEL_PENDING',
  'EXPENSE_NOTE_DUE',
  'BUYER_RETURNS',
];

/** What became of the guest's own document, for a refund note; else null. */
export const refundOutcomeOf = (
  invoice: Pick<SalesInvoice, 'type' | 'externalStatus'>
): string | null =>
  invoice.type === 'REFUND' &&
  invoice.externalStatus &&
  REFUND_OUTCOMES.includes(invoice.externalStatus)
    ? invoice.externalStatus
    : null;
