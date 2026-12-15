import { normalizeCouponCode } from "./coupons";
import { isPreorderOnly } from "../marketplace/preorder.const";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  Inject,
  Injectable,
  Logger,
} from "@nestjs/common";
import { v7 as uuidv7 } from "uuid";
import { PrismaService } from "../../prisma/prisma.service";
import { PaymentsFacadeService } from "../payments-core/payments-facade.service";
import { CountryCapabilityResolver } from "../../common/country/country-capability.resolver";
import { Cart, CartQuote } from "./checkout.types";
import { QuoteService } from "./quote.service";
import { CheckoutBuyerDto } from "./dto/create-intent.dto";
import { AddonPurchasabilityService } from "./addon-purchasability.service";
import { CatalogService } from "../catalog/catalog.service";
import { DemoGuardService } from "../demo/demo-guard.service";
import { ConsentService } from "../legal/services/consent.service";
import {
  REFERRAL_DIRECTORY_PORT,
  ReferralDirectoryPort,
} from "../../core-contracts/referral/referral-directory.port";

// v2.8.85 — turns a mixed cart into a PayTR iframe token.
//
// The flow:
//   1. Re-price the cart server-side (don't trust client totals).
//   2. Mint a CheckoutIntent row with a stable paymentRef = "CK-<uuid7>".
//      The cart shape is frozen at this row so the webhook callback —
//      which only carries merchant_oid + total_amount — can recover the
//      original lines and run CheckoutService.confirmAndProvision.
//   3. Build a multi-line PayTR basket from the quote so the buyer sees
//      each item on the hosted payment page (one of the must-haves the
//      single-line legacy createIntent quietly broke).
//   4. Call PaymentsFacade.createIntent → returns the iframe token +
//      paymentLink. Return both to the frontend.
//
// Idempotency: the controller doesn't expose paymentRef to the caller
// (it's minted internally per request), so each /intent click creates a
// new row. The webhook side is the one that has to be idempotent (PayTR
// retries are aggressive); CheckoutService.confirmAndProvision already
// guards on (tenant, paymentRef) and the CheckoutIntent.status check
// short-circuits a second provisioning pass.

// PayTR's merchant_oid must be ALPHANUMERIC (Direkt API) and at most 64
// chars: "CK" + the 32 hex digits of a uuid v7 = 34 chars. Refs minted before
// v3.20 carry a dash ("CK-<uuid>"); the webhook dispatches on "CK" so those
// still settle.
const PAYMENT_REF_PREFIX = "CK";

/** consentSource of an unattended stored-card renewal charge. */
export const AUTO_RENEW_CONSENT_SOURCE = "auto_renew_stored";

export function newCheckoutPaymentRef(): string {
  return `${PAYMENT_REF_PREFIX}${uuidv7().replace(/-/g, "")}`;
}

/**
 * How long a priced intent stays settleable. Long enough to cover a bank's
 * 3-D Secure round trip and a buyer who wanders off mid-payment, short enough
 * that a settlement can never provision a period that has already ended.
 */
const INTENT_TTL_HOURS = 48;

/** One buyer-facing basket entry (kuruş). */
export interface CheckoutBasketLine {
  name: string;
  priceCents: number;
  qty: number;
}

/** A priced, persisted CheckoutIntent before any gateway call. */
export interface PreparedIntent {
  paymentRef: string;
  quote: CartQuote;
  cart: Cart;
  basket: CheckoutBasketLine[];
  providerId: string;
}

export interface CreateIntentResult {
  paymentRef: string;
  iframeToken: string;
  paymentLink: string;
  amountCents: number;
  currency: string;
  quote: CartQuote;
}

