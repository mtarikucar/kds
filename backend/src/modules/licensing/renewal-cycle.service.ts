import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { QuoteService } from "../checkout/quote.service";
import { Cart } from "../checkout/checkout.types";
import { findCoupon, normalizeCouponCode } from "../checkout/coupons";
import { ADDON_GRACE_DAYS } from "../marketplace/marketplace.types";
import {
  LicensingService,
  currentIntervalOf,
  nextRenewalIntervalOf,
} from "./licensing.service";
import {
  BillingInterval,
  MONTHLY_ROLL_FORWARD_THRESHOLD_DAYS,
  anchorDateFor,
  nextBoundary,
  normalizeInterval,
} from "./anniversary";

/** How far ahead of the anniversary a renewal is materialized. */
export const RENEWAL_LEAD_DAYS = 30;
/**
 * Monthly renewals are frozen ~3 days ahead. Kept equal to the monthly
 * roll-forward window, so a purchase made once the cycle exists runs through
 * the following month instead of missing the frozen cart.
 */
export const MONTHLY_RENEWAL_LEAD_DAYS = MONTHLY_ROLL_FORWARD_THRESHOLD_DAYS;

/** Days before the anniversary a reminder is sent. */
export const REMINDER_DAYS = [30, 7, 1] as const;
/** Monthly: one reminder, the day before (alongside the auto-charge). */
export const MONTHLY_REMINDER_DAYS = [1] as const;

/** Lead time for a cycle that BUYS a period of `interval`. */
export function renewalLeadDays(interval: BillingInterval): number {
  return interval === "monthly" ? MONTHLY_RENEWAL_LEAD_DAYS : RENEWAL_LEAD_DAYS;
}

/** Reminder thresholds for a cycle that buys a period of `interval`. */
export function reminderDaysFor(
  interval: BillingInterval,
): readonly number[] {
  return interval === "monthly" ? MONTHLY_REMINDER_DAYS : REMINDER_DAYS;
}

/**
 * The tenant's annual renewal, materialized ahead of time.
 *
 * Everything a tenant owns shares one anniversary, so a renewal is ONE cart
 * with one line per owned product. Freezing it ~30 days ahead is what gives
 * the reminder cron a stable target, the invoice something to itemize, and
 * the grace/expiry job a record of what was actually owed.
 *
 * Prices are read LIVE from the catalog at generation time — the catalog is
 * superadmin-editable, which is the point — and then frozen. A tenant pays
 * exactly what the reminder email quoted them, even if an operator re-prices
 * the catalog the next day.
 */
@Injectable()
export class RenewalCycleService {
  private readonly logger = new Logger(RenewalCycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly licensing: LicensingService,
    private readonly quotes: QuoteService,
  ) {}

  /**
   * The tenant's next renewal: when (the end of the period that is running,
   * stepped in its CURRENT interval) and in which interval the next period
   * is bought (a switch requested in the panel, else the current one).
   */
  async nextRenewal(tenantId: string, now = new Date()) {
    const ctx = await this.licensing.loadContext(tenantId, now);
    if (!ctx.anchorAt) return null;
    return {
      ctx,
      anniversaryAt: nextBoundary(
        ctx.anchorAt,
        anchorDateFor(now, ctx.tz),
        currentIntervalOf(ctx),
      ),
      interval: nextRenewalIntervalOf(ctx),
    };
  }

  /**
   * Build (and persist) the renewal for a tenant's next anniversary — the
   * next yearly one, or the next monthly one for a monthly tenant.
   *
   * Idempotent on `(tenantId, anniversaryAt)`: the generator cron can run on
   * every replica and only one cycle exists per boundary.
   */
  async generate(tenantId: string, now = new Date()) {
    const next = await this.nextRenewal(tenantId, now);
    if (!next) return null; // never licensed — nothing renews
    const { anniversaryAt, interval } = next;

    const existing = await this.prisma.renewalCycle.findUnique({
      where: { tenantId_anniversaryAt: { tenantId, anniversaryAt } },
    });
    if (existing) return existing;

    const items = await this.renewableItems(tenantId, anniversaryAt);
    if (items.length === 0) return null;

    // The founder second-year price is a YEARLY price: a tenant renewing
    // monthly renews at the monthly list price (and keeps the founder
    // renewal for a later yearly renewal, see renewalCouponFor).
    const founderCoupon =
      interval === "annual" ? await this.renewalCouponFor(tenantId) : null;

    // A renewal covers a WHOLE cycle, so it is priced at full list. Quoting
    // AS OF the anniversary is what produces that: on the anniversary itself
    // remainingDays equals cycleDays, so proration returns the full price
    // rather than a stub — no special "skip proration" flag needed.
    const cart: Cart = {
      // renewalCycleId travels with the cart so the purchasability guard
      // knows these lines are re-buys, and settlement knows which cycle it
      // is closing out.
      renewalCycleId: undefined,
      items: items.map((i) => ({
        type: "addon" as const,
        code: i.code,
        qty: i.quantity,
        branchId: i.branchId ?? undefined,
      })),
      billingInterval: interval,
      // Founder buyers renew their bundle once at the promised price.
      ...(founderCoupon
        ? { couponCode: founderCoupon, couponRenewal: true }
        : {}),
    };
    const quote = await this.quotes.quote(cart, tenantId, {
      now: anniversaryAt,
      renewal: true,
    });

    return this.prisma.renewalCycle.create({
      data: {
        tenantId,
        anniversaryAt,
        billingInterval: interval,
        status: "open",
        cartJson: cart as any,
        quoteJson: quote as any,
        totalCents: quote.totalCents,
        currency: quote.currency,
        graceEndsAt: new Date(
          anniversaryAt.getTime() + ADDON_GRACE_DAYS * 86_400_000,
        ),
      },
    });
  }

