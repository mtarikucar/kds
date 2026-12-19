import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrismaService } from "../../../prisma/prisma.service";
import { withAdvisoryLock } from "../../../common/scheduling/advisory-lock";
import { CustomerAppService } from "../customer-app.service";
import { PushService } from "./push.service";

/** Max campaigns a restaurant can send (or schedule) per day: guests who
 * get spammed turn notifications off for good. */
export const DAILY_CAMPAIGN_LIMIT = 3;

export interface QuietSlot {
  /** 0 = Sunday … 6 = Saturday, in the restaurant's time zone. */
  dayOfWeek: number;
  hour: number;
  orders: number;
  /** Next time this slot starts (ISO), for "schedule it then". */
  nextAt: string;
}

export function tenantZone(tz: string | null | undefined): string {
  return tz && tz !== "UTC" ? tz : "Europe/Istanbul";
}

/** Next instant at which `dayOfWeek hour:00` starts in `zone`, after `from`. */
export function nextSlotStart(
  dayOfWeek: number,
  hour: number,
  zone: string,
  from = new Date(),
): Date {
  // Walk forward hour by hour (max 8 days): simple and DST-safe.
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  });
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const t = new Date(from);
  t.setUTCMinutes(0, 0, 0);
  for (let i = 1; i <= 24 * 8; i++) {
    const c = new Date(t.getTime() + i * 3600_000);
    const parts = Object.fromEntries(
      fmt.formatToParts(c).map((p) => [p.type, p.value]),
    );
    if (
      days.indexOf(parts.weekday) === dayOfWeek &&
      Number(parts.hour) === hour
    )
      return c;
  }
  return new Date(from.getTime() + 3600_000);
}

/**
 * Quietest hours of the week from the last 4 weeks of orders, among hours
 * the restaurant actually trades (an hour with no orders at all is probably
 * closed, so it is not suggested).
 */
export function pickQuietSlots(
  counts: { dow: number; hour: number; n: number }[],
  zone: string,
  now = new Date(),
  take = 3,
): QuietSlot[] {
  const open = counts.filter((c) => c.n > 0);
  if (open.length < 6) return [];
  const busiest = Math.max(...open.map((c) => c.n));
  return open
    .filter((c) => c.n <= busiest * 0.5)
    .sort((a, b) => a.n - b.n || a.dow - b.dow || a.hour - b.hour)
    .slice(0, take)
    .map((c) => ({
      dayOfWeek: c.dow,
      hour: c.hour,
      orders: c.n,
      nextAt: nextSlotStart(c.dow, c.hour, zone, now).toISOString(),
    }));
}

@Injectable()
export class PushCampaignService {
  private readonly log = new Logger(PushCampaignService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly app: CustomerAppService,
  ) {}

  async overview(tenantId: string) {
    const [audience, campaigns, quietSlots] = await Promise.all([
      this.push.audienceSize(tenantId),
      this.prisma.pushCampaign.findMany({
        where: { tenantId },
        orderBy: { scheduledAt: "desc" },
        take: 20,
      }),
      this.quietSlots(tenantId),
    ]);
    return {
      audience,
      campaigns,
      quietSlots,
      dailyLimit: DAILY_CAMPAIGN_LIMIT,
    };
  }

  async quietSlots(tenantId: string): Promise<QuietSlot[]> {
    const t = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const zone = tenantZone(t?.timezone);
    const rows = await this.prisma.$queryRaw<
      { dow: number; hour: number; n: bigint }[]
    >`
      SELECT EXTRACT(DOW FROM ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${zone})::int AS dow,
             EXTRACT(HOUR FROM ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${zone})::int AS hour,
             COUNT(*) AS n
      FROM "orders"
      WHERE "tenantId" = ${tenantId}
        AND "createdAt" > NOW() - INTERVAL '28 days'
        AND "status" <> 'CANCELLED'
      GROUP BY 1, 2`;
    return pickQuietSlots(
      rows.map((r) => ({
        dow: Number(r.dow),
        hour: Number(r.hour),
        n: Number(r.n),
      })),
      zone,
    );
  }

