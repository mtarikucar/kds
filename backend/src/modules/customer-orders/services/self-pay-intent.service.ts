import { randomBytes } from "crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "@prisma/client";
import { createHash } from "crypto";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  expandCombos,
  openLines,
  paidUnits,
  priceEntries,
  sumPayments,
} from "../../orders/services/bill-settlement";
import { PaytrAdapter } from "../../payments/adapters/paytr.adapter";
import { MerchantGatewayService } from "../../merchant-gateway/merchant-gateway.service";
import { IyzicoClient } from "../../merchant-gateway/iyzico.client";
import type { MerchantGatewayConfig } from "../../merchant-gateway/merchant-gateway.constants";
import { CustomerSessionService } from "../../customers/customer-session.service";
import { DemoGuardService } from "../../demo/demo-guard.service";
import { CreatePayIntentDto } from "../dto/pay-intent.dto";
import { PaymentStatus } from "../../../common/constants/order-status.enum";
import {
  INTENT_TTL_MINUTES,
  SELF_PAY_CLOSED_STATUSES,
  selfPayError,
  truncateUtf8,
} from "./self-pay-pricing.util";
import { generateMerchantOid } from "./self-pay-merchant-oid.util";
import { SelfPayReservationService } from "./self-pay-reservation.service";

interface ItemsByOrderShape {
  orderId: string;
  /** Rows that carry the money: a combo is stored as its components. */
  items: Array<{ orderItemId: string; quantity: number }>;
  /** Charged for this order, in the restaurant's currency. */
  amount: string;
}

/** What the guest picked, with server-side prices. */
interface PricedSelection {
  itemsByOrder: ItemsByOrderShape[];
  basket: Array<[string, string, number]>;
  total: Prisma.Decimal;
}

const ORDER_FOR_PRICING = {
  orderItems: {
    orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
    include: {
      product: true,
      orderItemPayments: {
        where: { payment: { status: PaymentStatus.COMPLETED } },
      },
    },
  },
  payments: { where: { status: PaymentStatus.COMPLETED } },
};
type OrderForPricing = Prisma.OrderGetPayload<{
  include: typeof ORDER_FOR_PRICING;
}>;

/**
 * Write side of customer self-pay: validate the requested items, reserve
 * them against a PendingSelfPayment row inside a single FOR-UPDATE
 * transaction, and mint the PayTR hosted-iframe token. Extracted from
 * CustomerSelfPayService verbatim — the entire $transaction (row locks,
 * post-lock re-validate, cross-branch assertion, intent.create) stays
 * inside this one service so the lock boundary is never split.
 */
@Injectable()
export class SelfPayIntentService {
  private readonly logger = new Logger(SelfPayIntentService.name);

  constructor(
    private prisma: PrismaService,
    private paytrAdapter: PaytrAdapter,
    private customerSessionService: CustomerSessionService,
    private config: ConfigService,
    private reservations: SelfPayReservationService,
    // The RESTAURANT's own PayTR / iyzico account. Self-pay money is
    // collected only through it — never through HummyTummy's platform
    // PayTR store. MerchantGatewayModule is @Global().
    private readonly merchantGateway: MerchantGatewayService,
    private readonly iyzico: IyzicoClient,
    // Demo-tenant real-money block. REQUIRED (no @Optional) —
    // CustomerOrdersModule imports DemoGuardModule, so DI fails loud at boot
    // if a future module-wiring regression ever drops that import, instead
    // of silently no-op'ing a money guard. The `?` on the type + `?.` at the
    // call site below stay only as belt-and-suspenders (and to keep any
    // bare-`new`-constructed spec compiling).
    private readonly demoGuard?: DemoGuardService,
  ) {}

