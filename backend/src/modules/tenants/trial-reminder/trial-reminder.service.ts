import { Injectable, Logger, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../../../prisma/prisma.service";
import { EmailService } from "../../../common/services/email.service";
import { withAdvisoryLock } from "../../../common/scheduling/advisory-lock";
import { UserRole } from "../../../common/constants/roles.enum";
import { PRO_TRIAL_SOURCE } from "../../entitlements/pro-trial";

const DAY = 24 * 3600 * 1000;
/** Days before the end the "pick a package" reminder goes out. */
export const TRIAL_REMINDER_DAYS_LEFT = 3;

/**
 * Deneme hatırlatma. Since 18 Dec 2026 there is no free package: a new
 * restaurant gets 14 days of Pro and then needs a package to keep writing.
 * Without a heads-up the first sign would be a refused order, so each
 * restaurant still on the trial gets two short emails: three days before the
 * end, and on the day it ended. Runs once a day at 10:00 Istanbul time; each
 * email has a one-day window, so a daily run sends it exactly once. A
 * restaurant that already bought a package is skipped.
 */
@Injectable()
export class TrialReminderService {
  private readonly logger = new Logger(TrialReminderService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly email?: EmailService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  @Cron("0 7 * * *")
  async runDaily(): Promise<void> {
    await withAdvisoryLock(
      this.prisma,
      "tenants.trialReminder",
      () => this.runOnce().then(() => undefined),
      this.logger,
    );
  }

  async runOnce(now = new Date()): Promise<number> {
    if (!this.email) return 0;
    const t = now.getTime();
    // Each trial writes one row per key with the same end; coreAccess is the
    // key the write gate reads, so it stands for the trial's end.
    const rows = await this.prisma.featureEntitlement.findMany({
      where: {
        source: PRO_TRIAL_SOURCE,
        key: "feature.coreAccess",
        OR: [
          {
            validUntil: {
              gt: new Date(t + (TRIAL_REMINDER_DAYS_LEFT - 1) * DAY),
              lte: new Date(t + TRIAL_REMINDER_DAYS_LEFT * DAY),
            },
          },
          { validUntil: { gt: new Date(t - DAY), lte: now } },
        ],
      },
      select: { tenantId: true, validUntil: true },
      take: 500,
    });

    let sent = 0;
    for (const row of rows) {
      if (!row.validUntil) continue;
      const ended = row.validUntil.getTime() <= t;

      const tenant = await this.prisma.tenant.findUnique({
        where: { id: row.tenantId },
        select: { name: true, status: true },
      });
      if (!tenant || tenant.status !== "ACTIVE") continue;

      const paid = await this.prisma.tenantAddOn.count({
        where: {
          tenantId: row.tenantId,
          status: { in: ["active", "past_due"] },
          addOn: { kind: "license" },
        },
      });
      if (paid > 0) continue;

      const admin = await this.prisma.user.findFirst({
        where: {
          tenantId: row.tenantId,
          role: UserRole.ADMIN,
          status: "ACTIVE",
        },
        orderBy: { createdAt: "asc" },
        select: { email: true, firstName: true },
      });
      if (!admin) continue;

      const base =
        this.config?.get<string>("FRONTEND_URL") || "https://hummytummy.com";
      const ok = await this.email
        .sendEmail({
          to: admin.email,
          subject: ended
            ? `${tenant.name}: deneme süreniz bitti, paketinizi seçin`
            : `${tenant.name}: denemenizin bitmesine ${TRIAL_REMINDER_DAYS_LEFT} gün kaldı`,
          template: "trial-reminder",
          context: {
            firstName: admin.firstName || "",
            restaurantName: tenant.name,
            ended,
            daysLeft: TRIAL_REMINDER_DAYS_LEFT,
            endsOn: row.validUntil.toLocaleDateString("tr-TR", {
              day: "numeric",
              month: "long",
              timeZone: "Europe/Istanbul",
            }),
            storeLink: `${base}/admin/store`,
          },
        })
        .catch(() => false);
      if (ok) sent++;
      else
        this.logger.warn(`trial reminder not delivered tenant=${row.tenantId}`);
    }
    if (sent) this.logger.log(`trial reminders sent: ${sent}`);
    return sent;
  }
}
