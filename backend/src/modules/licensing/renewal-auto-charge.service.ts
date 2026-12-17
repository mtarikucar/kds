import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../../prisma/prisma.service";
import { withAdvisoryLock } from "../../common/scheduling/advisory-lock";
import {
  AUTO_RENEW_CONSENT_SOURCE,
  CheckoutBasketLine,
  CheckoutIntentService,
} from "../checkout/checkout-intent.service";
import { CheckoutSettlementService } from "../checkout/checkout-settlement.service";
import { PaytrAdapter } from "../payments/adapters/paytr.adapter";
import { PaytrBasket } from "../payments/adapters/paytr-direct.util";
import { TenantBillingProfileService } from "../billing-profile/tenant-billing-profile.service";
import { NotificationService } from "../subscriptions/services/notification.service";

/** T-1, T, T+1, T+2 — one attempt per daily run, inside the 7-day grace. */
export const AUTO_CHARGE_MAX_ATTEMPTS = 4;
/** First attempt once the anniversary is at most this far away. */
export const AUTO_CHARGE_LEAD_MS = 86_400_000;
/** A pending intent younger than this may still be in flight: never charge. */
export const AUTO_CHARGE_PENDING_GUARD_MS = 2 * 3_600_000;
/**
 * Earliest next attempt after a claim. Shorter than a day so the next daily
 * run (07:00) qualifies, long enough that a rerun the same day does not.
 */
const RETRY_GAP_MS = 20 * 3_600_000;

type CycleRow = {
  id: string;
  tenantId: string;
  anniversaryAt: Date;
  graceEndsAt: Date;
  totalCents: number;
  currency: string;
  autoChargeAttempts: number;
  billingInterval?: string;
};

export type AutoChargeOutcome = "skipped" | "charged" | "failed" | "pending";

/**
 * Automatic renewal from the stored card.
 *
 * Daily (07:00, container TZ Europe/Istanbul like the other renewal crons),
 * advisory-locked. For every open RenewalCycle whose anniversary is at most a
 * day away (or past, still inside grace) whose tenant has auto-renew on and a
 * stored card: create a CheckoutIntent for the cycle's FROZEN cart (same
 * pricing as the manual renewal page, founder second-year price included) and
 * charge the stored card through PayTR's recurring Direkt API.
 *
 *   success       → settle right away (handleSuccess is idempotent; the
 *                   notification arrives too) and send the receipt email.
 *   failed        → mark the intent failed, record the attempt, email the
 *                   tenant's admins + the billing inbox with the retry date
 *                   or, after the last attempt, "pay manually".
 *   wait_callback → leave the intent pending; the notification settles it.
 *   unknown       → (network error) same as wait_callback — the card MAY
 *                   have been charged, so never retry blindly.
 *
 * No double charge, across replicas and reruns:
 *   - the attempt is claimed with a conditional UPDATE on
 *     (autoChargeAttempts, nextAutoChargeAt) — only one runner wins;
 *   - a cycle with an intent that is succeeded/provisioned, or pending and
 *     younger than 2 h, is never charged;
 *   - an older pending auto-renew intent is resolved through PayTR's status
 *     inquiry first; if PayTR cannot say, the cycle is skipped.
 *
 * After the final failure nothing else happens here: the normal reminder /
 * lapse flow carries on untouched.
 */
@Injectable()
export class RenewalAutoChargeService {
  private readonly logger = new Logger(RenewalAutoChargeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly intents: CheckoutIntentService,
    private readonly settlement: CheckoutSettlementService,
    private readonly paytr: PaytrAdapter,
    private readonly billing: TenantBillingProfileService,
    private readonly notifications: NotificationService,
    private readonly config: ConfigService,
  ) {}

  @Cron("0 7 * * *", { name: "renewal-auto-charge" })
  async runDaily(): Promise<void> {
    await withAdvisoryLock(this.prisma, "renewal-auto-charge", async () => {
      await this.run(new Date());
    });
  }

