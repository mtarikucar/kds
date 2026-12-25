import { chargeLines, loadChargesTaxRate } from "./order-charges.calculator";
import {
  Injectable,
  NotFoundException,
  ConflictException,
  Optional,
  Logger,
  Inject,
  forwardRef,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  PaymentStatus,
  OrderStatus,
} from "../../../common/constants/order-status.enum";
import { TableStatus } from "../../tables/dto/create-table.dto";
import { StampCardService } from "../../customers/stamp-card.service";
import { LoyaltyService } from "../../customers/loyalty.service";
import * as Sentry from "@sentry/node";
import {
  NothingToInvoiceException,
  SalesInvoiceService,
} from "../../accounting/services/sales-invoice.service";
import { AccountingSettingsService } from "../../accounting/services/accounting-settings.service";
import { ReceiptSnapshotBuilder } from "./receipt-snapshot.builder";
import { KdsGateway } from "../../kds/kds.gateway";
import { FiscalService } from "../../fiscal-core/fiscal.service";
import { TableAnalyticsProducerService } from "../../analytics/services/table-analytics-producer.service";
import {
  buildFiscalLines,
  mealCardShare,
  withoutMealCardShare,
  type FiscalLineItem,
} from "./fiscal-line-builder";
import { isMealVoucher } from "../../../common/constants/order-status.enum";

/**
 * PASS 2 of the payments.service refactor. The finalization cluster —
 * the in-transaction side-effects (lock, self-pay guard, PAID transition,
 * per-payment linkage, receipt snapshot) plus the post-commit side-effects
 * (loyalty crediting, auto-invoice, socket emit) — moved here VERBATIM
 * from PaymentsService.
 *
 * CRITICAL contract preserved from the original: every method that mutates
 * inside a transaction takes the active `tx` (Prisma.TransactionClient) as
 * its FIRST parameter and runs no $transaction of its own. PaymentsService
 * still owns and opens every $transaction boundary and calls
 * `finalizer.X(tx, ...)`. The post-commit helpers (creditLoyaltyForFinalizedOrder,
 * maybeGenerateAutoInvoice, safeEmitPaymentSuccess) run AFTER the outer
 * $transaction resolves, exactly as before.
 */
@Injectable()
export class PaymentFinalizer {
  private readonly logger = new Logger(PaymentFinalizer.name);

  constructor(
    private prisma: PrismaService,
    private receiptSnapshotBuilder: ReceiptSnapshotBuilder,
    private loyaltyService: LoyaltyService,
    @Optional()
    private salesInvoiceService?: SalesInvoiceService,
    @Optional()
    private accountingSettingsService?: AccountingSettingsService,
    @Optional()
    @Inject(forwardRef(() => KdsGateway))
    private kdsGateway?: KdsGateway,
    // FiscalCoreModule is @Global, so this resolves in production. Kept
    // @Optional so the many unit specs that construct PaymentFinalizer bare
    // (and the partial-payment paths that never touch fiscalization) keep
    // working — a null fiscalService simply skips the yazarkasa leg.
    @Optional()
    private fiscalService?: FiscalService,
    // REAL producer for the paid Table-Analytics / Customer-Behavior tabs.
    // @Optional for the same reason as fiscalService: the bare-constructor
    // unit specs don't supply it, and a missing producer simply skips the
    // metrics write (the source of truth is the Order/Payment rows).
    @Optional()
    private tableAnalyticsProducer?: TableAnalyticsProducerService,
    // Damga kartı stamps on paid orders; absent in bare unit specs.
    @Optional()
    private stampCardService?: StampCardService,
  ) {}