@Injectable()
export class CheckoutIntentService {
  private readonly logger = new Logger(CheckoutIntentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly quoteSvc: QuoteService,
    private readonly payments: PaymentsFacadeService,
    private readonly addonGuard: AddonPurchasabilityService,
    // Task 4 — pre-payment hardware stock guard.
    private readonly catalog: CatalogService,
    // Marketing-rep attribution. Same port the subscription rail uses, so
    // core never reads marketing_users directly.
    @Inject(REFERRAL_DIRECTORY_PORT)
    private readonly referralDirectory: ReferralDirectoryPort,
    // Task 10 — resolves which payment provider this tenant's country
    // actually has, so the id below stops being a literal "paytr".
    // Required (no @Optional): CommonModule is @Global() and always
    // provides it, so DI fails loud at boot instead of silently falling
    // back to PayTR for a country that doesn't have it.
    private readonly countryCapability: CountryCapabilityResolver,
    // Demo-tenant real-money block. REQUIRED (no @Optional) —
    // CheckoutModule imports DemoGuardModule, so DI fails loud at boot if a
    // future module-wiring regression ever drops that import, instead of
    // silently no-op'ing a money guard. The `?` on the type + `?.` at the
    // call site below stay only as belt-and-suspenders (and to keep any
    // bare-`new`-constructed spec compiling).
    private readonly demoGuard?: DemoGuardService,
    // Legal consent for distance selling. Optional in the type only so
    // hand-constructed specs keep compiling; CheckoutModule imports
    // LegalModule, and the call site below runs for every authenticated
    // buyer.
    private readonly consent?: ConsentService,
  ) {}

  async createIntent(args: {
    tenantId: string;
    cart: Cart;
    buyer: CheckoutBuyerDto;
    buyerIp: string;
    returnUrl?: string;
    referralCode?: string;
    userId?: string;
    userAgent?: string;
    acceptedDocumentIds?: string[];
  }): Promise<CreateIntentResult> {
    const {
      tenantId,
      buyer,
      buyerIp,
      returnUrl,
      referralCode,
      userId,
      userAgent,
      acceptedDocumentIds,
    } = args;

    // Demo-tenant real-money block — the shared "explore demo" tenant must
    // never reach PayTR via marketplace/hardware checkout. First statement,
    // before pricing/guard/stock checks or any PayTR call.
    await this.demoGuard?.assertNotDemo(tenantId);

    // A renewal pays the cycle's frozen cart, never the client's (see
    // resolveCart).
    const { cart, pricingInstant } = await this.resolveCart(
      tenantId,
      args.cart,
    );

    // Country capability gate (Task 10) — resolve which payment provider
    // this tenant's country actually has, before consent/addon/stock work
    // or any gateway call. A country with no payment provider configured
    // (e.g. UZ, whose profile lists none yet) gets the resolver's own
    // explicit, country-scoped refusal right here instead of the literal
    // "paytr" this rail used to hardcode two lines below and at the
    // eventual PaymentsFacade call.
    const paymentProvider =
      await this.countryCapability.paymentProviderFor(tenantId);

    // Distance-selling consent, recorded BEFORE any PayTR token is minted.
    //
    // The retired /payments/create-intent required KVKK + Mesafeli Satış +
    // İade on every paid checkout and wrote three audit rows carrying the
    // document version, the IP and the user-agent. When purchasing moved to
    // this rail the requirement did not come with it, so à-la-carte sales
    // were taking money with no record that the buyer had ever been shown
    // the terms — the same obligation, minus the evidence. Same service,
    // same three documents, same point in the flow.
    if (userId) {
      await this.consent.verifyAndRecord(acceptedDocumentIds ?? [], {
        userId,
        ipAddress: buyerIp,
        userAgent,
      });
    }

    const prepared = await this.prepareAndPersist({
      tenantId,
      cart,
      pricingInstant,
      providerId: paymentProvider.id,
      referralCode,
      consentSource: null,
    });
    const { paymentRef, quote, basket } = prepared;

    const intent = await this.payments.createIntent(paymentProvider.id, {
      tenantId,
      externalRef: paymentRef,
      idempotencyKey: paymentRef,
      amountCents: quote.totalCents,
      currency: quote.currency,
      purpose: "mixed-cart-checkout",
      buyer: {
        email: buyer.email,
        name: buyer.name,
        phone: buyer.phone,
        address: buyer.address,
      },
      buyerIp,
      returnUrl,
      basket,
      // Direkt API hosted page: offer card storage for automatic renewal
      // when the cart has annual items, and show what that renewal costs.
      metadata: this.storeCardHints(quote, cart),
    });

    const clientAction = (intent.clientAction ?? {}) as Record<string, unknown>;
    const iframeToken = String(clientAction.iframeToken ?? "");
    const paymentLink = String(clientAction.paymentLink ?? "");

    return {
      paymentRef,
      iframeToken,
      paymentLink,
      amountCents: quote.totalCents,
      currency: quote.currency,
      quote,
    };
  }