  async run(now = new Date()) {
    // Receipts for charges that settled through a later notification.
    await this.sendPendingReceipts(now);

    const cycles: CycleRow[] = await this.prisma.renewalCycle.findMany({
      where: {
        status: "open",
        anniversaryAt: { lte: new Date(now.getTime() + AUTO_CHARGE_LEAD_MS) },
        graceEndsAt: { gt: now },
        autoChargeAttempts: { lt: AUTO_CHARGE_MAX_ATTEMPTS },
        OR: [{ nextAutoChargeAt: null }, { nextAutoChargeAt: { lte: now } }],
      },
      select: {
        id: true,
        tenantId: true,
        anniversaryAt: true,
        graceEndsAt: true,
        totalCents: true,
        currency: true,
        autoChargeAttempts: true,
        billingInterval: true,
      },
      orderBy: { anniversaryAt: "asc" },
    });

    const tally: Record<AutoChargeOutcome, number> = {
      skipped: 0,
      charged: 0,
      failed: 0,
      pending: 0,
    };
    for (const cycle of cycles) {
      try {
        tally[await this.processCycle(cycle, now)]++;
      } catch (err) {
        // One tenant's problem must not stop everyone else's renewal.
        tally.skipped++;
        this.logger.error(
          `Auto-renew crashed for cycle=${cycle.id} tenant=${cycle.tenantId}: ${(err as Error).message}`,
        );
      }
    }
    this.logger.log(
      `Auto-renew: candidates=${cycles.length} charged=${tally.charged} failed=${tally.failed} pending=${tally.pending} skipped=${tally.skipped}`,
    );
    return tally;
  }

  async processCycle(cycle: CycleRow, now: Date): Promise<AutoChargeOutcome> {
    const profile = await this.prisma.tenantBillingProfile.findUnique({
      where: { tenantId: cycle.tenantId },
      select: { autoRenew: true, cardLast4: true },
    });
    if (!profile?.autoRenew) return "skipped";
    const card = await this.billing.chargeableCard(cycle.tenantId);
    if (!card) return "skipped";

    // Never charge a cycle that is paid, being paid, or may have been paid.
    const existing = await this.prisma.checkoutIntent.findMany({
      where: { renewalCycleId: cycle.id },
      select: {
        paymentRef: true,
        status: true,
        createdAt: true,
        consentSource: true,
      },
    });
    if (
      existing.some((i) =>
        ["succeeded", "provisioned", "failed_permanent"].includes(i.status),
      )
    ) {
      return "skipped";
    }
    const pending = existing.filter((i) => i.status === "pending");
    if (
      pending.some(
        (i) =>
          now.getTime() - i.createdAt.getTime() < AUTO_CHARGE_PENDING_GUARD_MS,
      )
    ) {
      this.logger.log(
        `Auto-renew skip cycle=${cycle.id}: a payment for it is in flight`,
      );
      return "skipped";
    }
    for (const p of pending.filter(
      (i) => i.consentSource === AUTO_RENEW_CONSENT_SOURCE,
    )) {
      const inq = await this.paytr.inquiryStatus(p.paymentRef);
      if (inq.status === "success") {
        await this.settleSuccess(p.paymentRef, cycle.id);
        return "charged";
      }
      if (inq.status === "failed") {
        await this.settlement.handleFailure(
          p.paymentRef,
          inq.failedReasonMsg ?? "PayTR inquiry: failed",
        );
        continue;
      }
      this.logger.warn(
        `Auto-renew skip cycle=${cycle.id}: earlier charge ${p.paymentRef} has no known outcome (inquiry=${inq.status}) — not charging again`,
      );
      return "skipped";
    }

    // Claim this attempt. Exactly one runner wins the conditional UPDATE.
    const claimed = await this.prisma.renewalCycle.updateMany({
      where: {
        id: cycle.id,
        status: "open",
        autoChargeAttempts: cycle.autoChargeAttempts,
        OR: [{ nextAutoChargeAt: null }, { nextAutoChargeAt: { lte: now } }],
      },
      data: {
        autoChargeAttempts: { increment: 1 },
        lastAutoChargeAt: now,
        nextAutoChargeAt: new Date(now.getTime() + RETRY_GAP_MS),
      },
    });
    if (claimed.count !== 1) return "skipped";
    const attempt = cycle.autoChargeAttempts + 1;

    if (card.requireCvv) {
      await this.recordFailure(cycle, attempt, now, {
        reason:
          "Kayıtlı kart her çekimde CVV istiyor; otomatik çekim yapılamıyor",
        customerFacing: true,
        cardLast4: profile.cardLast4,
      });
      return "failed";
    }
    if (!card.cardIp) {
      await this.recordFailure(cycle, attempt, now, {
        reason: "Kayıtlı kartın IP bilgisi yok (kart yeniden kaydedilmeli)",
        customerFacing: false,
        cardLast4: profile.cardLast4,
      });
      return "failed";
    }

    let prepared;
    try {
      prepared = await this.intents.createAutoRenewIntent({
        tenantId: cycle.tenantId,
        renewalCycleId: cycle.id,
      });
    } catch (err) {
      // Our side (pricing/guards), not the card: tell ops, not the customer.
      await this.recordFailure(cycle, attempt, now, {
        reason: `intent: ${(err as Error).message}`,
        customerFacing: false,
        cardLast4: profile.cardLast4,
      });
      return "failed";
    }

    const buyer = await this.buyerFor(cycle.tenantId);
    const appUrl = (
      this.config.get<string>("FRONTEND_URL") ?? "https://hummytummy.com"
    ).replace(/\/+$/, "");
    const result = await this.paytr.chargeStoredCard({
      merchantOid: prepared.paymentRef,
      amountCents: prepared.quote.totalCents,
      utoken: card.utoken,
      ctoken: card.ctoken,
      email: buyer.email,
      userName: buyer.name,
      userAddress: buyer.address,
      userPhone: buyer.phone,
      userIp: card.cardIp,
      basket: toPaytrBasket(prepared.basket),
      okUrl: `${appUrl}/admin/license`,
      failUrl: `${appUrl}/admin/license`,
    });

    switch (result.status) {
      case "success":
        this.logger.log(
          `Auto-renew charged cycle=${cycle.id} ref=${prepared.paymentRef} attempt=${attempt}`,
        );
        await this.settleSuccess(prepared.paymentRef, cycle.id);
        return "charged";
      case "failed":
        await this.settlement.handleFailure(
          prepared.paymentRef,
          `auto-renew: ${result.reason ?? "declined"}`,
        );
        await this.recordFailure(cycle, attempt, now, {
          reason: result.reason ?? "Ödeme reddedildi",
          customerFacing: true,
          cardLast4: profile.cardLast4,
        });
        return "failed";
      default:
        // wait_callback / unknown: the notification decides. The intent stays
        // pending, which blocks any further attempt until it resolves.
        await this.prisma.renewalCycle.update({
          where: { id: cycle.id },
          data: {
            lastAutoChargeError:
              result.status === "wait_callback"
                ? "awaiting PayTR notification"
                : `outcome unknown: ${result.reason ?? "?"}`,
          },
        });
        this.logger.warn(
          `Auto-renew cycle=${cycle.id} ref=${prepared.paymentRef}: ${result.status} — left pending for the notification`,
        );
        return "pending";
    }
  }

