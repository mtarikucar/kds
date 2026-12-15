import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  decryptString,
  encryptString,
} from "../../common/helpers/encryption.helper";
import { PaytrAdapter } from "../payments/adapters/paytr.adapter";
import {
  PaytrStoredCard,
  PAYTR_CTOKEN_CTX,
  PAYTR_UTOKEN_CTX,
} from "../payments/adapters/paytr-direct.util";
import { PaytrSessionService } from "../payments/adapters/paytr-session.service";
import {
  BillingInterval,
  anchorDateFor,
  nextBoundary,
  normalizeInterval,
} from "../licensing/anniversary";

export interface StoredCardSummary {
  last4: string | null;
  brand: string | null;
  bank: string | null;
  expMonth: string | null;
  expYear: string | null;
  savedAt: string | null;
  requireCvv: boolean;
}

export interface AutoRenewSummary {
  autoRenew: boolean;
  /** Interval of the period that is running now. */
  billingInterval: BillingInterval;
  /** A switch the admin asked for, applied at the next renewal. */
  pendingBillingInterval: BillingInterval | null;
  /**
   * The next renewal: when the running period ends and in which interval
   * the next one is bought. Null before the first licence.
   */
  nextRenewal: { at: string; interval: BillingInterval } | null;
  card: StoredCardSummary | null;
  /** Open renewal cycle, if any: what will be charged and when. */
  nextCharge: {
    renewalCycleId: string;
    chargeAt: string;
    anniversaryAt: string;
    amountCents: number;
    currency: string;
    /** The interval the open cycle is priced in. */
    billingInterval: BillingInterval;
  } | null;
}

export interface StoredCardTokens {
  utoken: string;
  ctoken: string;
  cardIp: string | null;
  requireCvv: boolean;
}

/**
 * The tenant's PayTR stored card (Kart Saklama) and auto-renew preference.
 *
 * Only PayTR's opaque tokens are kept (encrypted with encryptString); the
 * card itself lives at PayTR. Card metadata (last4, brand, bank, expiry) is
 * display-only and comes from capi/list.
 */
@Injectable()
export class TenantBillingProfileService {
  private readonly logger = new Logger(TenantBillingProfileService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paytr: PaytrAdapter,
    private readonly sessions: PaytrSessionService,
  ) {}

  findForTenant(tenantId: string) {
    return this.prisma.tenantBillingProfile.findUnique({ where: { tenantId } });
  }

  /** Decrypted utoken, so a new card groups under the same PayTR user. */
  async existingUtoken(tenantId: string): Promise<string | null> {
    const profile = await this.findForTenant(tenantId);
    if (!profile?.utokenEnc) return null;
    try {
      return decryptString(profile.utokenEnc, PAYTR_UTOKEN_CTX);
    } catch (err) {
      this.logger.error(
        `Stored utoken for tenant=${tenantId} does not decrypt: ${(err as Error).message}`,
      );
      return null;
    }
  }

  /** Decrypted tokens for an unattended charge, or null if no usable card. */
  async chargeableCard(tenantId: string): Promise<StoredCardTokens | null> {
    const profile = await this.findForTenant(tenantId);
    if (!profile?.utokenEnc || !profile.ctokenEnc) return null;
    return {
      utoken: decryptString(profile.utokenEnc, PAYTR_UTOKEN_CTX),
      ctoken: decryptString(profile.ctokenEnc, PAYTR_CTOKEN_CTX),
      cardIp: profile.cardIp,
      requireCvv: profile.cardRequireCvv,
    };
  }

  /**
   * A live CK payment succeeded and PayTR returned a utoken (the buyer
   * ticked "store my card"). Save the card on the tenant.
   *
   * - Idempotent across PayTR's notification retries (cardSourceOid).
   * - Picks the card that was not already known (a second card stored under
   *   the same utoken), else PayTR's ctoken hint, else the first card.
   * - The previous card is deleted at PayTR once the new one is saved, so
   *   "Kartı değiştir" really replaces it.
   * - autoRenew follows the buyer's choice on the payment page; when the
   *   choice is unknown but a utoken came, store_card was sent, so the box
   *   was ticked → on.
   *
   * Never throws: card saving must not break settlement or the "OK" reply.
   */
  async saveCardFromNotification(args: {
    merchantOid: string;
    utoken: string;
    ctoken?: string | null;
  }): Promise<"saved" | "duplicate" | "skipped"> {
    try {
      return await this.doSaveCard(args);
    } catch (err) {
      this.logger.error(
        `Saving stored card for oid=${args.merchantOid} failed: ${(err as Error).message}`,
      );
      return "skipped";
    }
  }

