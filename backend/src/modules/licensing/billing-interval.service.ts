import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  AutoRenewSummary,
  TenantBillingProfileService,
} from "../billing-profile/tenant-billing-profile.service";
import { BillingInterval, normalizeInterval } from "./anniversary";
import { RenewalCycleService } from "./renewal-cycle.service";

/**
 * Yearly ↔ monthly switch from the panel (Lisans & Erişim → Otomatik
 * yenileme).
 *
 * The switch never touches the period that is running: it is recorded as
 * `pendingBillingInterval` and the NEXT renewal is priced in it. An open
 * cycle already generated in the old interval is re-priced, but only while
 * nobody has started paying it (see RenewalCycleService.regenerateForInterval).
 * Switching back to the current interval cancels the pending switch.
 *
 * Monthly is charged every month from the stored card, so switching TO
 * monthly needs a stored card and turns auto-renew on (the admin is asking
 * for exactly that). Switching to yearly needs nothing.
 */
@Injectable()
export class BillingIntervalService {
  private readonly logger = new Logger(BillingIntervalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: TenantBillingProfileService,
    private readonly cycles: RenewalCycleService,
  ) {}

  async setInterval(
    tenantId: string,
    raw: BillingInterval,
    now = new Date(),
  ): Promise<AutoRenewSummary> {
    const target = normalizeInterval(raw);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { licenseAnchorAt: true },
    });
    if (!tenant?.licenseAnchorAt) {
      throw new BadRequestException({
        code: "NO_LICENCE",
        message:
          "Ödeme aralığı lisans satın alındıktan sonra değiştirilebilir. İlk satın almada yıllık veya aylık seçebilirsiniz.",
      });
    }

    const profile = await this.billing.findForTenant(tenantId);
    const hasCard = !!(profile?.utokenEnc && profile.ctokenEnc);
    if (target === "monthly" && !hasCard) {
      throw new BadRequestException({
        code: "NO_STORED_CARD",
        message:
          "Aylık ödeme kayıtlı kart gerektirir. Bir sonraki ödemenizde kartınızı kaydedip ardından aylık ödemeye geçebilirsiniz.",
      });
    }
    if (target === "monthly" && profile?.cardRequireCvv) {
      throw new BadRequestException({
        code: "CARD_REQUIRES_CVV",
        message:
          "Kayıtlı kartınız her çekimde CVV istiyor; aylık otomatik çekim bu kartla yapılamaz. Lütfen başka bir kart kaydedin.",
      });
    }

    const current = normalizeInterval(profile?.billingInterval);
    const pending = target === current ? null : target;
    await this.prisma.tenantBillingProfile.upsert({
      where: { tenantId },
      create: {
        tenantId,
        billingInterval: current,
        pendingBillingInterval: pending,
      },
      update: {
        pendingBillingInterval: pending,
        // Monthly is charged from the card every month: switching to it
        // is consent to auto-renew.
        ...(target === "monthly" && !profile?.autoRenew
          ? { autoRenew: true, consentAt: now }
          : {}),
      },
    });
    this.logger.log(
      `Tenant ${tenantId} billing interval: current=${current} pending=${pending ?? "-"}`,
    );

    await this.cycles.regenerateForInterval(tenantId, now);
    return this.billing.summary(tenantId);
  }
}
