import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { UserRole } from "../../../common/constants/roles.enum";
import { getTenantTimezone } from "../../../common/helpers/timezone.helper";
import { resolveCustomerAppConfig } from "../../customers/customer-app.config";
import { resolveStampCardConfig } from "../../customers/stamp-card.config";
import { resolveWheelConfig } from "../../customers/wheel.config";

const DAY_MS = 24 * 60 * 60 * 1000;
export const GROWTH_WINDOW_DAYS = 30;
/** Eight of each weekday: one odd week doesn't make a "quiet Tuesday". */
const WEEKDAY_WINDOW_DAYS = 56;
/** A weekday has to have been open this often before we judge it. */
const MIN_DAYS_PER_WEEKDAY = 3;
/** Below this much under the average day, a weekday counts as quiet. */
const QUIET_BELOW_PERCENT = 20;

export interface GrowthSignals {
  days: number;
  sales: { total: number; orders: number; averageOrder: number };
  /** The weakest weekday, when one clearly lags. 0 = Sunday … 6 = Saturday. */
  quietDay: { dow: number; belowPercent: number } | null;
  menu: { products: number; withPhoto: number; combos: number; extras: number };
  happyHours: number;
  tableOrdering: { enabled: boolean; orders: number };
  online: { delivery: boolean; pickup: boolean; orders: number };
  customers: {
    total: number;
    returning: number;
    /** Came before, but not in the last 30 days. */
    away: number;
    pushReach: number;
  };
  stampCard: boolean;
  wheel: boolean;
  pushSent: number;
  customerApp: boolean;
  googleReviews: boolean;
  reservations: number;
  platforms: number;
  branches: number;
}

export interface WeekdaySales {
  dow: number;
  days: number;
  total: number;
}

/** The weekday that sells clearly less than an average open day. */
export function findQuietDay(rows: WeekdaySales[]): GrowthSignals["quietDay"] {
  const open = rows.filter((r) => r.days >= MIN_DAYS_PER_WEEKDAY);
  if (open.length < 3) return null;
  const perDay = open.map((r) => ({ dow: r.dow, avg: r.total / r.days }));
  const mean = perDay.reduce((a, r) => a + r.avg, 0) / perDay.length;
  if (mean <= 0) return null;
  const low = perDay.reduce((a, r) => (r.avg < a.avg ? r : a));
  const belowPercent = Math.round((1 - low.avg / mean) * 100);
  return belowPercent >= QUIET_BELOW_PERCENT
    ? { dow: low.dow, belowPercent }
    : null;
}

/**
 * What the growth page builds its suggestions from: how the restaurant does
 * today and which of the selling tools are already in use. Only facts; what
 * to say about them is the page's business.
 */
@Injectable()
export class GrowthService {
  constructor(private readonly prisma: PrismaService) {}