  private async doSaveCard(args: {
    merchantOid: string;
    utoken: string;
    ctoken?: string | null;
  }): Promise<"saved" | "duplicate" | "skipped"> {
    const intent = await this.prisma.checkoutIntent.findUnique({
      where: { paymentRef: args.merchantOid },
      select: { tenantId: true },
    });
    if (!intent) {
      this.logger.warn(
        `utoken returned for oid=${args.merchantOid} but no checkout intent — not stored`,
      );
      return "skipped";
    }
    const tenantId = intent.tenantId;
    const session = await this.sessions.findByOid(args.merchantOid);
    if (session && session.offerStoreCard === false) {
      // We never offered storage on this page; a utoken here is unexpected.
      this.logger.warn(
        `utoken returned for oid=${args.merchantOid} whose page did not offer card storage — not stored`,
      );
      return "skipped";
    }

    const profile = await this.findForTenant(tenantId);
    if (profile?.cardSourceOid === args.merchantOid) return "duplicate";

    const knownCtoken = profile?.ctokenEnc
      ? safeDecrypt(profile.ctokenEnc, PAYTR_CTOKEN_CTX)
      : null;
    const oldUtoken = profile?.utokenEnc
      ? safeDecrypt(profile.utokenEnc, PAYTR_UTOKEN_CTX)
      : null;

    let cards: PaytrStoredCard[] = [];
    try {
      cards = await this.paytr.listCards(args.utoken);
    } catch (err) {
      this.logger.error(
        `capi/list failed for tenant=${tenantId}: ${(err as Error).message}`,
      );
    }
    let picked: PaytrStoredCard | null =
      (args.ctoken && cards.find((c) => c.ctoken === args.ctoken)) ||
      cards.find((c) => c.ctoken !== knownCtoken) ||
      cards[0] ||
      null;
    if (!picked && args.ctoken) {
      // capi/list unavailable but PayTR handed us the ctoken directly.
      picked = {
        ctoken: args.ctoken,
        last4: null,
        requireCvv: false,
        month: null,
        year: null,
        bank: null,
        name: null,
        brand: null,
        type: null,
        businessCard: false,
        schema: null,
      };
    }
    if (!picked) {
      this.logger.error(
        `No stored card found under the returned utoken for tenant=${tenantId} oid=${args.merchantOid}`,
      );
      return "skipped";
    }

    const chosen = session?.storeCardChosen ?? null;
    const enableAutoRenew = chosen !== false;
    const now = new Date();
    const data = {
      utokenEnc: encryptString(args.utoken, PAYTR_UTOKEN_CTX),
      ctokenEnc: encryptString(picked.ctoken, PAYTR_CTOKEN_CTX),
      cardLast4: picked.last4,
      cardBrand: picked.brand ?? picked.schema,
      cardBank: picked.bank,
      cardExpMonth: picked.month,
      cardExpYear: picked.year,
      cardRequireCvv: picked.requireCvv,
      cardSavedAt: now,
      cardIp: session?.clientIp ?? profile?.cardIp ?? null,
      cardSourceOid: args.merchantOid,
      ...(enableAutoRenew ? { autoRenew: true, consentAt: now } : {}),
    };
    await this.prisma.tenantBillingProfile.upsert({
      where: { tenantId },
      create: { tenantId, provider: "paytr", ...data },
      update: data,
    });
    this.logger.log(
      `Stored card saved tenant=${tenantId} oid=${args.merchantOid} last4=${picked.last4 ?? "?"} autoRenew=${enableAutoRenew}`,
    );

    // Replace, don't accumulate: drop the previous card at PayTR.
    if (knownCtoken && knownCtoken !== picked.ctoken) {
      const res = await this.paytr.deleteCard(
        oldUtoken ?? args.utoken,
        knownCtoken,
      );
      if (res.status !== "success") {
        this.logger.warn(
          `Old card delete at PayTR failed for tenant=${tenantId}: ${res.reason ?? "unknown"}`,
        );
      }
    }
    return "saved";
  }