  private async settleSuccess(paymentRef: string, cycleId: string) {
    try {
      await this.settlement.handleSuccess(paymentRef, "card");
    } catch (err) {
      // Money is taken; provisioning failures are parked by settlement for a
      // retry / manual review exactly as for a webhook-driven success.
      this.logger.error(
        `Auto-renew settlement raised for ref=${paymentRef}: ${(err as Error).message}`,
      );
    }
    await this.prisma.renewalCycle.update({
      where: { id: cycleId },
      data: { lastAutoChargeError: null },
    });
    await this.sendReceipt(cycleId);
  }

  /** Receipts for auto-renew charges that settled via a later notification. */
  private async sendPendingReceipts(now: Date) {
    const paid = await this.prisma.renewalCycle.findMany({
      where: {
        status: "paid",
        autoChargeAttempts: { gt: 0 },
        autoChargeReceiptSentAt: null,
        paidAt: { gte: new Date(now.getTime() - 7 * 86_400_000) },
      },
      select: { id: true, paymentRef: true },
    });
    for (const cycle of paid) {
      if (!cycle.paymentRef) continue;
      const intent = await this.prisma.checkoutIntent.findUnique({
        where: { paymentRef: cycle.paymentRef },
        select: { consentSource: true },
      });
      if (intent?.consentSource !== AUTO_RENEW_CONSENT_SOURCE) continue;
      await this.sendReceipt(cycle.id);
    }
  }