  /**
   * Resolve the PayTR return URLs for an incoming intent. Origin is
   * taken from the caller's HTTP request — that way a customer on
   * `restaurant.hummytummy.com` comes back to the same host, not the
   * platform's default. Origin must match the comma-separated regex
   * whitelist in `PAYTR_ALLOWED_RETURN_ORIGINS` (env), or we fall
   * back to the global `PAYTR_OK_URL_POS` / `PAYTR_FAIL_URL_POS`.
   *
   * Whitelisting is critical: PayTR will redirect to whatever we
   * hand them, so an attacker who could swap Origin would otherwise
   * funnel customers to a phishing page after payment.
   */
  private resolveReturnUrls(origin?: string): {
    okUrl: string;
    failUrl: string;
  } {
    const fallbackOk =
      this.config.get<string>("PAYTR_OK_URL_POS") ??
      this.config.get<string>("PAYTR_OK_URL") ??
      "http://localhost:5173/payment-result";
    const fallbackFail =
      this.config.get<string>("PAYTR_FAIL_URL_POS") ??
      this.config.get<string>("PAYTR_FAIL_URL") ??
      "http://localhost:5173/payment-result";

    if (!origin) return { okUrl: fallbackOk, failUrl: fallbackFail };

    // v2.8.94 — exact origin allowlist (was: free-form regex). Pre-fix
    // a misconfigured PAYTR_ALLOWED_RETURN_ORIGINS regex like ".*"
    // would have rewarded the attacker's chosen origin with a PayTR
    // return token; even a slightly loose pattern like
    // `https://.*\.example\.com` would have matched
    // `https://attacker.com/.example.com#`. Exact match means the env
    // value must enumerate every legitimate origin, character for
    // character. Comma-separated, parsed via URL() so a typo surfaces
    // immediately instead of silently failing as "no match".
    const allowedRaw =
      this.config.get<string>("PAYTR_ALLOWED_RETURN_ORIGINS") ?? "";
    const allowedOrigins = allowedRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((s) => {
        try {
          new URL(s);
          return true;
        } catch {
          // Malformed origin in env — log loudly so ops notices, but
          // don't take the whole startup path down.
          return false;
        }
      });

    if (!allowedOrigins.includes(origin)) {
      return { okUrl: fallbackOk, failUrl: fallbackFail };
    }

    // Origin like https://restaurant.hummytummy.com — same path
    // suffix the SPA uses for the path-based variant ("/payment-result").
    const base = origin.replace(/\/+$/, "");
    return {
      okUrl: `${base}/payment-result`,
      failUrl: `${base}/payment-result`,
    };
  }

