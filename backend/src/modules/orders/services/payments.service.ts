import { resolveOfflineTimestamp } from "../../../common/utils/offline-timestamp.util";
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Optional,
  Logger,
  Inject,
  forwardRef,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { CreatePaymentDto } from "../dto/create-payment.dto";
import { SplitBillDto, SplitType } from "../dto/split-bill.dto";
import { PayItemsDto } from "../dto/pay-items.dto";
import {
  PaymentMethod,
  PaymentStatus,
  OrderStatus,
  StockMovementType,
} from "../../../common/constants/order-status.enum";
import { TableStatus } from "../../tables/dto/create-table.dto";
import { OrdersService } from "./orders.service";
import { CustomersService } from "../../customers/customers.service";
import { LoyaltyService } from "../../customers/loyalty.service";
import { StockDeductionService } from "../../stock-management/services/stock-deduction.service";
import { withTransaction, addBreadcrumb } from "../../../common/utils/tracing";
import * as Sentry from "@sentry/node";
import { SalesInvoiceService } from "../../accounting/services/sales-invoice.service";
import { AccountingSettingsService } from "../../accounting/services/accounting-settings.service";
import { ReceiptSnapshotBuilder } from "./receipt-snapshot.builder";
import { KdsGateway } from "../../kds/kds.gateway";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import {
  expandCombos,
  openLines,
  paidUnits,
  payableLines,
  PricedEntry,
  priceEntries,
  spreadAmount,
  sumPayments,
} from "./bill-settlement";
import {
  releaseDeposit,
  reverseEarnedPoints,
  rollBackCustomerStats,
} from "./refund-unwind";
import { OrderAuditType } from "../../order-controls/order-controls.constants";
import { PaymentFinalizer } from "./payment-finalizer.service";
import { PaymentValidator } from "./payment-validator.service";
import {
  chargeCustomerAccount,
  reverseAccountCharge,
} from "../../customers/account/customer-account.ledger";
import {
  refundLoyaltyPoints,
  spendLoyaltyPoints,
} from "../../customers/loyalty-tender";
import {
  HotelPmsService,
  PostedRoomCharge,
} from "../../hotel-pms/hotel-pms.service";