  /**
   * Create the intent for an UNATTENDED stored-card renewal charge.
   *
   * Same pricing/guards/persistence as a buyer-initiated checkout (shared
   * prepareAndPersist), minus consent capture: the distance-selling consent
   * for this charge is the auto-renew consent the buyer gave when storing the
   * card, recorded on the intent as consentSource=auto_renew_stored.
   */
  async createAutoRenewIntent(args: {
    tenantId: string;
    renewalCycleId: string;
  }): Promise<PreparedIntent> {
    await this.demoGuard?.assertNotDemo(args.tenantId);
    const { cart, pricingInstant } = await this.resolveCart(args.tenantId, {
      items: [],
      renewalCycleId: args.renewalCycleId,
    });
    const paymentProvider = await this.countryCapability.paymentProviderFor(
      args.tenantId,
    );
    return this.prepareAndPersist({
      tenantId: args.tenantId,
      cart,
      pricingInstant,
      providerId: paymentProvider.id,
      referralCode: undefined,
      consentSource: AUTO_RENEW_CONSENT_SOURCE,
    });
  }

  /**
   * A renewal pays the cart the server froze for that anniversary, never
   * what the client sent: the client names the cycle, the cycle supplies
   * the lines (and the founder renewal price, which a client cart cannot
   * ask for). It is priced AS OF the anniversary, so it buys the whole
   * year that starts there, at the amount the reminder email quoted —
   * pricing it "now", a few weeks early, would bill the stub of the
   * current year instead.
   */
  private async resolveCart(
    tenantId: string,
    requested: Cart,
  ): Promise<{ cart: Cart; pricingInstant: Date | null }> {
    if (!requested.renewalCycleId) {
      return { cart: requested, pricingInstant: null };
    }
    const cycle = await this.prisma.renewalCycle.findFirst({
      where: { id: requested.renewalCycleId, tenantId, status: "open" },
    });
    if (!cycle) {
      throw new NotFoundException("Renewal not found or already paid");
    }
    return {
      cart: {
        ...(cycle.cartJson as unknown as Cart),
        renewalCycleId: cycle.id,
      },
      pricingInstant: cycle.anniversaryAt,
    };
  }

  /**
   * Hints for the PayTR Direkt API hosted page: whether to offer storing the
   * card for automatic renewal (only carts with annual items renew), what the
   * next renewal will cost (quote.renewalCents: the founder renewal price for
   * a founder purchase, list otherwise) and when the stored card would be
   * charged (one day before the purchased period ends).
   */
  private storeCardHints(
    quote: CartQuote,
    cart: Cart,
  ): Record<string, unknown> {
    // Recurring add-on lines: yearly, or annual products paid monthly.
    const recurring = quote.lines.filter(
      (l) =>
        l.type === "addon" &&
        (l.cadence === "yearly" || l.meta?.billingInterval === "monthly"),
    );
    const periodEnds = recurring
      .map((l) => (l.meta?.periodEnd ? Date.parse(l.meta.periodEnd) : NaN))
      .filter((t) => Number.isFinite(t));
    const periodEnd = periodEnds.length ? Math.max(...periodEnds) : null;
    const monthly = recurring.length > 0 && quote.billingInterval === "monthly";
    return {
      paytrPurpose: cart.renewalCycleId ? "renewal" : "checkout",
      offerStoreCard: recurring.length > 0 && quote.renewalCents > 0,
      // Monthly is charged every month from the stored card: storing it is a
      // condition of the purchase, not an option (the page locks the box).
      requireStoreCard: monthly && quote.renewalCents > 0,
      billingInterval: quote.billingInterval ?? "annual",
      renewalCents: recurring.length > 0 ? quote.renewalCents : null,
      renewalChargeAt:
        periodEnd !== null
          ? new Date(periodEnd - 86_400_000).toISOString()
          : null,
    };
  }