  /**
   * Post-commit, best-effort REAL analytics aggregation. Called on a
   * fully-paid transition (alongside loyalty/auto-invoice/yazarkasa) so the
   * paid "Table Analytics" + "Customer Behavior" tabs are populated from
   * genuine Order/Payment data — never the dev-only MockDataGenerator.
   * Swallows errors: a metrics failure must never affect the payment.
   */
  async recordTableAnalyticsForPaidOrder(
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    if (!this.tableAnalyticsProducer) return;
    await this.tableAnalyticsProducer.recordTableAnalyticsForPaidOrder(
      orderId,
      tenantId,
    );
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
  safeEmitPaymentSuccess(
    tenantId: string,
    payment: any,
    initiatedByUserId: string | null = null,
  ): void {
    if (!this.kdsGateway) return;
    try {
      this.kdsGateway.emitPaymentSuccess(
        tenantId,
        payment.branchId,
        {
          id: payment.id,
          orderId: payment.orderId,
          amount: payment.amount,
          method: payment.method,
          receiptSnapshot: payment.receiptSnapshot,
        },
        initiatedByUserId,
      );
    } catch (err) {
      this.logger.warn(
        `payment:success emit failed for ${payment?.id}: ${(err as Error).message}`,
      );
    }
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
  async acquireOrderLock(
    tx: Prisma.TransactionClient,
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    // Restrict the lock to (id, tenantId) so a foreign tenantId can't
    // squat a row it doesn't own.
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM orders WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException("Adisyon bulunamadı.");
    }
  }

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
  async assertNoConflictingSelfPayIntent(
    tx: Prisma.TransactionClient,
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    const now = new Date();
    const pending = await tx.pendingSelfPayment.findMany({
      where: { tenantId, status: "PENDING", expiresAt: { gt: now } },
      select: { itemsByOrder: true },
    });
    const conflict = (pending ?? []).some((intent) => {
      const buckets = intent.itemsByOrder as Array<{ orderId: string }>;
      return (
        Array.isArray(buckets) && buckets.some((b) => b?.orderId === orderId)
      );
    });
    if (conflict) {
      throw new ConflictException(
        "Bir misafir bu adisyonu şu an telefonundan ödüyor. Ödeme bitince (en fazla 15 dakika) tekrar deneyin.",
      );
    }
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
   */
  async finalizeFullyPaid(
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
    // Resolve customer link (use existing customerId from order if already linked).
    let customerId: string | null = order.customerId;
    if (!customerId && customerPhone) {
      let customer = await tx.customer.findFirst({
        where: { phone: customerPhone, tenantId: order.tenantId },
      });
      if (!customer) {
        customer = await tx.customer.create({
          data: {
            phone: customerPhone,
            name: `Customer ${customerPhone}`,
            tenantId: order.tenantId,
          },
        });
      }
      customerId = customer.id;
    }

    // Never overwrite a customerPhone already stored on the order — a
    // wrong/typo phone on the closing payment would otherwise clobber
    // the linkage made at order creation time (or by the customer
    // self-order flow).
    const phoneToWrite =
      customerPhone && !order.customerPhone ? customerPhone : undefined;

    await tx.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.PAID,
        paidAt: new Date(),
        ...(customerId && customerId !== order.customerId && { customerId }),
        ...(phoneToWrite && { customerPhone: phoneToWrite }),
      },
    });

    // Release the table when no other active orders remain on it.
    // v2.8.93 — table update uses updateMany with (id, tenantId) compound
    // WHERE so a wrong/spoofed tableId can never mark another tenant's
    // table AVAILABLE. The pre-fix used update() with id-only which would
    // happily mutate any tenant's row that matched on id.
    if (order.tableId) {
      const otherActiveOrders = await tx.order.count({
        where: {
          tableId: order.tableId,
          id: { not: order.id },
          status: { notIn: [OrderStatus.PAID, OrderStatus.CANCELLED] },
        },
      });
      if (otherActiveOrders === 0) {
        await tx.table.updateMany({
          where: { id: order.tableId, tenantId: order.tenantId },
          data: { status: TableStatus.AVAILABLE },
        });
        // The party has paid and the table is free again, so the reservation
        // that sat here is over. Left alone it stayed "seated" until someone
        // remembered to close it by hand, and kept its slot blocked.
        await tx.reservation.updateMany({
          where: {
            tableId: order.tableId,
            tenantId: order.tenantId,
            status: "SEATED",
          },
          data: { status: "COMPLETED", completedAt: new Date() },
        });
      }
    }