  /** "Otomatik yenileme ile tahsil edildi" — once per cycle. */
  private async sendReceipt(cycleId: string) {
    const cycle = await this.prisma.renewalCycle.findUnique({
      where: { id: cycleId },
    });
    // Only once the cycle is actually paid (settlement closed it out).
    if (!cycle || cycle.status !== "paid") return;
    const claimed = await this.prisma.renewalCycle.updateMany({
      where: { id: cycleId, autoChargeReceiptSentAt: null },
      data: { autoChargeReceiptSentAt: new Date() },
    });
    if (claimed.count !== 1) return;
    const [tenant, admins, profile] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: cycle.tenantId },
        select: { name: true },
      }),
      this.adminEmails(cycle.tenantId),
      this.prisma.tenantBillingProfile.findUnique({
        where: { tenantId: cycle.tenantId },
        select: { cardLast4: true },
      }),
    ]);
    for (const to of admins) {
      await this.notifications.sendAutoRenewSucceeded(to, {
        tenantName: tenant?.name ?? "",
        anniversaryAt: cycle.anniversaryAt,
        totalCents: cycle.totalCents,
        currency: cycle.currency,
        cardLast4: profile?.cardLast4 ?? null,
        billingInterval: cycle.billingInterval,
      });
    }
  }

  private async recordFailure(
    cycle: CycleRow,
    attempt: number,
    now: Date,
    info: { reason: string; customerFacing: boolean; cardLast4: string | null },
  ) {
    const reason = info.reason.slice(0, 300);
    await this.prisma.renewalCycle.update({
      where: { id: cycle.id },
      data: { lastAutoChargeError: reason },
    });
    // The next daily run, if one is still allowed (attempts left, in grace).
    const nextRun = new Date(now.getTime() + 86_400_000);
    const nextAttemptAt =
      attempt < AUTO_CHARGE_MAX_ATTEMPTS && nextRun < cycle.graceEndsAt
        ? nextRun
        : null;
    this.logger.warn(
      `Auto-renew FAILED cycle=${cycle.id} tenant=${cycle.tenantId} attempt=${attempt}/${AUTO_CHARGE_MAX_ATTEMPTS} final=${!nextAttemptAt} reason=${reason}`,
    );

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: cycle.tenantId },
      select: { name: true },
    });
    const recipients = info.customerFacing
      ? await this.adminEmails(cycle.tenantId)
      : [];
    const ops = this.billingInbox();
    if (ops && !recipients.includes(ops)) recipients.push(ops);
    for (const to of recipients) {
      await this.notifications.sendAutoRenewFailed(to, {
        tenantName: tenant?.name ?? "",
        anniversaryAt: cycle.anniversaryAt,
        graceEndsAt: cycle.graceEndsAt,
        totalCents: cycle.totalCents,
        currency: cycle.currency,
        renewalCycleId: cycle.id,
        attempt,
        maxAttempts: AUTO_CHARGE_MAX_ATTEMPTS,
        nextAttemptAt,
        reason,
        cardLast4: info.cardLast4,
        billingInterval: cycle.billingInterval,
      });
    }
  }

  private billingInbox(): string | null {
    return (
      this.config.get<string>("BILLING_ALERT_EMAIL")?.trim() ||
      "contact@hummytummy.com"
    );
  }

  private async adminEmails(tenantId: string): Promise<string[]> {
    const admins = await this.prisma.user.findMany({
      where: { tenantId, role: "ADMIN", status: "ACTIVE" },
      select: { email: true },
      orderBy: { createdAt: "asc" },
    });
    const emails = admins.map((a) => a.email).filter(Boolean);
    if (emails.length > 0) return emails;
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { reportEmails: true },
    });
    return tenant?.reportEmails?.slice(0, 1) ?? [];
  }

  /** PayTR wants a real name/email/phone on the charge: the account owner. */
  private async buyerFor(tenantId: string) {
    const [admin, tenant] = await Promise.all([
      this.prisma.user.findFirst({
        where: { tenantId, role: "ADMIN", status: "ACTIVE" },
        orderBy: { createdAt: "asc" },
        select: { email: true, firstName: true, lastName: true, phone: true },
      }),
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true },
      }),
    ]);
    const name =
      `${admin?.firstName ?? ""} ${admin?.lastName ?? ""}`.trim() ||
      tenant?.name ||
      "HummyTummy Musteri";
    return {
      email: admin?.email ?? "contact@hummytummy.com",
      name,
      phone: admin?.phone ?? "05000000000",
      address: tenant?.name ?? "Turkiye",
    };
  }
}

export function toPaytrBasket(lines: CheckoutBasketLine[]): PaytrBasket {
  return lines.map((l) => [
    l.name,
    ((l.priceCents * l.qty) / 100).toFixed(2),
    l.qty,
  ]);
}