  /**
   * Price the cart, run every pre-payment guard and persist the
   * CheckoutIntent row. Shared by the buyer-initiated checkout and the
   * unattended auto-renew charge so both go through identical checks.
   */
  private async prepareAndPersist(args: {
    tenantId: string;
    cart: Cart;
    pricingInstant: Date | null;
    providerId: string;
    referralCode?: string;
    consentSource: string | null;
  }): Promise<PreparedIntent> {
    const { tenantId, cart, pricingInstant, referralCode } = args;
    // Tahsilat-önü guard (DEF-1/2/4/8): every `addon` cart line must clear
    // included-in-plan / already-owned / deps-tier / redundant-limit BEFORE
    // we price it, mint a CheckoutIntent row, or call PayTR. A rejection
    // here throws ConflictException and nothing downstream is ever touched
    // — no intent row, no payment gateway call. purchase()'s own guards
    // stay in place as defence in depth for non-checkout callers.
    //
    // v3.3.0: the guard is CART-AWARE. A prerequisite can be satisfied by a
    // sibling line rather than by something already owned — the opening cart
    // necessarily contains both the licence and the first module it unlocks,
    // and an AI credit pack is legitimately bought alongside the AI module.
    // Without this, a first-time buyer's only possible cart would be rejected.
    const cartCodes = new Set(
      cart.items.filter((i) => i.type === "addon").map((i) => i.code),
    );
    for (const item of cart.items) {
      if (item.type !== "addon") continue;
      await this.addonGuard.assertPurchasable(
        tenantId,
        {
          addOnCode: item.code,
          branchId: item.branchId,
          quantity: item.qty,
        },
        // A generated renewal re-buys what the tenant already owns; the
        // ownership checks would otherwise reject every single line.
        {
          cartCodes,
          isRenewal: !!cart.renewalCycleId,
          couponCode: normalizeCouponCode(cart.couponCode),
        },
      );
    }

    // FREEZE the pricing instant before quoting.
    //
    // Annual lines are day-prorated, so their price is a function of `now`.
    // CheckoutService re-quotes at settlement and refuses to provision when
    // the total moved by more than a kuruş — so an intent created at 23:58
    // and settled at 00:03 would re-quote one day cheaper and strand a cart
    // the buyer has already paid for. Persisting `pricedAt` and replaying it
    // at settlement makes the comparison deterministic and leaves the
    // tolerance doing its real job: catching catalog price edits in flight.
    const pricedAt = pricingInstant ?? new Date();
    const quote = await this.quoteSvc.quote(cart, tenantId, { now: pricedAt });
    // Freeze the interval the cart was priced in, so the settlement re-quote
    // (and the stored-card / profile bookkeeping) cannot read it differently.
    if (quote.billingInterval && !cart.billingInterval) {
      cart.billingInterval = quote.billingInterval;
    }

    // A pre-order product only gets past the guard above riding on the
    // founder coupon. If the coupon then did not apply (expired, slots gone,
    // monthly cart, bundle incomplete) the product would be charged at list
    // on its own — exactly the sale the pre-order rule exists to stop.
    if (!cart.renewalCycleId && !quote.couponCode) {
      const preorderLine = cart.items.find(
        (i): i is Extract<typeof i, { type: "addon" }> =>
          i.type === "addon" && isPreorderOnly(i.code),
      );
      if (preorderLine) {
        throw new ConflictException({
          code: "ADDON_PREORDER_ONLY",
          addOnCode: preorderLine.code,
          message: `"${preorderLine.code}" can only be bought within the founder bundle until it opens.`,
        });
      }
    }

    // Tahsilat-önü guard (Task 4 / Donanım #1): every `hardware` line must
    // have enough REAL stock BEFORE we mint a CheckoutIntent row or call
    // PayTR. Without this, CatalogService.allocate() only ran inside
    // confirmAndProvision — AFTER PayTR had already charged the buyer — so
    // an out-of-stock SKU (the seed shipped every product with
    // hardwareInventory.available defaulting to 0 while the hand-written
    // stockStatus said "in_stock") let a buyer pay in full and then hit
    // "Insufficient stock" with no refund rail. Reads `line.meta.productId`
    // — the SAME id confirmAndProvision later hands to allocate() — off the
    // quote QuoteService just produced, so this is a cheap follow-up read,
    // not a second SKU lookup. This is NOT a reservation: a concurrent
    // checkout can still race between this check and confirmAndProvision,
    // which is exactly why allocate()'s atomic `updateMany` guard stays in
    // place there as the authoritative, race-safe check at confirm time.
    //
    // QuoteService.quote() never dedupes by SKU — the same productId can
    // appear as multiple lines (the UI sends sell+rent as two lines keyed
    // on (productId, acquisition); CartDto.items has no uniqueness
    // constraint, so a direct API client can send duplicate lines). Checking
    // each line against getAvailableStock() independently using only that
    // line's qty let two lines of qty 3 each both pass against available=5
    // — PayTR would charge for 6 units and allocate() would only reject the
    // SECOND line at confirm time: buyer charged, nothing delivered. Sum
    // requested qty PER productId across all hardware lines first, then
    // read stock ONCE per distinct product and compare against the total.
    const requestedByProductId = new Map<string, number>();
    for (const line of quote.lines) {
      if (line.type !== "hardware") continue;
      const productId = line.meta?.productId;
      if (!productId) continue; // defensive — QuoteService always sets this for hardware lines
      requestedByProductId.set(
        productId,
        (requestedByProductId.get(productId) ?? 0) + line.qty,
      );
    }
    for (const [productId, requestedQty] of requestedByProductId) {
      const stock = await this.catalog.getAvailableStock(productId);
      if (stock < requestedQty) {
        const line = quote.lines.find(
          (l) => l.type === "hardware" && l.meta?.productId === productId,
        )!;
        throw new ConflictException({
          code: "HARDWARE_OUT_OF_STOCK",
          message: `"${line.name}" doesn't have enough stock: ${stock} available, ${requestedQty} requested.`,
          sku: line.code,
        });
      }
    }

    if (quote.totalCents <= 0) {
      // PayTR rejects amount=0; surface a clean BadRequest instead of a
      // gateway 400 (which would be cached as a generic failure).
      throw new BadRequestException(
        "Cart total is 0 — nothing to charge. Use the admin-comp path for free provisioning.",
      );
    }

    const paymentRef = newCheckoutPaymentRef();

    // Build the buyer-facing basket from priced lines. PayTR sums
    // (price * qty) across the basket and rejects any mismatch with
    // amountCents — which means per-unit pricing for a line with qty>1
    // can fail to round-trip (lineTotal/qty * qty != lineTotal whenever
    // the division has a remainder). Collapse every cart line to a
    // single qty=1 basket entry and fold the original qty into the name
    // ("Yazarkasa Hugin Tiger T300 x2"). The buyer still sees the
    // multiplicity; we get a clean basket sum.
    // Line prices are KDV-inclusive (gross), so the only overhead to spread
    // across the basket is shipping. Use the GROSS line sum (not quote.subtotal,
    // which is now NET) so basket entries sum exactly to totalCents.
    const grossLineSum = quote.lines.reduce((a, l) => a + l.subtotalCents, 0);
    const overhead = quote.totalCents - grossLineSum; // shipping only
    const lineOverheads = this.distributeOverhead(
      quote.lines.map((l) => l.subtotalCents),
      overhead,
    );
    const basket = quote.lines.map((line, i) => {
      const cadenceSuffix =
        line.cadence === "oneTime"
          ? ""
          : ` (${line.cadence === "yearly" ? "yıllık" : "aylık"})`;
      const qtySuffix = line.qty > 1 ? ` x${line.qty}` : "";
      return {
        name: `${line.name}${qtySuffix}${cadenceSuffix}`,
        priceCents: line.subtotalCents + lineOverheads[i],
        qty: 1,
      };
    });

    // Persist the intent row BEFORE calling PayTR. If PayTR rejects the
    // token request, the row stays in 'pending' and a sweeper can mark
    // it 'failed' later; if we'd called PayTR first and the DB write
    // failed, the buyer would see a working iframe but we'd have no
    // server-side record to settle against.
    // Referral snapshot, mirroring PaymentsService.createIntent on the
    // subscription rail: resolve the supplied code through the directory port
    // and freeze the RESOLVED value, so a marketer rotating their code later
    // cannot re-attribute this sale. Never throws on a bad code — an unknown
    // code simply attributes to nobody.
    const referral = referralCode
      ? await this.referralDirectory.resolveReferralCode(referralCode)
      : null;

    await this.prisma.checkoutIntent.create({
      data: {
        id: uuidv7(),
        tenantId,
        paymentRef,
        cartJson: cart as any,
        amountCents: quote.totalCents,
        currency: quote.currency,
        providerId: args.providerId,
        status: "pending",
        pricedAt,
        quoteJson: quote as any,
        // A stale intent settled after the anniversary would provision a
        // period that has already ended.
        // From the real clock: a renewal's pricedAt is its anniversary.
        expiresAt: new Date(Date.now() + INTENT_TTL_HOURS * 3600_000),
        referralCode: referral?.referralCode ?? null,
        referredByMarketingUserId: referral?.marketingUserId ?? null,
        renewalCycleId: cart.renewalCycleId ?? null,
        consentSource: args.consentSource,
      },
    });

    return { paymentRef, quote, cart, basket, providerId: args.providerId };
  }

