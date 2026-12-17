/**
 * Pure price rules on top of the catalog price (no DB, no Nest):
 *  - branch price: a branch can sell a product at its own list price;
 *  - happy hour: weekly time windows that take a percentage off the whole
 *    menu, some categories or some products.
 *
 * Rules are expressed through the existing campaign fields so every pricing
 * rail (POS, QR menu, order totals, "you saved" strikethrough) keeps one
 * source of truth: resolveEffectivePrice / isCampaignActive.
 * A product-level campaign that is already running wins over happy hour.
 */

export interface HappyHourRuleLike {
  id: string;
  name: string;
  branchId: string | null;
  daysOfWeek: number[]; // 0 = Sunday … 6 = Saturday (local time)
  startTime: string; // "HH:MM" local
  endTime: string; // "HH:MM" local; end < start means it runs past midnight
  discountPercent: number;
  categoryIds: string[];
  productIds: string[];
  isActive: boolean;
}

export interface PriceRuleContext {
  branchId?: string | null;
  branchPrices: Map<string, number>; // productId -> branch list price
  happyHours: HappyHourRuleLike[];
  timeZone: string;
}

export interface PricedProductLike {
  id: string;
  categoryId?: string | null;
  price: unknown;
  campaignPrice?: unknown | null;
  campaignLabel?: string | null;
  campaignStartAt?: Date | string | null;
  campaignEndAt?: Date | string | null;
}

const toMinutes = (hhmm: string): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
};

/** Local weekday (0-6) and minute-of-day for `now` in `timeZone`. */
export function localClock(
  now: Date,
  timeZone: string,
): { day: number; minutes: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  } catch {
    return localClock(now, "Europe/Istanbul");
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    day: days.indexOf(get("weekday")),
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** Is the rule's window open at `now`? Handles windows past midnight. */
export function isHappyHourOpen(
  rule: Pick<
    HappyHourRuleLike,
    "daysOfWeek" | "startTime" | "endTime" | "isActive"
  >,
  now: Date,
  timeZone: string,
): boolean {
  if (!rule.isActive) return false;
  const start = toMinutes(rule.startTime);
  const end = toMinutes(rule.endTime);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) {
    return false;
  }
  const { day, minutes } = localClock(now, timeZone);
  if (start < end) {
    return rule.daysOfWeek.includes(day) && minutes >= start && minutes < end;
  }
  // Overnight (e.g. 22:00-02:00): the part after midnight belongs to the
  // previous day's window.
  if (minutes >= start) return rule.daysOfWeek.includes(day);
  if (minutes < end) return rule.daysOfWeek.includes((day + 6) % 7);
  return false;
}

function ruleCovers(rule: HappyHourRuleLike, p: PricedProductLike): boolean {
  if (rule.productIds.length === 0 && rule.categoryIds.length === 0) {
    return true;
  }
  return (
    rule.productIds.includes(p.id) ||
    (!!p.categoryId && rule.categoryIds.includes(p.categoryId))
  );
}

function campaignRunning(p: PricedProductLike, now: Date): boolean {
  if (p.campaignPrice == null) return false;
  const cp = Number(p.campaignPrice);
  if (!Number.isFinite(cp) || cp < 0) return false;
  if (p.campaignStartAt && now < new Date(p.campaignStartAt)) return false;
  if (p.campaignEndAt && now > new Date(p.campaignEndAt)) return false;
  return cp < Number(p.price ?? 0);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The happy hour giving the biggest discount on `p` right now, if any. */
export function activeHappyHour(
  p: PricedProductLike,
  ctx: PriceRuleContext,
  now: Date,
): HappyHourRuleLike | undefined {
  let best: HappyHourRuleLike | undefined;
  for (const r of ctx.happyHours) {
    if (r.branchId && ctx.branchId && r.branchId !== ctx.branchId) continue;
    if (r.branchId && !ctx.branchId) continue;
    if (!ruleCovers(r, p)) continue;
    if (!isHappyHourOpen(r, now, ctx.timeZone)) continue;
    if (!best || r.discountPercent > best.discountPercent) best = r;
  }
  return best;
}

/**
 * Return a copy of `p` with branch price and happy hour folded into
 * price / campaign fields. Unchanged object when no rule applies.
 */
export function applyPriceRules<T extends PricedProductLike>(
  p: T,
  ctx: PriceRuleContext | undefined,
  now: Date,
): T {
  if (!ctx) return p;
  let out: T = p;
  const branchPrice = ctx.branchId ? ctx.branchPrices.get(p.id) : undefined;
  if (branchPrice !== undefined) {
    out = { ...out, price: branchPrice };
  }
  if (campaignRunning(out, now)) return out;
  const hh = activeHappyHour(out, ctx, now);
  if (!hh) return out;
  const list = Number(out.price ?? 0);
  const discounted = round2(list * (1 - hh.discountPercent / 100));
  if (!(discounted < list)) return out;
  return {
    ...out,
    campaignPrice: discounted,
    campaignLabel: hh.name,
    campaignStartAt: null,
    campaignEndAt: null,
  };
}