  async get(
    tenantId: string,
    caller: { role: string; branchIds: string[] },
  ): Promise<GrowthSignals> {
    const now = Date.now();
    const since = new Date(now - GROWTH_WINDOW_DAYS * DAY_MS);
    // A manager sees the takings of their own branches only.
    const ownBranches =
      caller.role === UserRole.ADMIN && caller.branchIds.length === 0
        ? null
        : caller.branchIds;
    const orders: Prisma.OrderWhereInput = {
      tenantId,
      ...(ownBranches ? { branchId: { in: ownBranches } } : {}),
    };
    // Orders the guest placed: no staff member, no delivery platform.
    const byGuest: Prisma.OrderWhereInput = {
      ...orders,
      createdAt: { gte: since },
      sessionId: { not: null },
      userId: null,
      source: null,
      status: { not: "CANCELLED" },
    };
    const branchFilter = ownBranches ? { branchId: { in: ownBranches } } : {};

    const [
      sales,
      quietDay,
      products,
      withPhoto,
      combos,
      extras,
      happyHours,
      pos,
      tableOrders,
      onlineOrders,
      customers,
      returning,
      away,
      pushReach,
      pushSent,
      reservations,
      platforms,
      branches,
    ] = await Promise.all([
      this.prisma.order.aggregate({
        where: { ...orders, status: "PAID", createdAt: { gte: since } },
        _sum: { finalAmount: true },
        _count: true,
      }),
      this.quietDay(tenantId, ownBranches, now),
      this.prisma.product.count({ where: { tenantId, isAvailable: true } }),
      this.prisma.product.count({
        where: {
          tenantId,
          isAvailable: true,
          OR: [
            { productImages: { some: {} } },
            { AND: [{ image: { not: null } }, { image: { not: "" } }] },
          ],
        },
      }),
      this.prisma.product.count({
        where: { tenantId, isAvailable: true, productType: "COMBO" },
      }),
      this.prisma.modifierGroup.count({ where: { tenantId, isActive: true } }),
      this.prisma.happyHourRule.count({ where: { tenantId, isActive: true } }),
      this.prisma.posSettings.findFirst({
        where: { tenantId, branchId: null },
      }),
      this.prisma.order.count({
        where: { ...byGuest, type: { in: ["DINE_IN", "COUNTER"] } },
      }),
      this.prisma.order.count({
        where: { ...byGuest, type: { in: ["DELIVERY", "TAKEAWAY"] } },
      }),
      this.prisma.customer.count({ where: { tenantId } }),
      this.prisma.customer.count({
        where: { tenantId, totalOrders: { gte: 2 } },
      }),
      this.prisma.customer.count({
        where: { tenantId, totalOrders: { gte: 1 }, lastVisit: { lt: since } },
      }),
      this.prisma.pushSubscription.count({ where: { tenantId } }),
      this.prisma.pushCampaign.count({
        where: { tenantId, sentAt: { gte: since } },
      }),
      this.prisma.reservation.count({
        where: { tenantId, ...branchFilter, createdAt: { gte: since } },
      }),
      this.prisma.deliveryPlatformConfig.count({
        where: { tenantId, isEnabled: true, deletedAt: null },
      }),
      this.prisma.branch.count({ where: { tenantId, status: "active" } }),
    ]);

    const total = Number(sales._sum.finalAmount ?? 0);
    return {
      days: GROWTH_WINDOW_DAYS,
      sales: {
        total,
        orders: sales._count,
        averageOrder: sales._count
          ? Math.round((total / sales._count) * 100) / 100
          : 0,
      },
      quietDay,
      menu: { products, withPhoto, combos, extras },
      happyHours,
      tableOrdering: {
        enabled: pos?.enableCustomerOrdering ?? true,
        orders: tableOrders,
      },
      online: {
        delivery: pos?.enableOnlineDelivery ?? false,
        pickup: pos?.enableOnlinePickup ?? false,
        orders: onlineOrders,
      },
      customers: { total: customers, returning, away, pushReach },
      stampCard: resolveStampCardConfig(pos?.stampCardSettings).enabled,
      wheel: resolveWheelConfig(pos?.wheelSettings).enabled,
      pushSent,
      customerApp: resolveCustomerAppConfig(pos?.customerAppSettings).enabled,
      googleReviews: !!pos?.googleReviewUrl?.trim(),
      reservations,
      platforms,
      branches,
    };
  }

  private async quietDay(
    tenantId: string,
    branchIds: string[] | null,
    now: number,
  ) {
    const zone = await getTenantTimezone(this.prisma, tenantId);
    const since = new Date(now - WEEKDAY_WINDOW_DAYS * DAY_MS);
    // createdAt is stored in UTC without a zone, hence the double conversion.
    const rows = await this.prisma.$queryRaw<
      { dow: number; days: number; total: number }[]
    >`
      SELECT EXTRACT(DOW FROM o.at)::int AS dow,
             COUNT(DISTINCT o.at::date)::int AS days,
             SUM(o.amount)::float8 AS total
      FROM (
        SELECT ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${zone} AS at,
               "finalAmount" AS amount
        FROM "orders"
        WHERE "tenantId" = ${tenantId}
          AND "status" = 'PAID'
          AND "createdAt" >= ${since}
          ${
            branchIds
              ? Prisma.sql`AND "branchId" = ANY(${branchIds}::text[])`
              : Prisma.empty
          }
      ) o
      GROUP BY 1`;
    return findQuietDay(rows);
  }
}