  /**
   * Distribute tax + shipping (overhead) across cart lines proportionally
   * to each line's subtotal. Returns the per-line overhead share in
   * cents; the caller adds it to the line subtotal to build the basket
   * entry. We round per-line and drop the rounding remainder on the
   * largest-subtotal line so `sum(returned) === overhead` exactly.
   *
   * This is purely for the buyer-facing basket display; the persisted
   * CheckoutIntent.amountCents is the authoritative number.
   */
  private distributeOverhead(subtotals: number[], overhead: number): number[] {
    if (subtotals.length === 0) return [];
    const subtotalSum = subtotals.reduce((a, s) => a + s, 0);
    if (subtotalSum === 0) {
      // Degenerate case — split overhead evenly across lines, with the
      // rounding remainder on line 0.
      const each = Math.floor(overhead / subtotals.length);
      const out = subtotals.map(() => each);
      out[0] += overhead - each * subtotals.length;
      return out;
    }
    let allocated = 0;
    const perLine: number[] = [];
    for (let i = 0; i < subtotals.length; i++) {
      const share = Math.floor((overhead * subtotals[i]) / subtotalSum);
      perLine.push(share);
      allocated += share;
    }
    let largest = 0;
    for (let i = 1; i < subtotals.length; i++) {
      if (subtotals[i] > subtotals[largest]) largest = i;
    }
    perLine[largest] += overhead - allocated;
    return perLine;
  }
}