  async summary(tenantId: string): Promise<AutoRenewSummary> {
    const [profile, cycle, tenant] = await Promise.all([
      this.findForTenant(tenantId),
      this.prisma.renewalCycle.findFirst({
        where: { tenantId, status: "open" },
        orderBy: { anniversaryAt: "asc" },
      }),
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { licenseAnchorAt: true, timezone: true },
      }),
    ]);
    const hasCard = !!(profile?.utokenEnc && profile.ctokenEnc);
    const current = normalizeInterval(profile?.billingInterval);
    const pending = profile?.pendingBillingInterval
      ? normalizeInterval(profile.pendingBillingInterval)
      : null;
    const nextAt = tenant?.licenseAnchorAt
      ? nextBoundary(
          tenant.licenseAnchorAt,
          anchorDateFor(new Date(), tenant.timezone || undefined),
          current,
        )
      : null;
    return {
      autoRenew: !!profile?.autoRenew && hasCard,
      billingInterval: current,
      pendingBillingInterval: pending,
      nextRenewal: nextAt
        ? { at: nextAt.toISOString(), interval: pending ?? current }
        : null,
      card: hasCard
        ? {
            last4: profile!.cardLast4,
            brand: profile!.cardBrand,
            bank: profile!.cardBank,
            expMonth: profile!.cardExpMonth,
            expYear: profile!.cardExpYear,
            savedAt: profile!.cardSavedAt?.toISOString() ?? null,
            requireCvv: profile!.cardRequireCvv,
          }
        : null,
      nextCharge: cycle
        ? {
            renewalCycleId: cycle.id,
            chargeAt: new Date(
              cycle.anniversaryAt.getTime() - 86_400_000,
            ).toISOString(),
            anniversaryAt: cycle.anniversaryAt.toISOString(),
            amountCents: cycle.totalCents,
            currency: cycle.currency,
            billingInterval: normalizeInterval(cycle.billingInterval),
          }
        : null,
    };
  }

  async setAutoRenew(tenantId: string, on: boolean): Promise<AutoRenewSummary> {
    const profile = await this.findForTenant(tenantId);
    if (on && !(profile?.utokenEnc && profile.ctokenEnc)) {
      throw new BadRequestException({
        code: "NO_STORED_CARD",
        message:
          "Otomatik yenilemeyi açmak için önce kayıtlı bir kart gerekir. Bir sonraki ödemenizde kartınızı kaydedebilirsiniz.",
      });
    }
    if (profile) {
      await this.prisma.tenantBillingProfile.update({
        where: { tenantId },
        data: on
          ? { autoRenew: true, consentAt: new Date() }
          : { autoRenew: false },
      });
    }
    return this.summary(tenantId);
  }

  /** Forget the card: delete at PayTR (best effort), clear tokens, auto-renew off. */
  async removeCard(tenantId: string): Promise<AutoRenewSummary> {
    const profile = await this.findForTenant(tenantId);
    if (profile?.utokenEnc && profile.ctokenEnc) {
      const utoken = safeDecrypt(profile.utokenEnc, PAYTR_UTOKEN_CTX);
      const ctoken = safeDecrypt(profile.ctokenEnc, PAYTR_CTOKEN_CTX);
      if (utoken && ctoken) {
        const res = await this.paytr.deleteCard(utoken, ctoken);
        if (res.status !== "success") {
          this.logger.warn(
            `Card delete at PayTR failed for tenant=${tenantId}: ${res.reason ?? "unknown"} — tokens cleared locally anyway`,
          );
        }
      }
    }
    if (profile) {
      await this.prisma.tenantBillingProfile.update({
        where: { tenantId },
        data: {
          autoRenew: false,
          // The utoken stays: a later card stored under the same PayTR user
          // keeps grouping, and the utoken alone cannot charge anything.
          ctokenEnc: null,
          cardLast4: null,
          cardBrand: null,
          cardBank: null,
          cardExpMonth: null,
          cardExpYear: null,
          cardRequireCvv: false,
          cardSavedAt: null,
          cardSourceOid: null,
        },
      });
    }
    return this.summary(tenantId);
  }
}

function safeDecrypt(blob: string, ctx: string): string | null {
  try {
    return decryptString(blob, ctx);
  } catch {
    return null;
  }
}