  async create(
    tenantId: string,
    userId: string | undefined,
    dto: { title: string; body: string; scheduledAt?: string },
  ) {
    const title = dto.title.replace(/\s+/g, " ").trim();
    const body = dto.body.replace(/[ \t]+/g, " ").trim();
    if (!title || !body)
      throw new BadRequestException("Title and message are required");
    const now = new Date();
    let at = dto.scheduledAt ? new Date(dto.scheduledAt) : now;
    if (Number.isNaN(at.getTime()))
      throw new BadRequestException("Invalid time");
    if (at.getTime() < now.getTime() - 60_000)
      throw new BadRequestException("Time is in the past");
    if (at.getTime() > now.getTime() + 30 * 86400_000) {
      throw new BadRequestException("Schedule at most 30 days ahead");
    }
    if (at < now) at = now;

    const dayStart = new Date(at.getTime() - 86400_000);
    const recent = await this.prisma.pushCampaign.count({
      where: {
        tenantId,
        status: { not: "CANCELLED" },
        scheduledAt: { gt: dayStart, lte: new Date(at.getTime() + 86400_000) },
      },
    });
    if (recent >= DAILY_CAMPAIGN_LIMIT) {
      throw new BadRequestException({
        message: "Daily campaign limit reached",
        errorCode: "PUSH_DAILY_LIMIT",
      });
    }
    const campaign = await this.prisma.pushCampaign.create({
      data: {
        tenantId,
        title,
        body,
        scheduledAt: at,
        createdById: userId ?? null,
      },
    });
    if (at.getTime() <= now.getTime() + 30_000) {
      // "Gönder": don't make the owner wait for the next minute tick.
      void this.dispatch(campaign.id).catch((e) =>
        this.log.error(
          `push campaign ${campaign.id} failed: ${(e as Error).message}`,
        ),
      );
    }
    return campaign;
  }

  async cancel(tenantId: string, id: string) {
    const r = await this.prisma.pushCampaign.updateMany({
      where: { id, tenantId, status: "SCHEDULED" },
      data: { status: "CANCELLED" },
    });
    if (!r.count)
      throw new NotFoundException("No scheduled campaign to cancel");
    return { cancelled: true };
  }

  /** Claim (SCHEDULED → SENDING, so two workers can't both send) and send. */
  async dispatch(id: string) {
    const claimed = await this.prisma.pushCampaign.updateMany({
      where: { id, status: "SCHEDULED" },
      data: { status: "SENDING" },
    });
    if (!claimed.count) return null;
    const c = await this.prisma.pushCampaign.findUniqueOrThrow({
      where: { id },
    });
    const info = await this.app.publicInfo(c.tenantId).catch(() => null);
    const icon =
      info && "version" in info
        ? `${(process.env.PUBLIC_API_URL || "https://hummytummy.com/api").replace(/\/+$/, "")}/customer-public/app/${c.tenantId}/icon-192.png?v=${info.version}`
        : undefined;
    let res = { sent: 0, failed: 0 };
    try {
      res = await this.push.sendToTenant(c.tenantId, {
        title: c.title,
        body: c.body,
        icon,
        tag: `campaign-${c.id}`,
      });
    } finally {
      await this.prisma.pushCampaign.update({
        where: { id },
        data: {
          status: "SENT",
          sentAt: new Date(),
          sentCount: res.sent,
          failedCount: res.failed,
        },
      });
    }
    return res;
  }

  @Cron(CronExpression.EVERY_MINUTE, { name: "push-campaigns" })
  async tick() {
    await withAdvisoryLock(
      this.prisma,
      "push-campaigns",
      async () => {
        const due = await this.prisma.pushCampaign.findMany({
          where: { status: "SCHEDULED", scheduledAt: { lte: new Date() } },
          select: { id: true },
          take: 20,
          orderBy: { scheduledAt: "asc" },
        });
        for (const d of due) {
          await this.dispatch(d.id).catch((e) =>
            this.log.error(
              `push campaign ${d.id} failed: ${(e as Error).message}`,
            ),
          );
        }
      },
      this.log,
    );
  }
}