  /**
   * The coupon whose renewal price the tenant's NEXT renewal gets, or null.
   *
   * A tenant qualifies when a paid purchase of theirs had a coupon applied
   * that carries a renewal price (KURUCU), and no renewal of theirs has been
   * paid at that price yet: the founder price covers the second year only,
   * the third year onwards renews at list. A renewal that lapsed unpaid does
   * not use it up.
   */
  async renewalCouponFor(tenantId: string): Promise<string | null> {
    const purchases = await this.prisma.checkoutIntent.findMany({
      where: {
        tenantId,
        status: { in: ["succeeded", "provisioned"] },
        renewalCycleId: null,
      },
      select: { quoteJson: true },
      orderBy: { createdAt: "asc" },
    });
    const code = purchases
      .map((p) =>
        normalizeCouponCode(
          (p.quoteJson as { couponCode?: string } | null)?.couponCode,
        ),
      )
      .find((c) => c && findCoupon(c)?.renewalBundleCents !== undefined);
    if (!code) return null;

    const paidRenewals = await this.prisma.renewalCycle.findMany({
      where: { tenantId, status: "paid" },
      select: { quoteJson: true },
    });
    const used = paidRenewals.some(
      (r) =>
        (r.quoteJson as { couponRenewal?: boolean } | null)?.couponRenewal ===
        true,
    );
    return used ? null : code;
  }

  /**
   * What the tenant will be billed for.
   *
   * `pendingQuantity` is honoured here — a capacity downgrade requested
   * mid-year takes effect at renewal, which is the only place it can without
   * refunding a period the tenant already paid for.
   */
  private async renewableItems(tenantId: string, anniversaryAt: Date) {
    const rows = await this.prisma.tenantAddOn.findMany({
      where: {
        tenantId,
        status: { in: ["active", "past_due"] },
        cancelAtPeriodEnd: false,
        // One-time products (credits, services) do not renew.
        addOn: { billing: "annual" },
        // Already paid PAST this boundary (a roll-forward purchase made just
        // before it): renewing it here would charge the same period twice.
        OR: [
          { currentPeriodEnd: null },
          { currentPeriodEnd: { lte: anniversaryAt } },
        ],
      },
      include: { addOn: { select: { code: true } } },
    });
    return rows
      .map((r) => ({
        code: r.addOn.code,
        quantity: r.pendingQuantity ?? r.quantity,
        branchId: r.branchId,
      }))
      .filter((r) => r.quantity > 0);
  }

  /**
   * Re-price the tenant's open cycle in the interval its next renewal should
   * use, after an interval switch. Only a cycle nobody has started paying is
   * touched: not paid, no auto-charge attempt, no checkout intent (a buyer
   * may be on the payment page). A cycle is only (re)created when its
   * boundary is inside the new interval's lead window; otherwise the daily
   * generator creates it in time. Returns the cycle now open (or null).
   */
  async regenerateForInterval(tenantId: string, now = new Date()) {
    const open = await this.openFor(tenantId);
    if (!open) return null;
    const next = await this.nextRenewal(tenantId, now);
    if (!next) return open;
    if (
      normalizeInterval(open.billingInterval) === next.interval ||
      open.anniversaryAt.getTime() !== next.anniversaryAt.getTime()
    ) {
      return open;
    }
    if (open.autoChargeAttempts > 0) return open;
    const intents = await this.prisma.checkoutIntent.count({
      where: { renewalCycleId: open.id },
    });
    if (intents > 0) return open;

    const removed = await this.prisma.renewalCycle.deleteMany({
      where: { id: open.id, status: "open", autoChargeAttempts: 0 },
    });
    if (removed.count !== 1) return this.openFor(tenantId);
    this.logger.log(
      `Renewal cycle ${open.id} for tenant=${tenantId} dropped for an interval switch to ${next.interval}`,
    );

    const horizon = now.getTime() + renewalLeadDays(next.interval) * 86_400_000;
    if (next.anniversaryAt.getTime() > horizon) return null;
    return this.generate(tenantId, now);
  }

  /** The open cycle a tenant should be paying, if any. */
  async openFor(tenantId: string) {
    return this.prisma.renewalCycle.findFirst({
      where: { tenantId, status: "open" },
      orderBy: { anniversaryAt: "asc" },
    });
  }

  async findForTenant(tenantId: string, cycleId: string) {
    const cycle = await this.prisma.renewalCycle.findFirst({
      where: { id: cycleId, tenantId },
    });
    if (!cycle) throw new NotFoundException("Renewal not found");
    return cycle;
  }

  /**
   * Record a reminder as sent, atomically.
   *
   * The array append happens inside the same UPDATE that filters on the day
   * not already being present, so two replicas firing the cron in the same
   * minute cannot both send. Without that, a tenant gets the same reminder
   * twice — which reads as a billing system that has lost track.
   */
  async markReminderSent(cycleId: string, day: number): Promise<boolean> {
    const res = await this.prisma.$executeRaw`
      UPDATE "renewal_cycles"
         SET "remindersSent" = array_append("remindersSent", ${day}::int)
       WHERE "id" = ${cycleId}
         AND NOT (${day}::int = ANY("remindersSent"))`;
    return res > 0;
  }

  async markPaid(
    tx: Prisma.TransactionClient,
    cycleId: string,
    paymentRef: string,
    invoiceId?: string,
  ) {
    await tx.renewalCycle.updateMany({
      where: { id: cycleId, status: "open" },
      data: {
        status: "paid",
        paidAt: new Date(),
        paymentRef,
        invoiceId: invoiceId ?? null,
      },
    });
  }
}
