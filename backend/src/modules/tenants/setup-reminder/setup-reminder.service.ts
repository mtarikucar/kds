import { Injectable, Logger, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../../../prisma/prisma.service";
import { EmailService } from "../../../common/services/email.service";
import { withAdvisoryLock } from "../../../common/scheduling/advisory-lock";
import { UserRole } from "../../../common/constants/roles.enum";

const DAY = 24 * 3600 * 1000;
/** Only signups from this release on: earlier ones are followed up by hand. */
export const SETUP_REMINDER_START = new Date("2026-12-18T00:00:00Z");
/** 1st reminder ≥1 day after signup, 2nd ≥4 days; never after 14 days. */
export const REMINDER_AFTER_DAYS = [1, 4];
const MAX_AGE_DAYS = 14;
/** "Set up" = a menu of at least this many products and one order. */
const MIN_PRODUCTS = 3;

/**
 * Kurulum hatırlatma: a business that registered but never built a menu or
 * took an order gets at most two short emails (day 1, day 4) telling it the
 * three steps left and how to reach us. Runs daily at 10:00 Istanbul time.
 */
@Injectable()
export class SetupReminderService {
  private readonly logger = new Logger(SetupReminderService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly email?: EmailService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  @Cron("0 7 * * *")
  async runDaily(): Promise<void> {
    await withAdvisoryLock(
      this.prisma,
      "tenants.setupReminder",
      () => this.runOnce().then(() => undefined),
      this.logger,
    );
  }

  async runOnce(now = new Date()): Promise<number> {
    if (!this.email) return 0;
    const oldest = new Date(
      Math.max(
        now.getTime() - MAX_AGE_DAYS * DAY,
        SETUP_REMINDER_START.getTime(),
      ),
    );
    const candidates = await this.prisma.tenant.findMany({
      where: {
        status: "ACTIVE",
        createdAt: { gte: oldest, lte: new Date(now.getTime() - DAY) },
        setupRemindersSent: { lt: REMINDER_AFTER_DAYS.length },
      },
      select: {
        id: true,
        name: true,
        createdAt: true,
        setupRemindersSent: true,
      },
      take: 200,
    });

    let sent = 0;
    for (const t of candidates) {
      const dueAfter = REMINDER_AFTER_DAYS[t.setupRemindersSent];
      if (now.getTime() - t.createdAt.getTime() < dueAfter * DAY) continue;

      const [productCount, orderCount] = await Promise.all([
        this.prisma.product.count({ where: { tenantId: t.id } }),
        this.prisma.order.count({ where: { tenantId: t.id } }),
      ]);
      if (productCount >= MIN_PRODUCTS && orderCount > 0) continue;

      const admin = await this.prisma.user.findFirst({
        where: { tenantId: t.id, role: UserRole.ADMIN, status: "ACTIVE" },
        orderBy: { createdAt: "asc" },
        select: { email: true, firstName: true },
      });
      if (!admin) continue;

      // Claim the slot first so a crash or a second replica can never send
      // the same reminder twice.
      const claimed = await this.prisma.tenant.updateMany({
        where: { id: t.id, setupRemindersSent: t.setupRemindersSent },
        data: {
          setupRemindersSent: t.setupRemindersSent + 1,
          lastSetupReminderAt: now,
        },
      });
      if (claimed.count !== 1) continue;

      const ok = await this.email
        .sendEmail({
          to: admin.email,
          subject:
            t.setupRemindersSent === 0
              ? `${t.name}: ilk siparişe 3 adım kaldı`
              : `${t.name}: kurulumu birlikte bitirelim`,
          template: "setup-reminder",
          context: {
            firstName: admin.firstName || "",
            restaurantName: t.name,
            productCount,
            second: t.setupRemindersSent > 0,
            loginLink: `${this.config?.get<string>("FRONTEND_URL") || "https://hummytummy.com"}/login`,
          },
        })
        .catch(() => false);
      if (ok) sent++;
      else this.logger.warn(`setup reminder not delivered tenant=${t.id}`);
    }
    if (sent) this.logger.log(`setup reminders sent: ${sent}`);
    return sent;
  }
}
