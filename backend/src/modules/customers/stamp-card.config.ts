import { isHappyHourOpen } from "../price-rules/price-rules";

/**
 * Damga kartı (digital stamp card) rules, stored on the tenant-default
 * PosSettings.stampCardSettings. "Buy N, the next one is free": each paid
 * order (or each eligible item, when products/categories are chosen) adds a
 * stamp; at `stampsRequired` stamps the guest gets the reward, used at the
 * till. Double-stamp hours multiply the stamps earned in a weekly window
 * (quiet-hour campaign: "14:00-17:00 çift damga").
 */
export interface StampBonusWindow {
  daysOfWeek: number[]; // 0 = Sunday … 6 = Saturday
  startTime: string; // "HH:MM"
  endTime: string; // "HH:MM"
  multiplier: number; // 2 = double stamps
}

export interface StampCardConfig {
  enabled: boolean;
  stampsRequired: number;
  rewardLabel: string;
  /** Empty both = every paid order earns one stamp. */
  productIds: string[];
  categoryIds: string[];
  /** Cap on stamps one order can earn (before the bonus multiplier). */
  maxStampsPerOrder: number;
  bonusWindows: StampBonusWindow[];
}

export const DEFAULT_STAMP_CARD: StampCardConfig = {
  enabled: false,
  stampsRequired: 5,
  rewardLabel: "Bir ürün bizden",
  productIds: [],
  categoryIds: [],
  maxStampsPerOrder: 5,
  bonusWindows: [],
};

const int = (v: unknown, min: number, max: number, d: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d;
};
const strList = (v: unknown, max = 500): string[] =>
  Array.isArray(v)
    ? [
        ...new Set(
          v.filter((x): x is string => typeof x === "string" && x.length <= 64),
        ),
      ].slice(0, max)
    : [];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Merge stored settings over the defaults, dropping anything invalid. */
export function resolveStampCardConfig(raw: unknown): StampCardConfig {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const d = DEFAULT_STAMP_CARD;
  const label =
    typeof s.rewardLabel === "string" && s.rewardLabel.trim()
      ? s.rewardLabel.trim().slice(0, 60)
      : d.rewardLabel;
  const windows: StampBonusWindow[] = Array.isArray(s.bonusWindows)
    ? s.bonusWindows
        .filter(
          (w: any) =>
            w &&
            HHMM.test(w.startTime) &&
            HHMM.test(w.endTime) &&
            w.startTime !== w.endTime,
        )
        .slice(0, 10)
        .map((w: any) => ({
          daysOfWeek: [
            ...new Set(
              (Array.isArray(w.daysOfWeek) ? w.daysOfWeek : [])
                .map((x: unknown) => Number(x))
                .filter((x: number) => Number.isInteger(x) && x >= 0 && x <= 6),
            ),
          ].sort() as number[],
          startTime: w.startTime,
          endTime: w.endTime,
          multiplier: int(w.multiplier, 2, 5, 2),
        }))
        .filter((w: StampBonusWindow) => w.daysOfWeek.length > 0)
    : [];
  return {
    enabled: s.enabled === true,
    stampsRequired: int(s.stampsRequired, 2, 30, d.stampsRequired),
    rewardLabel: label,
    productIds: strList(s.productIds),
    categoryIds: strList(s.categoryIds),
    maxStampsPerOrder: int(s.maxStampsPerOrder, 1, 20, d.maxStampsPerOrder),
    bonusWindows: windows,
  };
}

/** Stamp multiplier right now (1 when no double-stamp window is open). */
export function activeStampMultiplier(
  cfg: StampCardConfig,
  now: Date,
  timeZone: string,
): number {
  let best = 1;
  for (const w of cfg.bonusWindows) {
    if (
      isHappyHourOpen({ ...w, isActive: true }, now, timeZone) &&
      w.multiplier > best
    ) {
      best = w.multiplier;
    }
  }
  return best;
}

export interface StampOrderItem {
  productId: string | null;
  categoryId?: string | null;
  quantity: number;
  /** Comped / voided lines don't earn. */
  countable?: boolean;
}

/** Stamps an order earns before the bonus multiplier. */
export function baseStampsForOrder(
  cfg: StampCardConfig,
  items: StampOrderItem[],
): number {
  if (!cfg.enabled) return 0;
  const filtered = cfg.productIds.length > 0 || cfg.categoryIds.length > 0;
  if (!filtered) {
    return items.some((i) => i.countable !== false && i.quantity > 0) ? 1 : 0;
  }
  let n = 0;
  for (const it of items) {
    if (it.countable === false || !it.productId) continue;
    const hit =
      cfg.productIds.includes(it.productId) ||
      (!!it.categoryId && cfg.categoryIds.includes(it.categoryId));
    if (hit) n += Math.max(0, Math.floor(Number(it.quantity) || 0));
  }
  return Math.min(n, cfg.maxStampsPerOrder);
}
