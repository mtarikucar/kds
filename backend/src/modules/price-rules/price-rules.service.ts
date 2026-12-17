import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  applyPriceRules,
  HappyHourRuleLike,
  PricedProductLike,
  PriceRuleContext,
} from "./price-rules";

const TTL_MS = 30_000;

/**
 * Loads a tenant's branch prices + happy hours and folds them into product
 * rows before any pricing rail reads them. Cached briefly per
 * (tenant, branch); writes through the controller clear the cache.
 */
@Injectable()
export class PriceRulesService {
  private cache = new Map<string, { at: number; ctx: PriceRuleContext }>();

  constructor(private readonly prisma: PrismaService) {}

  invalidate(tenantId: string) {
    for (const k of this.cache.keys()) {
      if (k.startsWith(`${tenantId}:`)) this.cache.delete(k);
    }
  }

  async context(
    tenantId: string,
    branchId?: string | null,
  ): Promise<PriceRuleContext> {
    const key = `${tenantId}:${branchId ?? ""}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.ctx;

    const [prices, rules, tenant, branch] = await Promise.all([
      branchId
        ? this.prisma.productBranchPrice.findMany({
            where: { tenantId, branchId },
            select: { productId: true, price: true },
          })
        : Promise.resolve([]),
      this.prisma.happyHourRule.findMany({
        where: {
          tenantId,
          isActive: true,
          ...(branchId
            ? { OR: [{ branchId: null }, { branchId }] }
            : { branchId: null }),
        },
      }),
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { timezone: true },
      }),
      branchId
        ? this.prisma.branch.findFirst({
            where: { id: branchId, tenantId },
            select: { timezone: true },
          })
        : Promise.resolve(null),
    ]);

    const ctx: PriceRuleContext = {
      branchId: branchId ?? null,
      branchPrices: new Map(prices.map((p) => [p.productId, Number(p.price)])),
      happyHours: rules.map(
        (r): HappyHourRuleLike => ({
          id: r.id,
          name: r.name,
          branchId: r.branchId,
          daysOfWeek: r.daysOfWeek,
          startTime: r.startTime,
          endTime: r.endTime,
          discountPercent: Number(r.discountPercent),
          categoryIds: r.categoryIds,
          productIds: r.productIds,
          isActive: r.isActive,
        }),
      ),
      timeZone: pickTimeZone(branch?.timezone, tenant?.timezone),
    };
    this.cache.set(key, { at: Date.now(), ctx });
    return ctx;
  }

  /** Apply branch price + happy hour to a list of product rows. */
  async apply<T extends PricedProductLike>(
    tenantId: string,
    branchId: string | null | undefined,
    products: T[],
    now: Date = new Date(),
  ): Promise<T[]> {
    if (products.length === 0) return products;
    const ctx = await this.context(tenantId, branchId);
    if (ctx.branchPrices.size === 0 && ctx.happyHours.length === 0) {
      return products;
    }
    return products.map((p) => applyPriceRules(p, ctx, now));
  }
}

/**
 * The schema defaults timezone to "UTC" as a placeholder; HummyTummy serves
 * Turkey, so a placeholder UTC means Istanbul time for happy hours.
 */
export function pickTimeZone(
  branchTz?: string | null,
  tenantTz?: string | null,
): string {
  if (branchTz && branchTz !== "UTC") return branchTz;
  if (tenantTz && tenantTz !== "UTC") return tenantTz;
  return "Europe/Istanbul";
}
