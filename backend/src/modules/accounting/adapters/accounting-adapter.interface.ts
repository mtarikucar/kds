export interface AccountingInvoiceData {
  invoiceNumber: string;
  issueDate: string;
  // HH:mm:ss (Istanbul). Required by GİB for e-Arşiv; the UBL builder falls
  // back to the current time when absent.
  issueTime?: string;
  dueDate?: string;
  customerName?: string;
  customerTaxId?: string;
  customerTaxOffice?: string;
  customerAddress?: string;
  // Document UUID. Passing the same one again makes the integrator refuse a
  // second copy of a document whose first answer got lost. Random when unset.
  uuid?: string;
  // Set on goods returned to a supplier: the supplier's own invoice. Turns the
  // document into an IADE invoice that refers to it.
  returnOf?: { invoiceNumber: string; issueDate: string };
  // Resolved e-document type (e-document-routing.resolveEDocumentType). Selects
  // the UBL-TR ProfileID: EFATURA → TICARIFATURA (B2B), EARSIVFATURA → e-Arşiv
  // (B2C). Defaults to EARSIVFATURA when unset — the safe final-consumer path.
  eDocumentType?: "EFATURA" | "EARSIVFATURA";
  // KDV tevkifatı (VAT withholding) — amount withheld by the buyer + GİB code.
  // When present the UBL carries a WithholdingTaxTotal and a reduced payable.
  withholdingTaxAmount?: number;
  withholdingCode?: string;
  // Issuer / seller (satıcı) identity — snapshotted onto the SalesInvoice
  // from the tenant's AccountingSettings "Company Info". A valid UBL-TR
  // document needs an AccountingSupplierParty; these feed that block.
  sellerName?: string;
  sellerTaxId?: string;
  sellerTaxOffice?: string;
  sellerAddress?: string;
  sellerPhone?: string;
  sellerEmail?: string;
  currency: string;
  items: Array<{
    description: string;
    quantity: number;
    // UN/ECE unit code; C62 (piece) when unset.
    unitCode?: string;
    unitPrice: number;
    taxRate: number;
    // Stored net line subtotal + tax (already reconciled with the order total).
    // When present the UBL emits these instead of recomputing unitPrice×qty,
    // avoiding kuruş drift that fails GİB total reconciliation.
    lineSubtotal?: number;
    lineTax?: number;
  }>;
  paymentMethod?: string;
  totalAmount: number;
  notes?: string;
}

export interface AccountingAdapter {
  readonly name: string;
  authenticate(
    credentials: Record<string, string>,
  ): Promise<{ accessToken: string; expiresAt?: Date }>;
  pushInvoice(
    token: string,
    companyId: string,
    invoice: AccountingInvoiceData,
  ): Promise<{ externalId: string }>;
  /**
   * Void/cancel an invoice previously pushed to the provider (audit A3).
   * Never throws for a provider-side refusal — returns `{ success: false,
   * error }` so the caller can flag the row for manual cancellation.
   *
   * GATED: every current implementation is an honest stub returning
   * `success: false` ("cancel manually in the provider panel") until the
   * providers' real void/cancel APIs are integrated.
   */
  cancelInvoice(
    accessToken: string,
    companyId: string,
    externalInvoiceId: string,
  ): Promise<{ success: boolean; error?: string }>;
  testConnection(credentials: Record<string, string>): Promise<boolean>;
}

/** One e-Fatura in the tenant's inbox at the integrator. */
export interface IncomingInvoiceSummary {
  uuid: string;
  invoiceNumber: string;
  /** YYYY-MM-DD */
  issueDate: string;
  /** SATIS, IADE, TEVKIFAT, ... */
  type: string;
  senderName: string;
  senderTaxId: string;
  total: number;
  currency: string;
}

export interface DespatchDispatch {
  xml: string;
  documentNumber: string;
  /** Sender and receiver are the same company on an inter-branch transfer. */
  taxId: string;
}

/**
 * What an integrator offers beyond sending sales documents: reading the
 * tenant's e-Fatura inbox and sending an e-İrsaliye.
 */
export interface EDocumentInbox {
  /** Newest first. `truncated`: there were more than could be read. */
  listIncomingInvoices(
    token: string,
    range: { from: string; to: string },
  ): Promise<{ invoices: IncomingInvoiceSummary[]; truncated: boolean }>;
  fetchIncomingInvoiceXml(token: string, uuid: string): Promise<string>;
  pushDespatch(
    token: string,
    despatch: DespatchDispatch,
  ): Promise<{ externalId: string }>;
}