// v2.8.97 — single source of truth for the cross-payment-path rounding
// tolerance. Both the single-payment overpayment check (here, reading the
// remaining from a tx aggregate) and the split-bill exact-match check
// (inside PaymentValidator.validateSplitTotal) accept ±1 kuruş for
// float-legacy callers computing finalAmount client-side. The canonical
// literal lives on PaymentValidator.PAYMENT_TOLERANCE; this module-level
// alias just gives the in-create() overpayment check a local name and
// guarantees both paths share the exact same Decimal.
const PAYMENT_TOLERANCE = PaymentValidator.PAYMENT_TOLERANCE;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  // The post-/in-transaction finalization cluster (PaymentFinalizer) and the
  // pure validation guards (PaymentValidator) are normally DI-injected. They
  // are trailing optional params so unit specs can construct the service
  // positionally; when omitted, equivalent instances are built here.
  // PaymentsService owns every $transaction boundary; the finalizer methods
  // take `tx` as their first param.
  private readonly finalizer: PaymentFinalizer;
  private readonly validator: PaymentValidator;

  constructor(
    private prisma: PrismaService,
    private ordersService: OrdersService,
    private customersService: CustomersService,
    private receiptSnapshotBuilder: ReceiptSnapshotBuilder,
    private loyaltyService: LoyaltyService,
    @Optional()
    private salesInvoiceService?: SalesInvoiceService,
    @Optional()
    private accountingSettingsService?: AccountingSettingsService,
    @Optional()
    @Inject(forwardRef(() => StockDeductionService))
    private stockDeductionService?: StockDeductionService,
    @Optional()
    @Inject(forwardRef(() => KdsGateway))
    private kdsGateway?: KdsGateway,
    @Optional()
    paymentFinalizer?: PaymentFinalizer,
    @Optional()
    paymentValidator?: PaymentValidator,
    @Optional()
    private hotelPms?: HotelPmsService,
  ) {
    this.finalizer =
      paymentFinalizer ??
      new PaymentFinalizer(
        this.prisma,
        this.receiptSnapshotBuilder,
        this.loyaltyService,
        this.salesInvoiceService,
        this.accountingSettingsService,
        this.kdsGateway,
      );
    this.validator = paymentValidator ?? new PaymentValidator();
  }

  /**
   * Wrapper around KdsGateway.emitPaymentSuccess that swallows
   * errors — socket emit failures must NEVER fail a payment write.
   * The auto-print is a convenience; the source of truth is the
   * Payment row.
   *
   * `initiatedByUserId` echoes the JWT user that triggered the write
   * (waiter cash etc.); webhook / customer self-pay paths pass null.
   * Clients use it to suppress a duplicate auto-print on the
   * originating tablet (its createPayment.onSuccess already printed).
   */
  private safeEmitPaymentSuccess(
    tenantId: string,
    payment: any,
    initiatedByUserId: string | null = null,
  ): void {
    // PASS 2 — delegates to PaymentFinalizer (post-commit socket emit).
    this.finalizer.safeEmitPaymentSuccess(tenantId, payment, initiatedByUserId);
  }

  /**
   * Acquire a row-level lock on an order. Serializes concurrent payment
   * paths (`create`, `splitBill`, `payByItems`) on the same order so the
   * "validate remaining → insert payment" sequence is atomic across
   * sessions. Without this, two waiters paying the last unit of an item
   * could both pass the remaining-qty check before either inserted.
   *
   * Must be called as the first DB operation inside a `$transaction`.
   */
  private async acquireOrderLock(
    tx: Prisma.TransactionClient,
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    // PASS 2 — delegates to PaymentFinalizer. Called as the first DB op
    // inside each $transaction the facade still owns.
    return this.finalizer.acquireOrderLock(tx, orderId, tenantId);
  }

  /**
   * Move an order to PAID and run the side effects that go with that
   * transition: link customer (if a phone was supplied), update the
   * order, release the table (when no other active orders remain), and
   * bump the customer's lifetime stats.
   *
   * Extracted from `create()` and shared with `splitBill()` and
   * `payByItems()`. Keeps the three payment paths in sync — drift
   * between them caused several bugs in the prior code.
   *
   * Caller contract: only invoke when the CURRENT payment closes the
   * order (i.e. sum(completed payments) ≥ order.finalAmount). The
   * `closingAmount` credited to the customer is the full order
   * finalAmount, never a partial slice — partial-payment paths must
   * NOT call this helper.
   *
   * @param tx             active transaction client
   * @param order          the order being closed (id, tableId, customerId,
   *                       customerPhone, finalAmount, tenantId)
   * @param customerPhone  optional phone to link/create a customer
   * @param closingAmount  amount to credit to customer's totalSpent
   *                       (= order.finalAmount; passed explicitly so
   *                       callers reuse a Decimal already in scope)
   */
  /**
   * v3.0.1 round-5 audit fix — full-order pre-check that refuses a
   * waiter-side payment while a customer is mid-PayTR self-pay flow
   * on the SAME order. Pre-fix only `payByItems` consulted
   * PendingSelfPayment; `create()` and `splitBill()` happily booked
   * a Payment for the whole order while a customer's intent was live.
   * The customer's PayTR callback would then settle, throw
   * `settlement_error` in customer-self-pay.service when the order had
   * zero remaining, and the customer was charged with no booking
   * (Sentry → manual refund).
   *
   * Item-level reservation logic lives in `payByItems` because that
   * flow allows partial settlement; here we just refuse outright when
   * ANY non-expired PENDING intent references this order.
   */
  private async assertNoConflictingSelfPayIntent(
    tx: Prisma.TransactionClient,
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    // PASS 2 — the self-pay conflict guard moved into PaymentFinalizer
    // verbatim (prisma.pendingSelfPayment.findFirst, same ConflictException).
    // This thin facade wrapper is retained so BOTH call sites in create()
    // and splitBill() — the two paths the v3.0.1 round-5 audit hardened —
    // keep calling `this.assertNoConflictingSelfPayIntent(tx, ...)` with
    // an unchanged signature and unchanged call order inside each $transaction.
    return this.finalizer.assertNoConflictingSelfPayIntent(
      tx,
      orderId,
      tenantId,
    );
  }

  private async finalizeFullyPaid(
    tx: Prisma.TransactionClient,
    order: {
      id: string;
      tableId: string | null;
      customerId: string | null;
      customerPhone?: string | null;
      finalAmount: Prisma.Decimal | number | string;
      tenantId: string;
    },
    customerPhone: string | undefined,
    closingAmount: Prisma.Decimal,
    opts: { bumpCustomerStats?: boolean } = { bumpCustomerStats: true },
  ): Promise<void> {
    // PASS 2 — PAID-transition side-effects moved into PaymentFinalizer
    // verbatim. Still invoked inside the facade-owned $transaction.
    return this.finalizer.finalizeFullyPaid(
      tx,
      order,
      customerPhone,
      closingAmount,
      opts,
    );
  }

  /**
   * Post-commit loyalty crediting. Called by every payment-create
   * orchestrator AFTER its outer `$transaction` resolves — running
   * inside the tx would push the interactive-transaction budget over
   * the 5s ceiling (loyalty does its own read-update-write). Idempotent
   * on (customer, order); retries are safe.
   */
  private async creditLoyaltyForFinalizedOrder(
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    // PASS 2 — post-commit loyalty crediting moved into PaymentFinalizer.
    return this.finalizer.creditLoyaltyForFinalizedOrder(orderId, tenantId);
  }

  /**
   * Build the immutable receipt snapshot for a payment row. Shared by
   * every payment-creation path (create, splitBill, payByItems,
   * writeOff) so each one persists the same reprint-safe artifact —
   * customer self-pay via PayTR, waiter cash, manager write-off all
   * get a snapshot. Without this, only the legacy single-payment
   * path wrote a snapshot, and customer self-pay receipts were null.
   *
   * Snapshot generation is wrapped in a try/catch and degrades to
   * Prisma.JsonNull on failure — the convenience reprint feature
   * must NOT block a payment from being recorded.
   */
  private async buildReceiptSnapshotForPayment(
    tx: Prisma.TransactionClient,
    orderId: string,
    tenantId: string,
    paymentInputs: { method: string; transactionId: string | null },
  ): Promise<Prisma.InputJsonValue | typeof Prisma.JsonNull> {
    // PASS 2 — receipt-snapshot construction moved into PaymentFinalizer.
    return this.finalizer.buildReceiptSnapshotForPayment(
      tx,
      orderId,
      tenantId,
      paymentInputs,
    );
  }

  /**
   * Per-Payment customer linkage for the progressive flow. Each diner
   * can hand the waiter their own phone; their customer.totalSpent
   * gets bumped by ONLY this payment's amount, not the whole order.
   *
   * totalOrders semantics: incremented only the FIRST time this
   * customer appears on this order (so a single diner paying with
   * three swipes doesn't show up as +3 orders in their lifetime).
   */
  private async linkCustomerForPayment(
    tx: Prisma.TransactionClient,
    payment: {
      id: string;
      orderId: string;
      tenantId: string;
      amount: Prisma.Decimal | number | string;
    },
    phone: string,
  ): Promise<void> {
    // PASS 2 — per-payment CRM linkage moved into PaymentFinalizer.
    return this.finalizer.linkCustomerForPayment(tx, payment, phone);
  }

  /**
   * Run the bounded-retry / Sentry-instrumented auto-invoice trigger.
   * Shared by all three payment paths so we don't end up with three
   * subtly different retry policies.
   *
   * If `paymentId` is supplied, generates a per-Payment fatura (Turkish
   * e-fatura compliance: each customer in a progressive flow gets
   * their own invoice with the correct payment method + KDV lines for
   * only what they bought). Otherwise generates an order-level
   * invoice (the legacy single-payment / split-bill flow).
   */
  private async maybeGenerateAutoInvoice(
    orderId: string,
    tenantId: string,
    paymentId?: string,
  ): Promise<void> {
    // PASS 2 — bounded-retry auto-invoice trigger moved into
    // PaymentFinalizer. Runs AFTER the outer $transaction commits.
    return this.finalizer.maybeGenerateAutoInvoice(
      orderId,
      tenantId,
      paymentId,
    );
  }

  /**
   * Post-commit physical-yazarkasa (ÖKC) fiscal receipt. Best-effort and
   * strictly gated inside the finalizer (only fires when the tenant has a
   * physical yazarkasa FiscalDeviceRecord — the cloud e-Fatura/e-Arşiv path
   * is owned by the accounting auto-invoice above, so the two never
   * double-fiscalize). Idempotent per order. Called only on the order's
   * FULLY-PAID transition; a no-op for everyone without an ÖKC device.
   */
  private async maybeIssueYazarkasaReceipt(
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    return this.finalizer.maybeIssueYazarkasaReceipt(orderId, tenantId);
  }

  /**
   * Post-commit REAL table-analytics aggregation. Runs on every fully-paid
   * transition so the paid analytics tabs reflect genuine Order/Payment data.
   * Best-effort inside the finalizer (never blocks the payment).
   */
  private async recordTableAnalyticsForPaidOrder(
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    return this.finalizer.recordTableAnalyticsForPaidOrder(orderId, tenantId);
  }

  /**
   * Everything that follows a bill being closed, after the commit: invoice
   * for whatever has not been invoiced per payment yet, yazarkasa receipt,
   * points, table analytics and recipe stock. Each step is best effort; the
   * payment itself is already safe.
   */
  private async runCloseOut(orderId: string, tenantId: string) {
    await this.maybeGenerateAutoInvoice(orderId, tenantId);
    await this.maybeIssueYazarkasaReceipt(orderId, tenantId);
    await this.creditLoyaltyForFinalizedOrder(orderId, tenantId);
    await this.recordTableAnalyticsForPaidOrder(orderId, tenantId);
    // A counter sale goes straight from "new" to "paid" and never passes the
    // kitchen status that normally draws the ingredients.
    try {
      const drawn = await this.stockDeductionService?.deductForOrder(
        orderId,
        tenantId,
        OrderStatus.PAID,
      );
      if (drawn?.lowStockAlerts?.length) {
        const { branchId } = await this.prisma.order.findFirstOrThrow({
          where: { id: orderId, tenantId },
          select: { branchId: true },
        });
        this.kdsGateway?.emitLowStockAlert(
          tenantId,
          branchId,
          drawn.lowStockAlerts,
        );
      }
    } catch (err: any) {
      this.logger.error(
        `Ingredient deduction failed for paid order ${orderId}: ${err.message}`,
      );
    }
  }

  /**
   * PosSettings.requireServedForDineInPayment: the food must have left the
   * kitchen before money is taken at a table. READY counts, because not every
   * restaurant marks "served" separately.
   */
  private async assertServedIfRequired(
    tx: Prisma.TransactionClient,
    order: { type: string; status: string },
    tenantId: string,
  ) {
    if (
      order.type !== "DINE_IN" ||
      order.status === OrderStatus.SERVED ||
      order.status === OrderStatus.READY
    ) {
      return;
    }
    // findFirst: Prisma rejects the compound unique with branchId null.
    const posSettings = await tx.posSettings.findFirst({
      where: { tenantId, branchId: null },
      select: { requireServedForDineInPayment: true },
    });
    if (posSettings?.requireServedForDineInPayment) {
      throw new BadRequestException(
        "Sipariş henüz hazır değil. Ayarlarınıza göre ödeme, sipariş hazır olduktan sonra alınır.",
      );
    }
  }

  /** Units guests are paying for on their phones right now, per item. */
  private async loadReservedUnits(
    db: PrismaService | Prisma.TransactionClient,
    orderIds: string[],
    tenantId: string,
  ): Promise<Map<string, number>> {
    const pending = await db.pendingSelfPayment.findMany({
      where: { tenantId, status: "PENDING", expiresAt: { gt: new Date() } },
      select: { itemsByOrder: true },
    });
    const reserved = new Map<string, number>();
    for (const intent of pending ?? []) {
      const buckets = intent.itemsByOrder as unknown as Array<{
        orderId: string;
        items?: Array<{ orderItemId: string; quantity: number }>;
      }>;
      if (!Array.isArray(buckets)) continue;
      for (const bucket of buckets) {
        if (!orderIds.includes(bucket?.orderId)) continue;
        for (const it of bucket.items ?? []) {
          reserved.set(
            it.orderItemId,
            (reserved.get(it.orderItemId) ?? 0) + it.quantity,
          );
        }
      }
    }
    return reserved;
  }

  async create(
    orderId: string,
    createPaymentDto: CreatePaymentDto,
    tenantId: string,
    initiatedByUserId: string | null = null,
  ) {
    return withTransaction(
      {
        name: "payment.create",
        op: "payment",
        tags: {
          "payment.method": createPaymentDto.method,
          "tenant.id": tenantId,
          "order.id": orderId,
        },
        data: {
          amount: createPaymentDto.amount,
        },
      },
      async () => {
        addBreadcrumb("Starting payment creation", "payment", {
          orderId,
          amount: createPaymentDto.amount,
        });

        if (
          createPaymentDto.method === PaymentMethod.ACCOUNT &&
          !createPaymentDto.customerId
        ) {
          throw new BadRequestException("Veresiye yazmak için müşteri seçin.");
        }
        if (
          createPaymentDto.method === PaymentMethod.LOYALTY &&
          !createPaymentDto.customerId
        ) {
          throw new BadRequestException("Puanla ödeme için müşteri seçin.");
        }
        if (createPaymentDto.method === PaymentMethod.HOUSE) {
          throw new BadRequestException("Zarar yazma bu ekrandan yapılamaz.");
        }
        const isRoomCharge = createPaymentDto.method === PaymentMethod.ROOM;
        if (isRoomCharge && !createPaymentDto.roomCharge?.reservationRef) {
          throw new BadRequestException(
            "Odaya yazmak için otel misafirini seçin.",
          );
        }
        if (isRoomCharge && !this.hotelPms) {
          throw new BadRequestException(
            "Otel bağlantısı şu an kullanılamıyor.",
          );
        }

        // Verify order exists and belongs to tenant (lightweight pre-check for tenant isolation)
        await this.ordersService.findOneByTenant(orderId, tenantId);

        addBreadcrumb("Payment validation passed", "payment", { orderId });

        // Idempotency fast-path: if the client supplied a key and we've already
        // recorded a payment for this (orderId, key), return that row instead of
        // creating a duplicate. The DB has a partial unique index on
        // (orderId, idempotencyKey) WHERE idempotencyKey IS NOT NULL — this
        // pre-check is a responsiveness optimization; P2002 below handles the
        // concurrent-retry race authoritatively.
        const replay = async (db: PrismaService | Prisma.TransactionClient) =>
          createPaymentDto.idempotencyKey
            ? db.payment.findFirst({
                where: {
                  orderId,
                  tenantId,
                  idempotencyKey: createPaymentDto.idempotencyKey,
                },
                include: {
                  order: {
                    include: {
                      orderItems: { include: { product: true } },
                    },
                  },
                },
              })
            : null;
        const earlier = await replay(this.prisma);
        if (earlier) return earlier;

        // Create payment and update order status in a transaction
        let result;
        let replayed = false;
        let fullyPaid = false;
        // Set once a room charge is on the hotel folio; if the transaction
        // below does not commit, the charge is taken back off the folio.
        let roomPosted: PostedRoomCharge | null = null;
        let roomBranchId: string | null = null;
        try {
          result = await this.prisma.$transaction(
            async (tx) => {
              // Serialize concurrent payment paths on the same order.
              await this.acquireOrderLock(tx, orderId, tenantId);

              // Re-fetch order inside transaction for a consistent view
              const order = await tx.order.findFirst({
                where: { id: orderId, tenantId },
              });

              if (!order) {
                throw new NotFoundException("Adisyon bulunamadı.");
              }

              // A double tap waited for the lock: the first tap may have
              // recorded this payment (and closed the bill) meanwhile.
              const existing = await replay(tx);
              if (existing) {
                replayed = true;
                return existing;
              }

              // PASS 3 — order-state guards (PAID / CANCELLED /
              // requiresApproval+PENDING_APPROVAL) moved verbatim into
              // PaymentValidator. Same exception types/messages/order, run
              // here inside the tx on the freshly-locked order, BEFORE the
              // self-pay guard and any payment write.
              this.validator.assertOrderPayable(order);

              // v3.0.1 round-5 — refuse if a customer is mid-PayTR self-pay
              // flow on this order. See assertNoConflictingSelfPayIntent's
              // doc block for the customer-charged-with-no-booking bug
              // this closes.
              await this.assertNoConflictingSelfPayIntent(
                tx,
                orderId,
                tenantId,
              );

              await this.assertServedIfRequired(tx, order, tenantId);

              // Validate payment amount against REMAINING (not total). A partial
              // payment must not be allowed to push the order into overpayment by
              // sending a second full-amount payment.
              const existingPaid = await tx.payment.aggregate({
                where: { orderId, status: PaymentStatus.COMPLETED },
                _sum: { amount: true },
              });
              const alreadyPaid = new Prisma.Decimal(
                existingPaid._sum.amount ?? 0,
              );
              const remaining = new Prisma.Decimal(order.finalAmount).sub(
                alreadyPaid,
              );
              // ±PAYMENT_TOLERANCE rounding tolerance for float-legacy callers.
              if (
                new Prisma.Decimal(createPaymentDto.amount).gt(
                  remaining.add(PAYMENT_TOLERANCE),
                )
              ) {
                throw new BadRequestException(
                  `Ödeme tutarı kalan tutardan (${remaining.toFixed(2)}) fazla olamaz.`,
                );
              }

              // Oda hesabı: post to the hotel folio before recording the
              // payment. A PMS refusal aborts the payment (nothing recorded).
              if (isRoomCharge) {
                const items = await tx.orderItem.findMany({
                  where: { orderId },
                  select: {
                    id: true,
                    parentOrderItemId: true,
                    quantity: true,
                    subtotal: true,
                    product: { select: { name: true } },
                  },
                });
                roomBranchId = order.branchId;
                roomPosted = await this.hotelPms!.post({
                  tenantId,
                  order: {
                    id: order.id,
                    orderNumber: order.orderNumber,
                    discount: order.discount,
                  },
                  items: items.map((i) => ({
                    id: i.id,
                    parentOrderItemId: i.parentOrderItemId,
                    quantity: i.quantity,
                    subtotal: i.subtotal,
                    productName: i.product?.name,
                  })),
                  alreadyPaid: Number(alreadyPaid),
                  amount: createPaymentDto.amount,
                  target: createPaymentDto.roomCharge!,
                });
              }

              // Build the receipt snapshot before payment.create so it's persisted
              // in the same transaction. Fail-soft: if tenant or order data is
              // unexpectedly missing pieces, fall back to JsonNull rather than
              // crashing the payment — this is a reprint convenience, not the
              // source of truth for accounting.
              const receiptSnapshot = await this.buildReceiptSnapshotForPayment(
                tx,
                orderId,
                tenantId,
                {
                  method: createPaymentDto.method,
                  transactionId: createPaymentDto.transactionId ?? null,
                },
              );

              // Create payment
              const payment = await tx.payment.create({
                data: {
                  amount: createPaymentDto.amount,
                  // Tip recorded separately from the goods amount; it does not
                  // participate in the tender reconciliation.
                  tipAmount: createPaymentDto.tipAmount ?? null,
                  method: createPaymentDto.method,
                  status: PaymentStatus.COMPLETED,
                  notes: createPaymentDto.notes,
                  orderId,
                  tenantId,
                  // v3.0.0 — branchId is now required (NOT NULL on Payment).
                  // Derive from the order being paid so the payment stays in the
                  // same branch as the order — staff at branch B can never book
                  // a payment that lands on a foreign branch's books.
                  branchId: order.branchId,
                  // Offline POS replay carries the real payment time.
                  paidAt: resolveOfflineTimestamp(
                    createPaymentDto.offlineCreatedAt,
                  ),
                  ...(createPaymentDto.offlineCreatedAt
                    ? {
                        createdAt: resolveOfflineTimestamp(
                          createPaymentDto.offlineCreatedAt,
                        ),
                      }
                    : {}),
                  // Persist external gateway reference + client-provided idempotency
                  // key so retries of the same request return the same payment row
                  // (enforced by the partial unique index on the schema side).
                  transactionId: roomPosted
                    ? roomPosted.transactionId
                    : createPaymentDto.transactionId,
                  idempotencyKey: createPaymentDto.idempotencyKey,
                  receiptSnapshot,
                  ...(createPaymentDto.method === PaymentMethod.ACCOUNT ||
                  createPaymentDto.method === PaymentMethod.LOYALTY
                    ? { customerId: createPaymentDto.customerId }
                    : {}),
                  ...(roomPosted && !createPaymentDto.notes
                    ? {
                        notes: [
                          createPaymentDto.roomCharge?.roomNumber
                            ? `Oda ${createPaymentDto.roomCharge.roomNumber}`
                            : null,
                          createPaymentDto.roomCharge?.guestName,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                          .slice(0, 500),
                      }
                    : {}),
                },
                include: {
                  order: {
                    include: {
                      orderItems: {
                        include: {
                          product: true,
                        },
                      },
                    },
                  },
                },
              });

              if (roomPosted) {
                await this.hotelPms!.recordPosting(tx, {
                  tenantId,
                  branchId: order.branchId,
                  orderId,
                  paymentId: payment.id,
                  posted: roomPosted,
                });
              }

              // Veresiye: the amount goes onto the customer's account in the
              // same transaction (credit-limit breach rolls the payment back).
              if (createPaymentDto.method === PaymentMethod.ACCOUNT) {
                await chargeCustomerAccount(tx, {
                  tenantId,
                  branchId: order.branchId,
                  customerId: createPaymentDto.customerId!,
                  amount: createPaymentDto.amount,
                  orderId,
                  paymentId: payment.id,
                  userId: initiatedByUserId,
                });
              }

              // Puanla ödeme: spend the points in the same transaction (a
              // short balance rolls the payment back).
              if (createPaymentDto.method === PaymentMethod.LOYALTY) {
                await spendLoyaltyPoints(tx, {
                  tenantId,
                  customerId: createPaymentDto.customerId!,
                  amount: createPaymentDto.amount,
                  orderId,
                  orderNumber: order.orderNumber,
                  paymentId: payment.id,
                });
              }

              // Check if total payments equal or exceed order amount
              const totalPaid = await tx.payment.aggregate({
                where: {
                  orderId,
                  status: PaymentStatus.COMPLETED,
                },
                _sum: {
                  amount: true,
                },
              });

              // Stay in Decimal end-to-end on the "are we fully paid?" check.
              // Number conversion drops precision on totals > ~$70k, which
              // could let a still-short order flip to PAID (M1).
              const totalPaidAmount = new Prisma.Decimal(
                totalPaid._sum.amount ?? 0,
              );
              const orderAmount = new Prisma.Decimal(order.finalAmount);

              // Close the order on a within-tolerance total. The overpayment
              // guard above accepts a payment up to remaining+PAYMENT_TOLERANCE,
              // so the PAID transition must grant the SAME ±tolerance — else a
              // kuruş-short full payment (float-legacy caller) is booked yet the
              // order is stranded SERVED forever (no invoice/loyalty/fiş, table
              // never releases). Mirrors splitBill + payByItems (M13).
              if (totalPaidAmount.gte(orderAmount.sub(PAYMENT_TOLERANCE))) {
                fullyPaid = true;
                await this.finalizeFullyPaid(
                  tx,
                  order,
                  createPaymentDto.customerPhone,
                  orderAmount,
                );
              }

              addBreadcrumb("Payment completed successfully", "payment", {
                paymentId: payment.id,
              });
              return payment;
            },
            // A room charge makes one HTTP call to the PMS inside the
            // transaction; give it room beyond Prisma's 5s default.
            isRoomCharge ? { timeout: 30_000, maxWait: 5_000 } : undefined,
          );
        } catch (err) {
          // The folio was charged but the till recorded nothing: undo it.
          if (roomPosted) {
            await this.hotelPms!.compensate(
              tenantId,
              roomBranchId,
              orderId,
              roomPosted,
            );
          }
          // Partial unique index on (orderId, idempotencyKey) WHERE key IS NOT
          // NULL — a concurrent retry with the same key races to insert and
          // only one wins. Losers surface the already-stored payment so the
          // client gets an idempotent response.
          if (
            err instanceof Prisma.PrismaClientKnownRequestError &&
            err.code === "P2002" &&
            createPaymentDto.idempotencyKey
          ) {
            const existing = await replay(this.prisma);
            if (existing) return existing;
          }
          throw err;
        }

        if (replayed) return result;
        // After the commit, and only once the bill is closed.
        if (fullyPaid) await this.runCloseOut(orderId, tenantId);
        this.safeEmitPaymentSuccess(tenantId, result, initiatedByUserId);

        return result;
      },
    );
  }

  async findByOrder(orderId: string, tenantId: string) {
    // Verify order exists and belongs to tenant
    await this.ordersService.findOneByTenant(orderId, tenantId);

    // Defence-in-depth: also filter payments by tenantId. The pre-check
    // above ensures the order is the caller's, but a future regression
    // (e.g. removing the pre-check or fetching by something other than
    // orderId) would re-introduce IDOR. The compound filter makes the
    // call safe in isolation.
    return this.prisma.payment.findMany({
      where: { orderId, tenantId },
      orderBy: { createdAt: "desc" },
    });
  }

  // Valid payment status transitions
  private static readonly VALID_PAYMENT_TRANSITIONS: Record<
    PaymentStatus,
    PaymentStatus[]
  > = {
    [PaymentStatus.PENDING]: [PaymentStatus.COMPLETED, PaymentStatus.FAILED],
    [PaymentStatus.COMPLETED]: [PaymentStatus.REFUNDED],
    [PaymentStatus.FAILED]: [],
    [PaymentStatus.REFUNDED]: [],
  };

  async updateStatus(id: string, status: PaymentStatus, tenantId: string) {
    // Pre-filter by tenantId so the lookup itself rejects cross-tenant
    // IDs — the prior implementation fetched by id alone, then validated
    // the tenant via a separate ordersService.findOne() call. That two-step
    // pattern created a window where an attacker who guessed a foreign
    // payment id could race past the validation. One atomic query, no race.
    const payment = await this.prisma.payment.findFirst({
      where: { id, tenantId },
      include: {
        order: true,
      },
    });

    if (!payment) {
      throw new NotFoundException("Ödeme bulunamadı.");
    }

    // Validate payment state transition
    const currentStatus = payment.status as PaymentStatus;
    const validTransitions =
      PaymentsService.VALID_PAYMENT_TRANSITIONS[currentStatus] || [];
    if (!validTransitions.includes(status)) {
      throw new BadRequestException(
        `Invalid payment status transition: ${currentStatus} -> ${status}. Allowed: ${validTransitions.join(", ") || "none"}`,
      );
    }

    if (status === PaymentStatus.REFUNDED) {
      return this.unwindPayment(payment, tenantId);
    }

    // Defence-in-depth: tenantId in the WHERE so a regression of the
    // findFirst pre-check at line 705 can't expose cross-tenant writes
    // on non-refund transitions (e.g. COMPLETED → FAILED).
    const claim = await this.prisma.payment.updateMany({
      where: { id, tenantId },
      data: {
        status,
        paidAt: status === PaymentStatus.COMPLETED ? new Date() : null,
      },
    });
    if (claim.count === 0) {
      throw new NotFoundException("Ödeme bulunamadı.");
    }
    // Defence-in-depth — the compound updateMany above proved tenant
    // ownership; keep the same compound WHERE on the post-write read so
    // a future reorder of these steps can't regress into a cross-tenant
    // leak (same pattern as the inner-tx writes at L894 above).
    return this.prisma.payment.findFirstOrThrow({ where: { id, tenantId } });
  }

  /**
   * "Ödemeyi geri al": a payment was taken by mistake (wrong method, wrong
   * amount, wrong table) or the guest gets the money back.
   *
   * The bill opens again when other payments remain on it, or when `reopen`
   * is set. Without either, nothing is left of the sale and it is cancelled.
   */
  async refund(
    orderId: string,
    paymentId: string,
    dto: { reason?: string; reopen?: boolean },
    scope: BranchScope,
  ) {
    const payment = await this.prisma.payment.findFirst({
      where: {
        id: paymentId,
        orderId,
        tenantId: scope.tenantId,
        order: { branchId: scope.branchId },
      },
      include: { order: true },
    });
    if (!payment) throw new NotFoundException("Ödeme bulunamadı.");
    if (payment.status !== PaymentStatus.COMPLETED) {
      throw new BadRequestException("Bu ödeme zaten geri alınmış.");
    }
    if (payment.order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException("İptal edilmiş adisyonun ödemesi yok.");
    }
    const refunded = await this.unwindPayment(payment, scope.tenantId, {
      ...dto,
      scope,
    });
    const order = await this.prisma.order.findFirstOrThrow({
      where: { id: orderId, tenantId: scope.tenantId },
      select: { id: true, status: true },
    });
    return { payment: refunded, order };
  }

  /**
   * Take one COMPLETED payment back, with everything it caused: order
   * status, table, item allocations, veresiye / points / deposit, customer
   * totals, stock and invoices.
   */
  private async unwindPayment(
    payment: Prisma.PaymentGetPayload<{ include: { order: true } }>,
    tenantId: string,
    opts: { reason?: string; reopen?: boolean; scope?: BranchScope } = {},
  ) {
    const id = payment.id;
    // Oda hesabı: take the charge off the hotel folio first. If the PMS
    // refuses, the refund is refused too (the guest would still owe it).
    if (payment.method === PaymentMethod.ROOM && this.hotelPms) {
      await this.hotelPms.cancelForPayment(tenantId, id);
    }
    const outcome = await this.prisma.$transaction(async (tx) => {
      // Same lock every payment path takes: two refunds on one order, or a
      // refund racing a payment, run one after the other.
      await this.acquireOrderLock(tx, payment.orderId, tenantId);
      const locked =
        (await tx.order.findFirst({
          where: { id: payment.orderId, tenantId },
        })) ?? payment.order;
      const others = await tx.payment.findMany({
        where: {
          orderId: payment.orderId,
          status: PaymentStatus.COMPLETED,
          id: { not: id },
        },
        include: { orderItemPayments: { select: { id: true } } },
      });
      const own = await tx.orderItemPayment.findMany({
        where: { paymentId: id },
        select: { id: true },
      });

      // Atomic claim: a double tap finds the row no longer COMPLETED.
      const claim = await tx.payment.updateMany({
        where: { id, status: PaymentStatus.COMPLETED },
        data: {
          status: PaymentStatus.REFUNDED,
          paidAt: null,
          // These keys name the order or the deposit, not one attempt: the
          // same write-off or deposit may be booked again after this. A
          // guest's card payment keeps its key, so a late bank callback can
          // not book it twice.
          ...(/^(writeoff|deposit):/.test(payment.idempotencyKey ?? "")
            ? { idempotencyKey: null }
            : {}),
        },
      });
      if (claim.count === 0) {
        throw new BadRequestException("Bu ödeme zaten geri alınmış.");
      }

      if (payment.method === PaymentMethod.ACCOUNT) {
        await reverseAccountCharge(tx, tenantId, id);
      }
      if (payment.method === PaymentMethod.LOYALTY && payment.customerId) {
        await refundLoyaltyPoints(tx, {
          tenantId,
          customerId: payment.customerId,
          amount: payment.amount,
          orderId: payment.orderId,
          paymentId: id,
        });
      }
      await releaseDeposit(
        tx,
        tenantId,
        payment.orderId,
        payment.idempotencyKey ?? null,
      );

      // The units become payable again.
      await tx.orderItemPayment.deleteMany({ where: { paymentId: id } });

      const wasPaid = locked.status === OrderStatus.PAID;
      const leavesPaid =
        wasPaid &&
        sumPayments(others).lt(
          new Prisma.Decimal(locked.finalAmount).sub(PAYMENT_TOLERANCE),
        );
      let status = locked.status as OrderStatus;
      if (leavesPaid) {
        const cancel = others.length === 0 && !opts.reopen;
        status = cancel ? OrderStatus.CANCELLED : OrderStatus.SERVED;
        await tx.order.update({
          where: { id: payment.orderId },
          data: cancel
            ? {
                status,
                paidAt: null,
                cancelledAt: new Date(),
                ...(opts.scope ? { cancelledById: opts.scope.userId } : {}),
                ...(opts.reason ? { cancelReason: opts.reason } : {}),
              }
            : { status, paidAt: null },
        });
        if (!cancel && locked.tableId) {
          await tx.table.updateMany({
            where: { id: locked.tableId, tenantId: locked.tenantId },
            data: { status: TableStatus.OCCUPIED, reservationHoldId: null },
          });
        }
        if (cancel) await reverseEarnedPoints(tx, tenantId, payment.orderId);
      }
      await rollBackCustomerStats(tx, {
        order: locked,
        payment: { ...payment, orderItemPayments: own ?? [] },
        others,
        leavesPaid,
      });

      if (opts.scope) {
        const actor = await tx.user.findFirst({
          where: { id: opts.scope.userId, tenantId },
          select: { firstName: true, lastName: true },
        });
        await tx.orderAuditEvent.create({
          data: {
            tenantId,
            branchId: locked.branchId,
            orderId: payment.orderId,
            orderNumber: locked.orderNumber,
            type: OrderAuditType.REFUND,
            amount: payment.amount,
            reason: opts.reason ?? null,
            actorId: opts.scope.userId,
            actorName: actor
              ? `${actor.firstName} ${actor.lastName}`.trim()
              : "Bilinmeyen kullanıcı",
            actorRole: opts.scope.role,
            details: { paymentId: id, method: payment.method, status },
          },
        });
      }
      const refunded = await tx.payment.findUnique({ where: { id } });
      return { refunded, leavesPaid, status, branchId: locked.branchId };
    });

    const cancelled =
      outcome.leavesPaid && outcome.status === OrderStatus.CANCELLED;
    if (cancelled) {
      try {
        await this.stockDeductionService?.reverseForOrder(
          payment.orderId,
          tenantId,
        );
      } catch (err: any) {
        this.logger.error(
          `CRITICAL: stock reversal failed for refunded order ${payment.orderId}: ${err.message}`,
          err.stack,
        );
        Sentry.captureException(err, {
          tags: { event: "REFUND_STOCK_REVERSAL_FAILED", tenantId },
          extra: { orderId: payment.orderId, paymentId: id },
        });
      }
      try {
        await this.ordersService.reverseProductStockForOrder(
          payment.orderId,
          tenantId,
        );
      } catch (err: any) {
        this.logger.error(
          `Product stock reversal failed for refunded order ${payment.orderId}: ${err.message}`,
        );
      }
    }

    // İade faturası. Nothing of the sale left: every invoice is reversed.
    // Bill open again: the refunded payment's own invoice and the bill's
    // invoice are reversed, the other guests' own invoices stand, and
    // closing the bill again invoices what is not covered.
    if (this.salesInvoiceService) {
      try {
        if (cancelled) {
          await this.salesInvoiceService.createRefundCreditNote(
            payment.orderId,
            tenantId,
          );
        } else {
          await this.salesInvoiceService.createRefundCreditNoteForPayment(
            id,
            tenantId,
          );
          if (outcome.leavesPaid) {
            await this.salesInvoiceService.reverseBillInvoices(
              payment.orderId,
              tenantId,
            );
          }
        }
      } catch (err: any) {
        this.logger.error(
          `Credit-note (İade faturası) generation failed for refunded payment ${id}: ${err.message}`,
        );
      }
    }

    if (outcome.leavesPaid) {
      this.emitOrderStatus(
        tenantId,
        outcome.branchId,
        payment.orderId,
        outcome.status,
      );
    }
    return outcome.refunded;
  }

  // ========================================
  // SPLIT BILL
  // ========================================

  async splitBill(
    orderId: string,
    dto: SplitBillDto,
    tenantId: string,
    initiatedByUserId: string | null = null,
  ) {
    // Per-entry idempotency: the entry's own key, or one derived from the
    // batch key and position, so a retry of the whole body is recognised.
    const keys = dto.payments.map(
      (entry, idx) =>
        entry.idempotencyKey ??
        (dto.idempotencyKey ? `${dto.idempotencyKey}:${idx}` : undefined),
    );

    // All validation and payment creation inside transaction for race-condition safety
    const result = await this.prisma.$transaction(async (tx) => {
      // Serialize concurrent payment paths on the same order so two
      // simultaneous splits can't both pass the remaining-amount check.
      await this.acquireOrderLock(tx, orderId, tenantId);

      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId },
        include: {
          orderItems: { include: { product: true } },
          payments: { where: { status: PaymentStatus.COMPLETED } },
        },
      });

      if (!order) {
        throw new NotFoundException("Adisyon bulunamadı.");
      }

      // Looked up under the lock, before any other check: the first call may
      // have closed the bill already, and its answer is still the answer.
      const known = keys.filter((k): k is string => !!k);
      if (known.length > 0) {
        const existing = await tx.payment.findMany({
          where: { orderId, tenantId, idempotencyKey: { in: known } },
          orderBy: { createdAt: "asc" },
        });
        if (existing.length > 0) {
          return {
            payments: existing,
            isFullyPaid: order.status === OrderStatus.PAID,
            replayed: true,
          };
        }
      }

      this.validator.assertOrderPayable(order);
      await this.assertServedIfRequired(tx, order, tenantId);

      // v3.0.1 round-5 — same conflicting-self-pay-intent gate as
      // create(). A waiter splitting the bill while a customer is
      // mid-PayTR on this order would otherwise race the customer's
      // settlement and trigger the manual-refund path.
      await this.assertNoConflictingSelfPayIntent(tx, orderId, tenantId);

      // PASS 3 — the Decimal-clean split-total tolerance check (remaining
      // = finalAmount − sum(completed payments); ±0.01 both directions)
      // moved verbatim into PaymentValidator. It throws the byte-identical
      // BadRequestException; `orderAmount` is reused below for the
      // fully-paid compare + the finalizeFullyPaid closing amount.
      const { orderAmount } = this.validator.validateSplitTotal(order, dto);

      const payments: Array<Awaited<ReturnType<typeof tx.payment.create>>> = [];
      // Fetch the snapshot graph (tenant + full order) ONCE — it is identical
      // for every split entry (only payment.method differs). Hoisting it out of
      // the loop avoids 2N redundant deep order reads under the FOR UPDATE lock.
      const snapshotGraph = await this.finalizer.fetchSnapshotGraph(
        tx,
        orderId,
        tenantId,
      );
      for (const [idx, entry] of dto.payments.entries()) {
        // Each entry has its own reprintable fiş (one diner cash, the next
        // card); built in memory from the pre-fetched graph.
        const receiptSnapshot = this.finalizer.buildReceiptSnapshotFromGraph(
          snapshotGraph,
          orderId,
          { method: entry.method, transactionId: null },
        );
        payments.push(
          await tx.payment.create({
            data: {
              amount: entry.amount,
              method: entry.method,
              status: PaymentStatus.COMPLETED,
              notes: entry.label || null,
              orderId: orderId,
              tenantId,
              // Derived from the order, so every entry settles in the
              // order's branch.
              branchId: order.branchId,
              paidAt: new Date(),
              idempotencyKey: keys[idx],
              receiptSnapshot,
            },
          }),
        );
      }

      // Check if order is fully paid now
      const totalPaid = await tx.payment.aggregate({
        where: { orderId: orderId, status: PaymentStatus.COMPLETED },
        _sum: { amount: true },
      });

      // Decimal compare — M2 changed `orderAmount` above to Decimal; this
      // sibling check must also stay in Decimal or the >= will be on
      // mixed types and throw at runtime / typecheck.
      const totalPaidAmount = new Prisma.Decimal(totalPaid._sum.amount ?? 0);
      // Use the SAME ±PAYMENT_TOLERANCE validateSplitTotal already grants when
      // accepting the split: it tolerates a total a kuruş short of `remaining`,
      // so the PAID transition must too — otherwise an accepted split takes the
      // money but leaves the order stranded SERVED with ~0.01 "outstanding"
      // (table held, no invoice/fiş/loyalty). Mirrors payByItems (M13).
      const isFullyPaid = totalPaidAmount.gte(
        orderAmount.sub(PAYMENT_TOLERANCE),
      );

      if (isFullyPaid) {
        await this.finalizeFullyPaid(tx, order, dto.customerPhone, orderAmount);
      }

      return { payments, isFullyPaid, replayed: false };
    });

    // A replay already ran these on the first call; doing it again would
    // print every fiş twice.
    if (!result.replayed) {
      if (result.isFullyPaid) await this.runCloseOut(orderId, tenantId);
      for (const p of result.payments) {
        this.safeEmitPaymentSuccess(tenantId, p, initiatedByUserId);
      }
    }

    return {
      orderId: orderId,
      splitType: dto.splitType,
      payments: result.payments,
      orderFullyPaid: result.isFullyPaid,
    };
  }

  // ========================================
  // PROGRESSIVE ("DUTCH-STYLE") PAYMENTS
  // ========================================

  /**
   * Settle specific OrderItem units in a single Payment. Lets a customer
   * pay only for what they personally ordered ("Alman usulü") and walk
   * away while the rest of the table stays open. The amount is derived
   * server-side from the items list — the DTO has no `amount` field so
   * the client cannot influence the total it gets charged.
   *
   * On commit:
   *  - One Payment row (status=COMPLETED) is created.
   *  - One OrderItemPayment row per entry records which units were
   *    settled (and the snapshot amount).
   *  - If the order is now fully paid, `finalizeFullyPaid` runs the
   *    same PAID transition the other two payment paths use.
   *
   * Idempotency: same partial unique index as `create()` / `splitBill()`.
   *
   * @param charged set by the QR flow only: the amount already taken from the
   *   guest's card for these units. It is booked as is.
   */
  async payByItems(
    orderId: string,
    dto: PayItemsDto,
    tenantId: string,
    initiatedByUserId: string | null = null,
    charged?: Prisma.Decimal | number | string | null,
  ) {
    const selfPay = charged !== undefined;
    return withTransaction(
      {
        name: "payment.payByItems",
        op: "payment",
        tags: {
          "payment.method": dto.method,
          "tenant.id": tenantId,
          "order.id": orderId,
        },
        data: { items: dto.items.length },
      },
      async () => {
        addBreadcrumb("Starting per-item payment", "payment", {
          orderId,
          items: dto.items.length,
        });

        // Lightweight existence check to fail fast on cross-tenant ids.
        await this.ordersService.findOneByTenant(orderId, tenantId);

        const replay = async (db: PrismaService | Prisma.TransactionClient) =>
          dto.idempotencyKey
            ? db.payment.findFirst({
                where: {
                  orderId,
                  tenantId,
                  idempotencyKey: dto.idempotencyKey,
                },
                include: { orderItemPayments: true },
              })
            : null;

        const result = await this.prisma
          .$transaction(async (tx) => {
            await this.acquireOrderLock(tx, orderId, tenantId);

            const order = await tx.order.findFirst({
              where: { id: orderId, tenantId },
              include: {
                orderItems: true,
                // Prior COMPLETED payments — used to reconcile the closing
                // payment to the exact order residual (loaded under the
                // advisory lock acquired above, so it reflects current state).
                payments: { where: { status: PaymentStatus.COMPLETED } },
              },
            });

            if (!order) {
              throw new NotFoundException("Adisyon bulunamadı.");
            }
            // The first tap may have recorded this payment (and closed the
            // bill) while this one waited for the lock.
            const existing = await replay(tx);
            if (existing) {
              return {
                payment: existing,
                allocations: existing.orderItemPayments,
                isFullyPaid: order.status === OrderStatus.PAID,
                replayed: true,
              };
            }

            this.validator.assertOrderPayable(order);
            // A card that was already charged has to be booked either way.
            if (!selfPay)
              await this.assertServedIfRequired(tx, order, tenantId);

            this.validator.resolveItemsById(order.orderItems, dto.items);
            // Sum already-paid quantities per OrderItem (only COMPLETED payments count).
            const paidAgg = await tx.orderItemPayment.groupBy({
              by: ["orderItemId"],
              where: {
                tenantId,
                orderItem: { orderId },
                payment: { status: PaymentStatus.COMPLETED },
              },
              _sum: { quantity: true },
            });
            const paidByItem = new Map<string, number>(
              paidAgg.map((r) => [r.orderItemId, r._sum.quantity ?? 0]),
            );
            // Units a guest is paying for on their phone can not be taken in
            // cash at the same time: both would be booked. (The QR flow's own
            // booking arrives here with those units reserved by itself.)
            const reservedByItem = selfPay
              ? new Map<string, number>()
              : await this.loadReservedUnits(tx, [orderId], tenantId);

            // A combo is paid as a whole: its line stands for the children
            // that carry the money. The till never sends children; the QR
            // flow does, after resolving them when the payment started.
            const comboChildIds = new Set(
              order.orderItems
                .filter((oi) => oi.parentOrderItemId)
                .map((oi) => oi.id),
            );
            if (
              !selfPay &&
              dto.items.some((d) => comboChildIds.has(d.orderItemId))
            ) {
              throw new BadRequestException(
                "Kombo bileşeni tek başına ödenemez — komboyu (ana satırı) seçin",
              );
            }
            const expandedItems = expandCombos(
              order.orderItems,
              dto.items,
              paidByItem,
              reservedByItem,
            );
            const itemsById = this.validator.resolveItemsById(
              order.orderItems,
              expandedItems,
            );

            // Validate that requested quantities don't exceed remaining.
            for (const entry of expandedItems) {
              const item = itemsById.get(entry.orderItemId)!;
              const alreadyPaid = paidByItem.get(entry.orderItemId) ?? 0;
              const reserved = reservedByItem.get(entry.orderItemId) ?? 0;
              const remaining = item.quantity - alreadyPaid;
              if (entry.quantity > remaining) {
                throw new BadRequestException(
                  `Bu üründen ödenmemiş ${remaining} adet kaldı, ${entry.quantity} adet ödenemez.`,
                );
              }
              if (entry.quantity > remaining - reserved) {
                throw new ConflictException(
                  `Bu üründen ${reserved} adedi misafir şu an telefonundan ödüyor. Ödeme bitince (en fazla 15 dakika) tekrar deneyin.`,
                );
              }
            }

            // Priced on the server from what is still due (see
            // bill-settlement): all open units together always cost exactly
            // the remaining amount, so the last payer closes the bill to the
            // kuruş and nobody can be charged past it.
            const priorPaid = sumPayments(order.payments ?? []);
            const due = Prisma.Decimal.max(
              0,
              new Prisma.Decimal(order.finalAmount).sub(priorPaid),
            );
            const open = openLines(order, priorPaid, paidByItem);
            const priced = priceEntries(open, expandedItems);
            let derivedTotal = priced.total;
            let allocationRows: PricedEntry[] = priced.entries;
            if (charged != null) {
              const taken = Prisma.Decimal.min(charged, due);
              // A few kuruş of rounding must not leave a bill open whose
              // every unit is paid; a real difference is booked as charged.
              const settles =
                derivedTotal.eq(due) &&
                due.sub(charged).abs().lte(new Prisma.Decimal("0.05"));
              if (!settles) {
                derivedTotal = taken;
                allocationRows = spreadAmount(allocationRows, taken);
              }
            }
            if (derivedTotal.lte(0)) {
              throw new BadRequestException(
                "Seçilen ürünler için ödenecek tutar yok.",
              );
            }

            // Build the per-payment receipt snapshot so this Payment
            // row carries a reprintable fiş — same artifact as the
            // legacy single-payment path. Customer self-pay (PayTR
            // webhook → payByItems) and waiter progressive flow both
            // get a snapshot. Failure inside the helper degrades to
            // JsonNull rather than blocking the payment.
            const receiptSnapshot = await this.buildReceiptSnapshotForPayment(
              tx,
              orderId,
              tenantId,
              { method: dto.method, transactionId: dto.transactionId ?? null },
            );

            const payment = await tx.payment.create({
              data: {
                amount: derivedTotal,
                method: dto.method,
                status: PaymentStatus.COMPLETED,
                notes: dto.notes,
                orderId,
                tenantId,
                // The order is the source of branch scope for every payment.
                branchId: order.branchId,
                paidAt: new Date(),
                transactionId: dto.transactionId,
                idempotencyKey: dto.idempotencyKey,
                receiptSnapshot,
              },
            });

            // Insert the per-item allocation rows.
            await tx.orderItemPayment.createMany({
              data: allocationRows.map((row) => ({
                paymentId: payment.id,
                orderItemId: row.orderItemId,
                quantity: row.quantity,
                amount: row.amount,
                tenantId,
                // v3.0.0 — branchId required on the join row too so
                // per-branch revenue queries on OrderItemPayment don't
                // need a join through Payment. Derived from the order
                // (same branch as the parent Payment by construction).
                branchId: order.branchId,
              })),
            });

            // Per-payment CRM linkage. Each diner's phone goes to
            // THEIR Customer record with stats bumped by ONLY this
            // payment's amount (not the whole order finalAmount as
            // the legacy single-payment flow does).
            if (dto.customerPhone) {
              await this.linkCustomerForPayment(
                tx,
                {
                  id: payment.id,
                  orderId,
                  tenantId,
                  amount: payment.amount,
                },
                dto.customerPhone,
              );
            }

            const orderAmount = new Prisma.Decimal(order.finalAmount);
            const fullyPaid = priorPaid
              .add(derivedTotal)
              .gte(orderAmount.sub(PAYMENT_TOLERANCE));

            if (fullyPaid) {
              // bumpCustomerStats:false because each progressive
              // payment already did its own per-customer bump above.
              // We don't want the closing payment to double-count.
              await this.finalizeFullyPaid(
                tx,
                order,
                dto.customerPhone,
                orderAmount,
                {
                  bumpCustomerStats: false,
                },
              );
            }

            return {
              payment,
              allocations: allocationRows,
              isFullyPaid: fullyPaid,
              replayed: false,
            };
          })
          .catch(async (err) => {
            if (
              err instanceof Prisma.PrismaClientKnownRequestError &&
              err.code === "P2002"
            ) {
              const existing = await replay(this.prisma);
              if (existing) {
                return {
                  payment: existing,
                  allocations: existing.orderItemPayments,
                  isFullyPaid: false,
                  replayed: true,
                };
              }
            }
            throw err;
          });
        const { payment } = result;

        // Every per-item payment gets its own fatura (guest A's invoice
        // carries A's payment method and only what A bought); the close-out
        // then invoices only what no payment invoice covers.
        if (!result.replayed) {
          await this.maybeGenerateAutoInvoice(orderId, tenantId, payment.id);
          if (result.isFullyPaid) await this.runCloseOut(orderId, tenantId);
          this.safeEmitPaymentSuccess(tenantId, payment, initiatedByUserId);
        }
        const remaining = await this.getPayableItems(orderId, tenantId);
        const orderFullyPaid = remaining.orderStatus === OrderStatus.PAID;

        addBreadcrumb("Per-item payment completed", "payment", {
          paymentId: payment.id,
          orderFullyPaid,
        });

        return {
          payment,
          itemAllocations: result.allocations.map((a) => ({
            orderItemId: a.orderItemId,
            quantity: a.quantity,
            amount: new Prisma.Decimal(a.amount).toFixed(2),
          })),
          orderFullyPaid,
          remaining,
        };
      },
    );
  }

  /**
   * Per-item paid / remaining view used by the progressive payment UI.
   * Pure read; safe to call from a polling client (though we expect
   * websocket invalidation, not polling, on the actual frontend).
   */
  /**
   * Write off the remaining balance on an order as a house loss.
   * Used by managers to close abandoned tables, comp meals, or absorb
   * disputes — anywhere the restaurant is eating the cost rather than
   * trying to collect.
   *
   * Mechanics:
   *  - Creates a single Payment with method = HOUSE, amount = exact
   *    remaining (finalAmount − sum(completed payments)), notes = reason.
   *  - Calls finalizeFullyPaid with bumpCustomerStats:false so the
   *    write-off doesn't pollute customer.totalSpent (no real money
   *    changed hands; the customer who didn't pay shouldn't get loyalty
   *    credit for the unpaid portion).
   *  - Order flips to PAID, table is released, auto-invoice fires
   *    via the same path as a normal close.
   *
   * Idempotent against the same `idempotencyKey` (defaults to a
   * deterministic value if not supplied so an accidental double-click
   * doesn't create two HOUSE payments).
   */
  async writeOff(
    orderId: string,
    dto: { reason?: string; idempotencyKey?: string },
    tenantId: string,
    initiatedByUserId: string | null = null,
  ) {
    return withTransaction(
      {
        name: "payment.writeOff",
        op: "payment",
        tags: { "tenant.id": tenantId, "order.id": orderId },
      },
      async () => {
        addBreadcrumb("Starting write-off", "payment", {
          orderId,
          reason: dto.reason,
        });

        await this.ordersService.findOneByTenant(orderId, tenantId);

        // Default key per order: a double click writes one row. Taking a
        // write-off back frees the key again (see the refund path).
        const idemKey = dto.idempotencyKey ?? `writeoff:${orderId}`;

        const result = await this.prisma.$transaction(async (tx) => {
          await this.acquireOrderLock(tx, orderId, tenantId);

          const order = await tx.order.findFirst({
            where: { id: orderId, tenantId },
          });
          if (!order) throw new NotFoundException("Adisyon bulunamadı.");
          const existing = await tx.payment.findFirst({
            where: { orderId, tenantId, idempotencyKey: idemKey },
          });
          if (existing) return { payment: existing, replayed: true };
          this.validator.assertOrderPayable(order);
          await this.assertNoConflictingSelfPayIntent(tx, orderId, tenantId);

          const completedSum = await tx.payment.aggregate({
            where: { orderId, status: PaymentStatus.COMPLETED },
            _sum: { amount: true },
          });
          const alreadyPaid = new Prisma.Decimal(completedSum._sum.amount ?? 0);
          const finalAmount = new Prisma.Decimal(order.finalAmount);
          const remaining = finalAmount.sub(alreadyPaid);
          if (remaining.lte(0)) {
            throw new BadRequestException(
              "Zarar yazılacak tutar yok; adisyonun kalanı sıfır.",
            );
          }

          // House-loss payments need a snapshot too — they're still
          // a payment row in the audit trail and some jurisdictions
          // require a fiş line for write-offs.
          const receiptSnapshot = await this.buildReceiptSnapshotForPayment(
            tx,
            orderId,
            tenantId,
            { method: "HOUSE", transactionId: null },
          );

          const payment = await tx.payment.create({
            data: {
              amount: remaining,
              method: "HOUSE",
              status: PaymentStatus.COMPLETED,
              notes: dto.reason ?? "House write-off",
              orderId,
              tenantId,
              branchId: order.branchId,
              paidAt: new Date(),
              idempotencyKey: idemKey,
              receiptSnapshot,
            },
          });

          // No bumpCustomerStats — this isn't real revenue. Also no
          // customerPhone — write-off has no payer to link.
          await this.finalizeFullyPaid(tx, order, undefined, finalAmount, {
            bumpCustomerStats: false,
          });

          return { payment, replayed: false };
        });

        // The invoice covers only money that was really collected; the
        // written-off part is left out there.
        if (!result.replayed) {
          await this.runCloseOut(orderId, tenantId);
          this.safeEmitPaymentSuccess(
            tenantId,
            result.payment,
            initiatedByUserId,
          );
        }

        addBreadcrumb("Write-off completed", "payment", {
          paymentId: result.payment.id,
        });

        return {
          payment: result.payment,
          orderFullyPaid: true,
          writtenOffAmount: result.payment.amount.toFixed(2),
        };
      },
    );
  }

  /**
   * Close a bill with nothing left to pay: everything on the house, a 100%
   * discount, or items removed until the total equals what was collected.
   * No payment row is written, because no money moved.
   */
  async closeSettled(orderId: string, tenantId: string) {
    const closed = await this.prisma.$transaction(async (tx) => {
      await this.acquireOrderLock(tx, orderId, tenantId);
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId },
        include: { payments: { where: { status: PaymentStatus.COMPLETED } } },
      });
      if (!order) throw new NotFoundException("Adisyon bulunamadı.");
      if (order.status === OrderStatus.PAID) return null; // double tap
      this.validator.assertOrderPayable(order);
      await this.assertNoConflictingSelfPayIntent(tx, orderId, tenantId);
      const finalAmount = new Prisma.Decimal(order.finalAmount);
      const remaining = finalAmount.sub(sumPayments(order.payments));
      if (remaining.gt(PAYMENT_TOLERANCE)) {
        throw new BadRequestException(
          `Adisyonda ödenmemiş ${remaining.toFixed(2)} var; önce ödemeyi alın.`,
        );
      }
      await this.finalizeFullyPaid(tx, order, undefined, finalAmount);
      return order;
    });
    if (closed) {
      await this.runCloseOut(orderId, tenantId);
      this.emitOrderStatus(
        tenantId,
        closed.branchId,
        orderId,
        OrderStatus.PAID,
      );
    }
    return { orderId, orderFullyPaid: true };
  }

  private emitOrderStatus(
    tenantId: string,
    branchId: string,
    orderId: string,
    status: OrderStatus,
  ) {
    try {
      this.kdsGateway?.emitOrderStatusChange(
        tenantId,
        branchId,
        orderId,
        status,
      );
    } catch (err) {
      this.logger.warn(
        `order status emit failed for ${orderId}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Reservation deposits (kapora) still held for this order's branch, the
   * ones booked on this order's table first. Feeds the "use deposit" picker
   * on the payment screen. Today ± 1 day keeps the list short and covers a
   * sitting that runs past midnight.
   */
  async listDepositCandidates(orderId: string, tenantId: string) {
    const order = await this.ordersService.findOneByTenant(orderId, tenantId);
    const now = new Date();
    const dayMs = 24 * 60 * 60 * 1000;
    const from = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
        dayMs,
    );
    const to = new Date(from.getTime() + 3 * dayMs);
    const rows = await this.prisma.reservation.findMany({
      where: {
        tenantId,
        branchId: order.branchId,
        depositStatus: "HELD",
        date: { gte: from, lt: to },
      },
      select: {
        id: true,
        reservationNumber: true,
        customerName: true,
        customerPhone: true,
        date: true,
        startTime: true,
        guestCount: true,
        tableId: true,
        status: true,
        depositAmount: true,
        depositMethod: true,
      },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
      take: 50,
    });
    return rows
      .map((r) => ({
        ...r,
        sameTable: !!order.tableId && r.tableId === order.tableId,
      }))
      .sort((a, b) => Number(b.sameTable) - Number(a.sameTable));
  }

  /**
   * Count a reservation's held deposit against this order's bill.
   *
   * Writes one COMPLETED Payment with method DEPOSIT_CASH / DEPOSIT_CARD for
   * min(deposit, remaining). The Z-report's CASH/CARD buckets ignore these on
   * purpose: the cash was already counted when it went into the drawer
   * (CASH_IN at booking), and a card deposit was already charged on the
   * terminal that day. The fiş tender still says cash or card correctly.
   * If the deposit is larger than the bill, the leftover stays refundable on
   * the reservation.
   */
  async applyReservationDeposit(
    orderId: string,
    reservationId: string,
    tenantId: string,
    initiatedByUserId: string | null = null,
  ) {
    return withTransaction(
      {
        name: "payment.applyDeposit",
        op: "payment",
        tags: { "tenant.id": tenantId, "order.id": orderId },
      },
      async () => {
        await this.ordersService.findOneByTenant(orderId, tenantId);
        const idemKey = `deposit:${reservationId}`;

        const result = await this.prisma.$transaction(async (tx) => {
          await this.acquireOrderLock(tx, orderId, tenantId);

          const order = await tx.order.findFirst({
            where: { id: orderId, tenantId },
          });
          if (!order) throw new NotFoundException("Adisyon bulunamadı.");
          this.validator.assertOrderPayable(order);
          await this.assertNoConflictingSelfPayIntent(tx, orderId, tenantId);

          const reservation = await tx.reservation.findFirst({
            where: { id: reservationId, tenantId, branchId: order.branchId },
          });
          if (!reservation) {
            throw new NotFoundException("Rezervasyon bulunamadı.");
          }
          if (
            reservation.depositStatus !== "HELD" ||
            !reservation.depositAmount
          ) {
            throw new BadRequestException(
              "Bu rezervasyonun kullanılacak kaporası yok.",
            );
          }

          const completedSum = await tx.payment.aggregate({
            where: { orderId, status: PaymentStatus.COMPLETED },
            _sum: { amount: true },
          });
          const alreadyPaid = new Prisma.Decimal(completedSum._sum.amount ?? 0);
          const finalAmount = new Prisma.Decimal(order.finalAmount);
          const remaining = finalAmount.sub(alreadyPaid);
          if (remaining.lte(0)) {
            throw new BadRequestException(
              "Bu adisyonda ödenecek tutar kalmadı.",
            );
          }
          const deposit = new Prisma.Decimal(reservation.depositAmount);
          const amount = Prisma.Decimal.min(deposit, remaining);

          // Claim the deposit first so two tills can't spend it twice.
          const claim = await tx.reservation.updateMany({
            where: { id: reservation.id, tenantId, depositStatus: "HELD" },
            data: {
              depositStatus: "APPLIED",
              depositAppliedAmount: amount,
              depositOrderId: orderId,
              depositSettledAt: new Date(),
            },
          });
          if (claim.count === 0) {
            throw new BadRequestException(
              "Bu kapora zaten kullanılmış. Ekranı yenileyin.",
            );
          }

          const method =
            reservation.depositMethod === "CASH"
              ? "DEPOSIT_CASH"
              : "DEPOSIT_CARD";
          const receiptSnapshot = await this.buildReceiptSnapshotForPayment(
            tx,
            orderId,
            tenantId,
            { method, transactionId: null },
          );
          const payment = await tx.payment.create({
            data: {
              amount,
              method,
              status: PaymentStatus.COMPLETED,
              notes: `Kapora — rezervasyon #${reservation.reservationNumber}`,
              orderId,
              tenantId,
              branchId: order.branchId,
              paidAt: new Date(),
              idempotencyKey: idemKey,
              receiptSnapshot,
            },
          });

          const fullyPaid = alreadyPaid
            .add(amount)
            .gte(finalAmount.sub(PAYMENT_TOLERANCE));
          if (fullyPaid) {
            await this.finalizeFullyPaid(tx, order, undefined, finalAmount);
          }

          return {
            payment,
            fullyPaid,
            leftover: deposit.sub(amount),
          };
        });

        // The close-out chain (fatura, fiş, loyalty, analytics) runs only
        // when the deposit settled the bill; otherwise the final payment
        // that closes the order runs it.
        if (result.fullyPaid) await this.runCloseOut(orderId, tenantId);
        this.safeEmitPaymentSuccess(
          tenantId,
          result.payment,
          initiatedByUserId,
        );

        return {
          payment: result.payment,
          orderFullyPaid: result.fullyPaid,
          appliedAmount: result.payment.amount.toFixed(2),
          leftoverToRefund: result.leftover.toFixed(2),
        };
      },
    );
  }

  async getPayableItems(orderId: string, tenantId: string) {
    // Single query — the (id, tenantId) where filter is the same
    // tenancy check ordersService.findOne would do; folding them into
    // one round-trip saves a DB hit on the polling read path.
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId },
      include: {
        orderItems: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          include: {
            product: true,
            modifiers: { include: { modifier: true } },
            orderItemPayments: {
              where: { payment: { status: PaymentStatus.COMPLETED } },
            },
          },
        },
        payments: {
          where: { status: PaymentStatus.COMPLETED },
          orderBy: { createdAt: "asc" },
          include: { orderItemPayments: true },
        },
      },
    });

    if (!order) {
      throw new NotFoundException("Adisyon bulunamadı.");
    }

    const finalAmount = new Prisma.Decimal(order.finalAmount);
    const paidAmount = sumPayments(order.payments);
    const remainingAmount = finalAmount.sub(paidAmount);
    const reserved = await this.loadReservedUnits(
      this.prisma,
      [orderId],
      tenantId,
    );
    const items = payableLines(
      order,
      paidAmount,
      paidUnits(order.orderItems),
      reserved,
    ).map((l) => ({
      orderItemId: l.item.id,
      productName: l.item.product?.name ?? null,
      quantity: l.quantity,
      paidQuantity: l.paidQuantity,
      reservedQuantity: l.reservedQuantity,
      remainingQuantity: l.remainingQuantity,
      unitPrice: (l.children.length > 0
        ? l.unitAmount
        : new Prisma.Decimal(l.item.unitPrice)
      ).toFixed(2),
      unitTotal: l.unitAmount.toFixed(2),
      // Paid units at today's share plus the exact rest: "all remaining
      // units" always comes out as remainingTotal on every client.
      itemTotal: l.unitAmount
        .mul(l.quantity - l.remainingQuantity)
        .add(l.remainingAmount)
        .toFixed(2),
      remainingTotal: l.remainingAmount.toFixed(2),
      modifierLabels: (l.item.modifiers || [])
        .map((m) => m.modifier?.displayName || m.modifier?.name || "")
        .filter(Boolean),
      ...(l.children.length > 0
        ? {
            isCombo: true,
            comboItems: l.children.map((c) => c.product?.name).filter(Boolean),
          }
        : {}),
    }));

    const remainingQuantity = items.reduce(
      (s, i) => s + i.remainingQuantity,
      0,
    );

    return {
      orderId: order.id,
      orderStatus: order.status,
      finalAmount: finalAmount.toFixed(2),
      paidAmount: paidAmount.toFixed(2),
      remainingAmount: remainingAmount.toFixed(2),
      remainingQuantity,
      items,
      payments: order.payments.map((p) => ({
        id: p.id,
        amount: new Prisma.Decimal(p.amount).toFixed(2),
        method: p.method,
        notes: p.notes,
        paidAt: p.paidAt,
        allocations: p.orderItemPayments.map((a) => ({
          orderItemId: a.orderItemId,
          quantity: a.quantity,
          amount: new Prisma.Decimal(a.amount).toFixed(2),
        })),
      })),
    };
  }

  async getGroupBillSummary(scope: BranchScope, groupId: string) {
    // v3.0.0 — branch-scoped: the table group, by construction, lives
    // in one branch; this gate stops a manager in branch A from
    // viewing a sister-branch's combined bill by coercion of groupId.
    const tables = await this.prisma.table.findMany({
      where: { groupId, ...branchScope(scope) },
      include: {
        orders: {
          where: {
            status: { notIn: [OrderStatus.PAID, OrderStatus.CANCELLED] },
          },
          include: {
            orderItems: {
              include: {
                product: true,
                modifiers: { include: { modifier: true } },
                // Per-item paid-quantity breakdown for the progressive
                // payment UI's tab strip across a merged-table group.
                orderItemPayments: {
                  where: { payment: { status: PaymentStatus.COMPLETED } },
                },
              },
            },
            payments: { where: { status: PaymentStatus.COMPLETED } },
          },
        },
      },
      orderBy: { number: "asc" },
    });

    if (tables.length === 0) {
      throw new NotFoundException("Masa grubu bulunamadı.");
    }

    const allOrders = tables.flatMap((t) => t.orders);
    const reserved = await this.loadReservedUnits(
      this.prisma,
      allOrders.map((o) => o.id),
      scope.tenantId,
    );
    const allItems = allOrders.flatMap((o) =>
      payableLines(
        o,
        sumPayments(o.payments),
        paidUnits(o.orderItems),
        reserved,
      ).map((l) => ({
        id: l.item.id,
        orderId: o.id,
        orderNumber: o.orderNumber,
        tableNumber: tables.find((t) => t.id === o.tableId)?.number,
        productName: l.item.product?.name,
        quantity: l.quantity,
        paidQuantity: l.paidQuantity,
        remainingQuantity: l.remainingQuantity,
        unitPrice: l.unitAmount.toNumber(),
        subtotal: l.remainingAmount.toNumber(),
        modifiers: l.item.modifiers?.map((m) => ({
          name: m.modifier?.displayName || m.modifier?.name,
          price: Number(m.modifier?.priceAdjustment || 0),
        })),
      })),
    );

    // Group bill totals in Decimal end-to-end so cross-table groups
    // crossing ~₺70k don't drift on the kuruş (Number loses precision
    // past 2^53/100 = ~₺90B but cumulative add/sub error shows up much
    // earlier when summing many invoices).
    const totalAmount = allOrders.reduce<Prisma.Decimal>(
      (sum, o) => sum.add(new Prisma.Decimal(o.finalAmount)),
      new Prisma.Decimal(0),
    );
    const totalPaid = allOrders.reduce<Prisma.Decimal>(
      (sum, o) =>
        sum.add(
          o.payments.reduce<Prisma.Decimal>(
            (ps, p) => ps.add(new Prisma.Decimal(p.amount)),
            new Prisma.Decimal(0),
          ),
        ),
      new Prisma.Decimal(0),
    );
    const remainingAmount = totalAmount.sub(totalPaid);

    return {
      groupId,
      tables: tables.map((t) => ({ id: t.id, number: t.number })),
      orders: allOrders.map((o) => {
        const paid = o.payments.reduce<Prisma.Decimal>(
          (s, p) => s.add(new Prisma.Decimal(p.amount)),
          new Prisma.Decimal(0),
        );
        return {
          id: o.id,
          orderNumber: o.orderNumber,
          tableId: o.tableId,
          finalAmount: Number(o.finalAmount),
          paidAmount: paid.toNumber(),
        };
      }),
      items: allItems,
      summary: {
        totalAmount: totalAmount.toNumber(),
        totalPaid: totalPaid.toNumber(),
        remainingAmount: remainingAmount.toNumber(),
      },
    };
  }
}