    // Bump customer lifetime stats. Opt-out exists because the prior
    // splitBill behaviour did NOT touch customer.totalSpent (the
    // DTO had a customerPhone field but the service never used it).
    // Keeping the helper opt-in for that path avoids silently
    // inflating CRM totals on the first deploy after the refactor.
    if (opts.bumpCustomerStats !== false && customerId) {
      // v2.8.93 — findFirst with tenantId scope replaces findUnique({id}).
      // Same risk class as the table update above: a customerId pointing
      // at another tenant's customer would otherwise let payment
      // finalization mutate totalOrders/totalSpent on the foreign row.
      const customer = await tx.customer.findFirst({
        where: { id: customerId, tenantId: order.tenantId },
      });
      if (customer) {
        // Atomic increments — NOT a read-compute-absolute-write (same
        // lost-update class as linkCustomerForPayment: two full-order payments
        // for the SAME customer settling concurrently would each read
        // totalSpent=N and both write an absolute N+own, losing one). Prisma
        // { increment } compiles to `SET x = x + $n`, lost-update-safe at any
        // isolation. Tenant ownership was just verified by the findFirst above,
        // so keying the write by id alone is safe.
        const updated = await tx.customer.update({
          where: { id: customerId },
          data: {
            totalOrders: { increment: 1 },
            totalSpent: { increment: new Prisma.Decimal(closingAmount) },
            lastVisit: new Date(),
          },
        });
        // averageOrder derived from the AUTHORITATIVE post-increment totals
        // (second same-row/same-tx write, can't itself race).
        const newAverageOrder =
          updated && updated.totalOrders > 0
            ? new Prisma.Decimal(updated.totalSpent).div(updated.totalOrders)
            : new Prisma.Decimal(0);
        await tx.customer.update({
          where: { id: customerId },
          data: { averageOrder: newAverageOrder },
        });
      }
    }
  }

  /**
   * Post-commit loyalty crediting. Called by every payment-create
   * orchestrator AFTER its outer `$transaction` resolves — running
   * inside the tx would push the interactive-transaction budget over
   * the 5s ceiling (loyalty does its own read-update-write). Idempotent
   * on (customer, order); retries are safe.
   */
  async creditLoyaltyForFinalizedOrder(
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    // Damga kartı: stamps for a paid order linked to a card holder.
    // Independent of points (own idempotency per customer+order).
    if (this.stampCardService) {
      await this.stampCardService
        .creditOrder(orderId, tenantId)
        .catch((err: any) =>
          this.logger.warn(
            `stampCard.creditOrder failed for order=${orderId}: ${err?.message ?? err}`,
          ),
        );
    }
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: {
          customerId: true,
          finalAmount: true,
          status: true,
          orderNumber: true,
        },
      });
      if (!order?.customerId || order.status !== "PAID") return;
      // Points earn on what was paid with money: the part paid with points
      // (LOYALTY payments) earns nothing.
      const pointsPaid = await this.prisma.payment.aggregate({
        where: { orderId, method: "LOYALTY", status: "COMPLETED" },
        _sum: { amount: true },
      });
      const earnBase = Prisma.Decimal.max(
        0,
        new Prisma.Decimal(order.finalAmount as any).sub(
          pointsPaid._sum.amount ?? 0,
        ),
      );
      // v2.8.96 — pass the Decimal through directly. Pre-fix the
      // Number(finalAmount.toString()) bounce risked precision loss
      // (Number_MAX_SAFE for huge aggregates, IEEE-754 drift for
      // future fractional pointsPerCurrencyUnit). loyalty service
      // now accepts number | string | Decimal and routes through
      // Prisma.Decimal arithmetic internally.
      await this.loyaltyService.earnPointsFromOrder(
        order.customerId,
        tenantId,
        orderId,
        order.orderNumber ?? "",
        earnBase,
      );
    } catch (err: any) {
      this.logger.warn(
        `loyalty.earnPointsFromOrder post-commit failed for order=${orderId}: ${err?.message ?? err}`,
      );
    }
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
  async buildReceiptSnapshotForPayment(
    tx: Prisma.TransactionClient,
    orderId: string,
    tenantId: string,
    paymentInputs: { method: string; transactionId: string | null },
  ): Promise<Prisma.InputJsonValue | typeof Prisma.JsonNull> {
    const graph = await this.fetchSnapshotGraph(tx, orderId, tenantId);
    return this.buildReceiptSnapshotFromGraph(graph, orderId, paymentInputs);
  }

  /**
   * Fetch the loop-invariant snapshot inputs (tenant + full order graph) ONCE.
   * splitBill builds N per-entry snapshots that differ only in payment.method;
   * hoisting this out of the loop avoids 2N redundant deep order reads while the
   * order row is held under FOR UPDATE. Returns null on a tenant/order miss
   * (snapshot degrades to JsonNull, never blocking the payment write).
   *
   * The two queries here run in the same order as the old inline helper, so
   * existing payByItems mock-sequence specs are unaffected.
   */
  async fetchSnapshotGraph(
    tx: Prisma.TransactionClient,
    orderId: string,
    tenantId: string,
  ) {
    const tenantRow = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        currency: true,
        // Receipt footer "Bizi değerlendirin" QR (branch row wins over the
        // tenant-wide row). Same query, so the read count is unchanged.
        posSettings: { select: { branchId: true, googleReviewUrl: true } },
      },
    });
    if (!tenantRow) return null;
    const orderForSnap = await tx.order.findFirst({
      where: { id: orderId, tenantId },
      include: {
        orderItems: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          include: {
            product: true,
            modifiers: { include: { modifier: true } },
          },
        },
        table: true,
        // Taken before this one; a bill paid in parts lists them all.
        payments: {
          where: { status: PaymentStatus.COMPLETED },
          orderBy: { createdAt: "asc" },
          select: { method: true, amount: true },
        },
      },
    });
    if (!orderForSnap) return null;
    return { tenantRow, orderForSnap };
  }

  /** Pure (no-DB) snapshot build from a pre-fetched graph; degrades to JsonNull. */
  buildReceiptSnapshotFromGraph(
    graph: Awaited<ReturnType<PaymentFinalizer["fetchSnapshotGraph"]>>,
    orderId: string,
    paymentInputs: { method: string; transactionId: string | null },
  ): Prisma.InputJsonValue | typeof Prisma.JsonNull {
    if (!graph) return Prisma.JsonNull;
    try {
      return this.receiptSnapshotBuilder.buildReceiptSnapshot({
        tenant: {
          ...graph.tenantRow,
          reviewUrl: pickReviewUrl(
            (graph.tenantRow as any).posSettings,
            (graph.orderForSnap as any).branchId,
          ),
        },
        order: ReceiptSnapshotBuilder.toBuilderOrder(graph.orderForSnap),
        payment: {
          method: paymentInputs.method,
          transactionId: paymentInputs.transactionId,
          paidAt: new Date(),
          earlier: graph.orderForSnap.payments,
        },
      }) as unknown as Prisma.InputJsonValue;
    } catch (snapErr) {
      this.logger.warn(
        `Failed to build receipt snapshot for order ${orderId}: ${(snapErr as Error).message}`,
      );
      return Prisma.JsonNull;
    }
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
  async linkCustomerForPayment(
    tx: Prisma.TransactionClient,
    payment: {
      id: string;
      orderId: string;
      tenantId: string;
      amount: Prisma.Decimal | number | string;
    },
    phone: string,
  ): Promise<void> {
    let customer = await tx.customer.findFirst({
      where: { phone, tenantId: payment.tenantId },
    });
    if (!customer) {
      customer = await tx.customer.create({
        data: {
          phone,
          name: `Customer ${phone}`,
          tenantId: payment.tenantId,
        },
      });
    }

    // Link the payment row to the customer for audit / per-customer
    // history reads. The Payment.customerId column was added in the
    // 20260513150000_payment_customer_link migration.
    await tx.payment.update({
      where: { id: payment.id },
      data: { customerId: customer.id },
    });

    // Has this customer already paid for this order? Count any prior
    // completed Payment on the same order with the same customerId.
    // If so we only bump totalSpent (no double-count of totalOrders).
    const priorOnThisOrder = await tx.payment.count({
      where: {
        orderId: payment.orderId,
        status: PaymentStatus.COMPLETED,
        customerId: customer.id,
        id: { not: payment.id },
      },
    });

    const amount = new Prisma.Decimal(payment.amount);

    // Atomic increments — NOT a read-compute-absolute-write. This runs in the
    // caller's (READ COMMITTED) payment transaction, so two payments settling
    // for the SAME customer concurrently — e.g. one regular's phone linked on
    // two tables closed at once — would each read totalSpent=N and both write
    // an absolute N+own, losing one payment's spend (under-counted lifetime
    // value → wrong loyalty tier / CRM analytics). Prisma's { increment }
    // compiles to `SET totalSpent = totalSpent + $x`, lost-update-safe at any
    // isolation level. totalOrders is bumped only the first time this customer
    // appears on this order (idempotency preserved).
    const updated = await tx.customer.update({
      where: { id: customer.id },
      data: {
        totalSpent: { increment: amount },
        ...(priorOnThisOrder === 0 ? { totalOrders: { increment: 1 } } : {}),
        lastVisit: new Date(),
      },
    });

    // averageOrder is derived; recompute it from the AUTHORITATIVE post-
    // increment totals the DB just returned (this second write is same-row/
    // same-tx, so it can't itself race) rather than from the pre-read snapshot.
    const newAverage =
      updated && updated.totalOrders > 0
        ? new Prisma.Decimal(updated.totalSpent).div(updated.totalOrders)
        : new Prisma.Decimal(0);
    await tx.customer.update({
      where: { id: customer.id },
      data: { averageOrder: newAverage },
    });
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
  async maybeGenerateAutoInvoice(
    orderId: string,
    tenantId: string,
    paymentId?: string,
  ): Promise<void> {
    if (!this.salesInvoiceService || !this.accountingSettingsService) return;
    try {
      const accSettings =
        await this.accountingSettingsService.findByTenant(tenantId);
      if (!accSettings.autoGenerateInvoice) return;
      if (await this.hasRoomCharge(orderId, tenantId)) return;
      let lastErr: unknown;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          if (paymentId) {
            await this.salesInvoiceService.createFromPayment(
              paymentId,
              tenantId,
            );
          } else {
            await this.salesInvoiceService.createFromOrder(orderId, tenantId);
          }
          lastErr = undefined;
          break;
        } catch (err) {
          // Guests' own invoices already cover the bill: nothing to do.
          if (err instanceof NothingToInvoiceException) return;
          lastErr = err;
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, attempt * 250));
          }
        }
      }
      if (lastErr) {
        const msg =
          lastErr instanceof Error ? lastErr.message : String(lastErr);
        const stack = lastErr instanceof Error ? lastErr.stack : undefined;
        this.logger.error(
          `REVENUE_SYNC_FAILED: auto-invoice for order ${orderId}: ${msg}`,
          stack,
        );
        Sentry.captureException(lastErr, {
          tags: { event: "REVENUE_SYNC_FAILED", tenantId },
          extra: { orderId },
        });
      }
    } catch (err: any) {
      this.logger.error(
        `Auto-invoice settings lookup failed for order ${orderId}: ${err.message}`,
        err.stack,
      );
      Sentry.captureException(err, {
        tags: { event: "REVENUE_SYNC_FAILED", tenantId },
        extra: { orderId, phase: "settings-lookup" },
      });
    }
  }

  /**
   * Post-commit physical-yazarkasa (ÖKC) fiscal-receipt issuance.
   *
   * Turkey has TWO mutually-exclusive fiscalization regimes for a sale:
   *   - e-Fatura / e-Arşiv (cloud e-document) → handled by
   *     maybeGenerateAutoInvoice → SalesInvoiceService → AccountingSync, and
   *   - a physical "new generation" yazarkasa (YN ÖKC, GMP-3 via Hugin/Beko/
   *     Profilo) that prints a paper fiscal receipt at the counter.
   *
   * A tenant uses ONE of them, never both — issuing both for the same sale is
   * a double-fiscalization (the turnover would be reported twice). So this
   * leg is STRICTLY GATED: it only fires when the tenant has a configured,
   * non-retired PHYSICAL yazarkasa FiscalDeviceRecord. The cloud `efatura`
   * provider is explicitly excluded here (that pseudo-device represents the
   * e-document path, which the accounting rail already owns) — gating on it
   * would double-issue against e-Fatura.
   *
   * HONESTY NOTE: actual receipt printing depends on a certified ÖKC unit +
   * the branch's local-bridge driver (a separate wave). Until a tenant
   * registers such a device, NO FiscalDeviceRecord matches and this method is
   * a no-op — the WIRING is real even while the feature is dormant. When a
   * device IS present, FiscalService.issueReceipt enqueues the GMP-3 command
   * onto the device-mesh queue (status 'queued' until the bridge acks); it
   * never claims a fake issuance.
   *
   * Idempotent: the FiscalReceipt idempotencyKey is derived deterministically
   * from the orderId, and FiscalService.issueReceipt dedupes on
   * (tenantId, idempotencyKey) — a re-run for the same order returns the
   * existing receipt instead of double-printing.
   *
   * Best-effort: wrapped in try/catch so a fiscal-device outage NEVER blocks
   * or rolls back the payment (mirrors maybeGenerateAutoInvoice). Runs
   * post-commit, like loyalty/auto-invoice.
   */
  async maybeIssueYazarkasaReceipt(
    orderId: string,
    tenantId: string,
  ): Promise<void> {
    if (!this.fiscalService) return;
    try {
      // Resolve the order's branch so we fiscalize on THAT branch's yazarkasa.
      // A multi-branch tenant runs one GMP-3 ÖKC per branch (each reports its
      // own turnover to GİB under its own fiscal serial); the previous
      // tenant-wide "oldest device" selection cross-fiscalized every branch's
      // sales onto a single unit — a real fiscal/legal defect.
      const orderBranch = await this.prisma.order.findFirst({
        where: { id: orderId, tenantId },
        select: { branchId: true },
      });
      if (!orderBranch) return;

      // GATE: only a tenant with a real physical yazarkasa gets a paper
      // fiscal receipt. Exclude the cloud `efatura` pseudo-device (e-document
      // path owned by accounting) to avoid double-fiscalization, and skip
      // retired units. providerId in ('hugin','beko','profilo',…) = a GMP-3
      // ÖKC routed through the local bridge.
      //
      // Prefer the order's own branch device; fall back to a tenant-wide/HQ
      // device (branchId null) only when the branch has no dedicated ÖKC. A
      // branch with neither is dormant — its sales are simply not fiscalized on
      // some other branch's device.
      const device =
        (await this.prisma.fiscalDeviceRecord.findFirst({
          where: {
            tenantId,
            branchId: orderBranch.branchId,
            status: { not: "retired" },
            providerId: { not: "efatura" },
          },
          orderBy: { createdAt: "asc" },
        })) ??
        (await this.prisma.fiscalDeviceRecord.findFirst({
          where: {
            tenantId,
            branchId: null,
            status: { not: "retired" },
            providerId: { not: "efatura" },
          },
          orderBy: { createdAt: "asc" },
        }));
      if (!device) return; // dormant: no physical ÖKC configured for this branch

      // DOUBLE-FISCALIZATION GUARD: a sale is fiscalized ONCE. If this tenant
      // already reports turnover to GİB via the e-Fatura/e-Arşiv accounting
      // rail (auto-sync to a real provider), issuing a physical fiş for the
      // same sale would double-report. The accounting rail owns it — skip.
      if (this.accountingSettingsService) {
        const acc = await this.accountingSettingsService
          .findByTenant(tenantId)
          .catch(() => null);
        if (acc?.autoSync && acc.provider !== "NONE") {
          this.logger.warn(
            `Skipping yazarkasa receipt for order ${orderId}: tenant has ` +
              `e-Fatura auto-sync active (${acc.provider}) — double-fiscalization guard.`,
          );
          return;
        }
      }

      // COUPLED-FIŞ GUARD: a fiscal_coupled card terminal (GMP-3 Yazarkasa-POS)
      // charges the card AND prints the mali fiş atomically in one device op.
      // If such a charge already recorded a fiscalNo for this order, the fiş
      // exists on the device — issuing a second one here would double-fiscalize.
      const coupledFiscal = await this.prisma.paymentTerminalCharge.findFirst({
        where: { orderId, tenantId, fiscalNo: { not: null } },
        select: { id: true },
      });
      if (coupledFiscal) {
        this.logger.warn(
          `Skipping yazarkasa receipt for order ${orderId}: a fiscal-coupled ` +
            `card terminal already printed the fiş (charge ${coupledFiscal.id}).`,
        );
        return;
      }

      const order = await this.prisma.order.findFirst({
        where: { id: orderId, tenantId, status: "PAID" },
        include: {
          orderItems: {
            include: {
              product: true,
              orderItemPayments: {
                select: { paymentId: true, quantity: true },
              },
            },
          },
          payments: true,
        },
      });
      if (!order || order.orderItems.length === 0) return;

      // ROOM-CHARGE GUARD: a bill posted to a hotel folio is invoiced by the
      // hotel at checkout. Printing a fiş here as well would report the same
      // sale twice.
      if (
        order.payments.some(
          (p) => p.status === "COMPLETED" && p.method === "ROOM",
        )
      ) {
        this.logger.log(
          `Skipping yazarkasa receipt for order ${orderId}: charged to a hotel room (the hotel invoices it).`,
        );
        return;
      }

      // Build GMP-3 fiscal lines from the paid order (shared with the
      // fiscal-coupled terminal so charge+fiş prints identical lines/KDV).
      // Money in integer kuruş; the order-level discount is apportioned across
      // lines by value (largest-remainder, no drift on a legally-binding fiş);
      // line value includes paid modifiers so netCents == order.finalAmount.
      // Combo lines: the 0₺ parent is a grouping row — the money + KDV live on
      // its children. Exclude parents from the fiş so no bogus 0₺/0% line is
      // printed; children + standalone items still sum to order.finalAmount.
      const comboParentIds = new Set(
        order.orderItems
          .filter((it) => it.parentOrderItemId)
          .map((it) => it.parentOrderItemId),
      );
      const leafItems = order.orderItems.filter(
        (it) => !comboParentIds.has(it.id),
      );
      const full = buildFiscalLines(
        leafItems
          .map(
            (it): FiscalLineItem => ({
              productId: it.productId,
              productName: it.product?.name,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              modifierTotal: it.modifierTotal,
              taxRate: it.taxRate,
            }),
          )
          // Kuver / servis ücreti lines so the fiş still adds up to finalAmount.
          .concat(
            chargeLines(
              order,
              await loadChargesTaxRate(this.prisma as any, tenantId),
            ),
          ),
        order.discount,
      );

      // Paid by meal card: no fiş for that part, the card's own slip is the
      // guest's document and the card company gets the invoice.
      const meal = mealCardShare(order.payments, leafItems);
      const { lines, netCents } = withoutMealCardShare(
        full.lines,
        meal.cents,
        meal.units,
      );
      if (meal.cents > 0 && netCents <= 1) {
        this.logger.log(
          `Skipping yazarkasa receipt for order ${orderId}: paid by meal card.`,
        );
        return;
      }

      // Real per-method tender from the COMPLETED Payment rows.
      const completed = order.payments.filter(
        (p) => p.status === "COMPLETED" && !isMealVoucher(p.method),
      );
      let payments = completed.map((p) => ({
        method: this.toFiscalTender(p.method),
        amountCents: Math.round(Number(p.amount) * 100),
      }));
      const tenderedCents = payments.reduce((a, p) => a + p.amountCents, 0);

      // The tender lines MUST sum to the goods total on a fiş. With the
      // modifier-inclusive value above, a single payment reconciles exactly.
      // Split-bill per-split amounts are validated to ±0.01 of finalAmount, so
      // they can leave a few-kuruş gap — absorb that into the largest tender
      // line so the REAL per-method split is preserved and the fiş still
      // balances. Only a genuine mismatch (no COMPLETED rows, partial
      // settlement, tips/change) falls back to a single balanced cash line.
      const drift = netCents - tenderedCents;
      const toleranceCents = Math.max(1, payments.length);
      if (payments.length > 0 && Math.abs(drift) <= toleranceCents) {
        if (drift !== 0) {
          let maxIdx = 0;
          for (let i = 1; i < payments.length; i++) {
            if (payments[i].amountCents > payments[maxIdx].amountCents)
              maxIdx = i;
          }
          payments[maxIdx] = {
            ...payments[maxIdx],
            amountCents: payments[maxIdx].amountCents + drift,
          };
        }
      } else {
        if (payments.length > 0) {
          this.logger.warn(
            `Yazarkasa tender mismatch for order ${orderId}: ` +
              `payments=${tenderedCents}c net=${netCents}c — using net cash fallback`,
          );
        }
        payments = [{ method: "cash", amountCents: netCents }];
      }

      await this.fiscalService.issueReceipt({
        tenantId,
        // Order.branchId is NOT NULL; the receipt is issued at the order's branch.
        branchId: order.branchId,
        fiscalDeviceId: device.id,
        orderId,
        // Deterministic key → idempotent per order (FiscalService dedupes on
        // tenantId+idempotencyKey, so a retry/double-finalize won't double-print).
        idempotencyKey: `order-fiscal:${orderId}`,
        lines,
        payments,
        kind: "cash_receipt",
      });
    } catch (err: any) {
      // Never block the payment on a fiscal-device problem. The FiscalReceipt
      // row (queued/failed) and the ops manual-recovery panel are the durable
      // record; surface to logs/Sentry for alerting.
      this.logger.error(
        `Yazarkasa fiscal issuance failed for order ${orderId}: ${err?.message ?? err}`,
        err?.stack,
      );
      Sentry.captureException(err, {
        tags: { event: "FISCAL_RECEIPT_FAILED", tenantId },
        extra: { orderId },
      });
    }
  }

  /**
   * Map a Payment.method (CASH/CARD/DIGITAL, case-insensitive) to the GMP-3
   * fiscal tender category. Cash is the one legally-distinct category; every
   * electronic tender (CARD, DIGITAL) is non-cash and maps to `card`. There is
   * no QR/wallet payment producer in the system today, so we never emit `qr`
   * (a future wallet rail that persists a distinct method can add it).
   */
  private async hasRoomCharge(
    orderId: string,
    tenantId: string,
  ): Promise<boolean> {
    const hit = await this.prisma.payment.findFirst({
      where: { orderId, tenantId, method: "ROOM", status: "COMPLETED" },
      select: { id: true },
    });
    return Boolean(hit);
  }

  private toFiscalTender(method: string): "cash" | "card" | "voucher" {
    const m = (method ?? "").toUpperCase();
    // A reservation deposit paid in cash is still cash on the fiş.
    if (m === "CASH" || m === "DEPOSIT_CASH") return "cash";
    // Veresiye is neither cash nor card on the fiş: GMP-3 "DİĞER" tender.
    if (m === "ACCOUNT" || m === "LOYALTY") return "voucher";
    return "card";
  }
}

/** Branch-level Google review link, else the tenant-wide one, else none. */
export function pickReviewUrl(
  rows:
    | Array<{ branchId: string | null; googleReviewUrl: string | null }>
    | undefined,
  branchId: string | null | undefined,
): string | null {
  if (!Array.isArray(rows)) return null;
  const own = rows.find((r) => branchId && r.branchId === branchId);
  if (own?.googleReviewUrl) return own.googleReviewUrl;
  return rows.find((r) => r.branchId === null)?.googleReviewUrl ?? null;
}