  async createPayIntent(
    sessionId: string,
    dto: CreatePayIntentDto,
    userIp: string,
    returnOrigin?: string,
  ) {
    const session = await this.customerSessionService.requireSession(sessionId);

    // Demo-tenant real-money block. This endpoint is @Public/unauthenticated
    // (no req.user) — key off the tenantId resolved from the customer
    // session, which is the earliest point in this method it's known. First
    // check after session resolution, before any pricing/PayTR work.
    await this.demoGuard?.assertNotDemo(session.tenantId);

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: session.tenantId },
    });
    if (!tenant) throw new NotFoundException("Tenant not found");

    // Tenant-owner opt-in: needs to flip the toggle in POS settings
    // before customers can self-pay. This
    // is a deliberate guard so a restaurant without a PayTR merchant
    // account doesn't surface a button that will only ever fail.
    // v3.0.1 — findFirst (see branch-scope helper note).
    const posSettings = await this.prisma.posSettings.findFirst({
      where: { tenantId: session.tenantId, branchId: null },
      select: { enableCustomerSelfPay: true },
    });
    if (!posSettings?.enableCustomerSelfPay) {
      throw selfPayError(
        "SELF_PAY_DISABLED",
        "Self-pay is not enabled for this restaurant. Please ask the waiter to take your payment.",
      );
    }

    // Scope the orderItem lookup the same way as the read path:
    //  - Dine-in: any item on any open order at the session's table.
    //  - Takeaway/counter: only items belonging to orders this
    //    session itself created (sessionId match).
    // Either way the tenantId filter keeps the call tenant-scoped.
    // Orders waiting for the restaurant's approval are not payable yet:
    // the money would be taken for a sale that may still be refused.
    const orderScope = {
      ...(session.tableId ? { tableId: session.tableId } : { sessionId }),
      tenantId: session.tenantId,
      status: { notIn: [...SELF_PAY_CLOSED_STATUSES] },
    };

    const requested = await this.prisma.orderItem.findMany({
      where: {
        id: { in: dto.items.map((i) => i.orderItemId) },
        order: orderScope,
      },
      select: { id: true, orderId: true },
    });

    const foundIds = new Set(requested.map((i) => i.id));
    for (const entry of dto.items) {
      if (!foundIds.has(entry.orderItemId)) {
        throw new BadRequestException(
          "Seçilen ürün artık ödenebilir değil. Listeyi yenileyip tekrar deneyin.",
        );
      }
    }

    // The restaurant's own virtual-POS account. Without one, self-pay is
    // off: HummyTummy must never collect a diner's payment into its own
    // store (that would be unlicensed payment intermediation).
    const gateway = await this.merchantGateway.load(session.tenantId);
    if (!gateway) {
      throw selfPayError(
        "SELF_PAY_NO_MERCHANT_ACCOUNT",
        "Online payment is not set up for this restaurant. Please ask the waiter to take your payment.",
      );
    }

    const orderCurrency = tenant.currency || "TRY";
    if (orderCurrency !== "TRY" && orderCurrency !== "TL") {
      throw selfPayError(
        "SELF_PAY_UNSUPPORTED_CURRENCY",
        `Online payment supports TRY only (restaurant currency: ${orderCurrency}).`,
      );
    }

    // Defence-in-depth against the legacy-payment blind spot:
    // self-pay is disabled on any order that already has a Payment
    // row WITHOUT a matching OrderItemPayment allocation, because
    // those Payments came from create() or splitBill() and we can't
    // attribute them to specific items. Mixing self-pay on top of
    // them would over- or under-count remaining quantities. The
    // view-side filter already hides these orders; this guard
    // catches a stale client that still posts an intent before its
    // cache refreshes.
    const orderIdsTouched = Array.from(
      new Set(requested.map((i) => i.orderId)),
    );
    const guardedOrders = await this.prisma.order.findMany({
      where: { id: { in: orderIdsTouched }, tenantId: session.tenantId },
      // Every touched order's branchId rides through to the
      // PendingSelfPayment row; an intent must stay within one branch.
      include: ORDER_FOR_PRICING,
    });
    // Paid-in-full + non-allocation mixed-payment guard (shared with the
    // read-side hide rule). Throws ORDER_ALREADY_PAID /
    // SELF_PAY_DISABLED_MIXED_PAYMENT in the original order.
    this.reservations.assertOrdersSettleable(guardedOrders);

    // Reservations held by other in-flight PayTR intents on this
    // order. A second customer picking the same units 5 seconds
    // after the first hits a 409 here instead of double-paying.
    const reservations = await this.reservations.fetchOrderItemReservations(
      orderIdsTouched,
      session.tenantId,
    );

    const priced = this.priceSelection(guardedOrders, dto.items, reservations);
    const totalAmount = priced.total;

    const merchantOid = generateMerchantOid(session.tenantId);
    const expiresAt = new Date(Date.now() + INTENT_TTL_MINUTES * 60_000);

    // v2.8.98 — deterministic idempotency check. Pre-fix two
    // rapid-fire createPayIntent calls with the same session + same
    // item set + same total (a customer's quick double-tap on the
    // payment button before the PayTR redirect fires) each generated
    // a fresh merchantOid and the customer ended up with two PayTR
    // sessions open against the same items. The first to land at the
    // gateway won; the second got 409 from the dedup-by-status check
    // upstream but if the customer authorized BOTH the system had to
    // mark one failed + queue a refund.
    //
    // The hash spans (sessionId, sorted itemsByOrder, amount, customer
    // phone). A second tap with identical inputs lands the existing
    // PENDING intent — the URL the customer is redirected to is the
    // same one as the first tap.
    const reqHash = createHash("sha256")
      .update(sessionId)
      .update("|")
      .update(
        JSON.stringify(
          [...priced.itemsByOrder].sort((a, b) =>
            a.orderId.localeCompare(b.orderId),
          ),
        ),
      )
      .update("|")
      .update(totalAmount.toString())
      .update("|")
      .update(dto.customerPhone ?? "")
      .digest("hex")
      .slice(0, 32);
    const dedupExisting = await this.prisma.pendingSelfPayment.findFirst({
      where: {
        sessionId,
        tenantId: session.tenantId,
        status: "PENDING",
        requestHash: reqHash,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, merchantOid: true, expiresAt: true },
    });
    if (dedupExisting) {
      this.logger.log(
        `Idempotent retry hit: existing PENDING intent ${dedupExisting.merchantOid} for session=${sessionId} expires=${dedupExisting.expiresAt.toISOString()}`,
      );
      // The current PayTR session is already live; re-running the
      // token mint would create a fresh checkout URL that doesn't
      // match the one the customer is already redirected to. Surface
      // a 409 with a customer-friendly message so the QR menu can
      // poll the merchantOid path and complete the existing flow
      // instead of restarting.
      throw new ConflictException(
        "A payment for these items is already in progress — complete it in the open tab, or wait 15 minutes for it to expire.",
      );
    }

    // v2.8.97 — lock all referenced orders FOR UPDATE before
    // persisting the intent. Pre-fix the intent.create races with
    // orders.service.update's item-rewrite branch (v2.8.94 added the
    // waiter-side lock; this is the matching customer-side lock).
    // Without both sides locking the same row(s) a concurrent rewrite
    // by the waiter could delete the items referenced in itemsByOrder
    // between this validation pass and the PayTR webhook landing,
    // leaving the customer charged for items that no longer exist.
    // The intent.create stays inside the txn so a rollback on
    // validation failure also rolls back any speculative state.
    //
    // Lock order: ascending orderId string sort, so two concurrent
    // multi-order intent flows can't deadlock against each other.
    const lockOrderIds = priced.itemsByOrder.map((b) => b.orderId).sort();
    const okUrlForIntent = this.resolveReturnUrls(returnOrigin).okUrl;
    const intent = await this.prisma.$transaction(async (tx) => {
      for (const oid of lockOrderIds) {
        await tx.$queryRaw`
          SELECT id FROM orders WHERE id = ${oid} AND "tenantId" = ${session.tenantId} FOR UPDATE
        `;
      }
      // Price the same selection again UNDER the lock. Two guests picking the
      // same units run one after the other here, so the second one sees the
      // first one's reservation; and a waiter's edit in between can not leave
      // the guest paying an outdated amount.
      const lockedOrders = await tx.order.findMany({
        where: {
          id: { in: lockOrderIds },
          tenantId: session.tenantId,
          status: { notIn: [...SELF_PAY_CLOSED_STATUSES] },
        },
        include: ORDER_FOR_PRICING,
      });
      const reservedUnderLock =
        await this.reservations.fetchOrderItemReservations(
          lockOrderIds,
          session.tenantId,
          undefined,
          tx,
        );
      const now = this.priceSelection(
        lockedOrders,
        dto.items,
        reservedUnderLock,
      );
      if (JSON.stringify(now) !== JSON.stringify(priced)) {
        throw new ConflictException(
          "Adisyon az önce değişti. Listeyi yenileyip tekrar deneyin.",
        );
      }
      // v3.0.0 — assert all touched orders share a branchId before
      // we mint the PendingSelfPayment row. Cross-branch intents are
      // a UX bug that should never reach the DB FK Restrict; this
      // catches it with a clearer error first.
      const distinctBranches = Array.from(
        new Set(guardedOrders.map((o) => o.branchId)),
      );
      if (distinctBranches.length !== 1) {
        throw new BadRequestException(
          "Self-pay intent spans multiple branches — split into separate intents.",
        );
      }
      const intentBranchId = distinctBranches[0];

      return tx.pendingSelfPayment.create({
        data: {
          merchantOid,
          sessionId,
          tenantId: session.tenantId,
          branchId: intentBranchId,
          itemsByOrder: priced.itemsByOrder as unknown as Prisma.InputJsonValue,
          amount: totalAmount,
          status: "PENDING",
          customerPhone: dto.customerPhone,
          expiresAt,
          // v2.8.98 — deterministic dedup key over (session, items,
          // amount, phone); a retry tap with identical inputs hits
          // the dedupExisting branch above and short-circuits.
          requestHash: reqHash,
          gateway: gateway.provider,
          returnUrl: `${okUrlForIntent}?oid=${merchantOid}`,
        },
      });
    });

    // Build PayTR token request. Return URLs honour the caller's
    // Origin (subdomain restaurants need to come back to their own
    // host) but only if whitelisted; otherwise fall back to env.
    const { okUrl, failUrl } = this.resolveReturnUrls(returnOrigin);

    try {
      const started = await this.startCheckout(gateway, {
        tenantId: session.tenantId,
        merchantOid,
        totalAmount,
        currency: orderCurrency,
        basket: priced.basket,
        userIp,
        okUrl,
        failUrl,
      });

      await this.prisma.pendingSelfPayment.update({
        where: { id: intent.id },
        data: { paytrToken: started.token },
      });

      return {
        merchantOid,
        paymentLink: started.paymentLink,
        amount: totalAmount.toFixed(2),
        // Echo back the validated source currency.
        currency: orderCurrency,
      };
    } catch (err: any) {
      // PayTR couldn't issue a token — mark the intent failed so a
      // stuck-PENDING row doesn't haunt the sweeper. failureReason
      // uses a coded prefix the frontend maps to an i18n string.
      await this.prisma.pendingSelfPayment.update({
        where: { id: intent.id },
        data: {
          status: "FAILED",
          failureReason:
            gateway.provider === "iyzico"
              ? "iyzico_init_error"
              : "paytr_token_error",
        },
      });
      throw err;
    }
  }

  /**
   * Price what the guest picked, by the same rules the payment is booked
   * with (bill-settlement). Pure, so it can run before and under the lock.
   */
  private priceSelection(
    orders: OrderForPricing[],
    items: CreatePayIntentDto["items"],
    reserved: ReadonlyMap<string, number>,
  ): PricedSelection {
    // Two entries for one line would each pass the remaining check and
    // charge the units twice.
    const picked = new Map<string, number>();
    for (const e of items) {
      if (picked.has(e.orderItemId)) {
        throw new BadRequestException(
          "Aynı satır iki kez seçildi; adetleri tek satırda birleştirin.",
        );
      }
      picked.set(e.orderItemId, e.quantity);
    }

    const itemsByOrder: ItemsByOrderShape[] = [];
    const basket: PricedSelection["basket"] = [];
    let total = new Prisma.Decimal(0);
    const sorted = [...orders].sort((a, b) => a.id.localeCompare(b.id));
    for (const order of sorted) {
      const lines = order.orderItems.filter((i) => picked.has(i.id));
      if (lines.length === 0) continue;
      const paid = paidUnits(order.orderItems);
      const open = openLines(order, sumPayments(order.payments), paid);
      const bucket: ItemsByOrderShape["items"] = [];
      let amount = new Prisma.Decimal(0);
      for (const line of lines) {
        const quantity = picked.get(line.id)!;
        picked.delete(line.id);
        if (line.parentOrderItemId) {
          throw new BadRequestException(
            "Menünün bir parçası tek başına ödenemez; menüyü seçin.",
          );
        }
        const rows = expandCombos(
          order.orderItems,
          [{ orderItemId: line.id, quantity }],
          paid,
          reserved,
        );
        for (const row of rows) {
          const item = order.orderItems.find((i) => i.id === row.orderItemId)!;
          const unpaid = item.quantity - (paid.get(item.id) ?? 0);
          const held = reserved.get(item.id) ?? 0;
          if (row.quantity > unpaid) {
            throw new BadRequestException(
              `Bu üründen ödenmemiş ${unpaid} adet kaldı.`,
            );
          }
          if (row.quantity > unpaid - held) {
            throw new ConflictException(
              "Bu ürünü şu an başka bir misafir ödüyor.",
            );
          }
        }
        const price = priceEntries(open, rows).total;
        if (price.lte(0)) continue; // on the house
        bucket.push(...rows);
        amount = amount.add(price);
        const name = line.product?.name ?? "Ürün";
        basket.push([
          // Cut by bytes: PayTR limits the line by UTF-8 size.
          truncateUtf8(quantity > 1 ? `${quantity} x ${name}` : name, 80) ||
            "Ürün",
          price.toFixed(2),
          1,
        ]);
      }
      if (bucket.length === 0) continue;
      total = total.add(amount);
      itemsByOrder.push({
        orderId: order.id,
        items: bucket,
        amount: amount.toFixed(2),
      });
    }
    if (picked.size > 0) {
      throw new ConflictException(
        "Adisyon az önce değişti. Listeyi yenileyip tekrar deneyin.",
      );
    }
    if (total.lte(0)) {
      throw new BadRequestException("Ödenecek tutar yok.");
    }
    return { itemsByOrder, basket, total };
  }

  /**
   * Open the hosted payment page on the restaurant's own account.
   * Returns the token to persist and the URL to send the diner to.
   */
  private async startCheckout(
    gateway: MerchantGatewayConfig,
    args: {
      tenantId: string;
      merchantOid: string;
      totalAmount: Prisma.Decimal;
      currency: string;
      basket: Array<[string, string, number]>;
      userIp: string;
      okUrl: string;
      failUrl: string;
    },
  ): Promise<{ token: string; paymentLink: string }> {
    if (args.currency !== "TRY" && args.currency !== "TL") {
      throw selfPayError(
        "SELF_PAY_UNSUPPORTED_CURRENCY",
        `Online payment supports TRY only (restaurant currency: ${args.currency}).`,
      );
    }

    if (gateway.provider === "iyzico") {
      // iyzico requires price === sum(basketItems.price); fold quantity
      // into each line (round-then-sum, same as totalAmount above).
      const items = args.basket.map(([name, unit, qty], i) => ({
        id: `L${i + 1}`,
        name: qty > 1 ? `${qty} x ${name}` : name,
        price: new Prisma.Decimal(unit).mul(qty).toDecimalPlaces(2).toFixed(2),
      }));
      const result = await this.iyzico.initializeCheckout(gateway, {
        conversationId: args.merchantOid,
        basketId: args.merchantOid,
        price: args.totalAmount.toFixed(2),
        callbackUrl: this.merchantGateway.iyzicoCallbackUrl(
          args.tenantId,
          args.merchantOid,
        ),
        buyerIp: args.userIp,
        items,
      });
      return { token: result.token, paymentLink: result.paymentPageUrl };
    }

    if (gateway.provider === "bank") {
      // Bank virtual POS: the diner opens our start page, which posts a
      // form signed with the restaurant's store key to the bank's hosted
      // 3-D payment page. The token makes the start link single-purpose
      // (only whoever created the intent has it); the bank's signed reply
      // comes back to the bank-pos callback.
      const token = randomBytes(24).toString("hex");
      return {
        token,
        paymentLink: this.merchantGateway.bankStartUrl(
          args.tenantId,
          args.merchantOid,
          token,
        ),
      };
    }

    // PayTR. Synthetic email/phone: PayTR keeps basket metadata in the
    // merchant dashboard, so no diner PII goes there. `.invalid` is the
    // RFC 2606 reserved TLD; PayTR accepts it.
    const result = await this.paytrAdapter.getIframeToken(
      {
        merchantOid: args.merchantOid,
        amount: args.totalAmount,
        currency: args.currency,
        email: `${args.merchantOid.toLowerCase()}@noreply.invalid`,
        userName: "Müşteri",
        userAddress: "Masa",
        userPhone: "05000000000",
        userBasket: args.basket,
        userIp: args.userIp,
        okUrl: `${args.okUrl}?oid=${args.merchantOid}`,
        failUrl: `${args.failUrl}?oid=${args.merchantOid}&status=failed`,
        tenantId: args.tenantId,
        purpose: "self_pay",
      },
      this.merchantGateway.toPaytrOverride(gateway),
    );
    return { token: result.token, paymentLink: result.paymentLink };
  }
}
