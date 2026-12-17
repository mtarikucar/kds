import { Prisma } from "@prisma/client";

/**
 * Per-business loyalty rules (PosSettings.loyaltySettings). Anything the
 * business hasn't set falls back to DEFAULT_LOYALTY_CONFIG, so a business
 * that never opens the settings keeps the rules it always had.
 */
export type LoyaltyTierKey = "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";

export interface LoyaltyTierRule {
  threshold: number;
  multiplier: number;
  name: string;
}

export interface LoyaltyConfig {
  /** Points earned per 1 lira paid (before the tier multiplier). */
  pointsPerCurrencyUnit: number;
  /** Lira value of one point when spent. */
  currencyPerPoint: Prisma.Decimal;
  minRedeemPoints: number;
  welcomeBonus: number;
  birthdayBonus: number;
  tiers: Record<LoyaltyTierKey, LoyaltyTierRule>;
}

export const DEFAULT_LOYALTY_CONFIG: LoyaltyConfig = {
  pointsPerCurrencyUnit: 1,
  currencyPerPoint: new Prisma.Decimal("0.1"),
  minRedeemPoints: 100,
  welcomeBonus: 50,
  birthdayBonus: 100,
  tiers: {
    BRONZE: { threshold: 0, multiplier: 1.0, name: "Bronze" },
    SILVER: { threshold: 500, multiplier: 1.25, name: "Silver" },
    GOLD: { threshold: 2000, multiplier: 1.5, name: "Gold" },
    PLATINUM: { threshold: 5000, multiplier: 2.0, name: "Platinum" },
  },
};

export const TIER_ORDER: LoyaltyTierKey[] = [
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
];

/** The stored (JSON) shape: every field optional. */
export interface StoredLoyaltySettings {
  pointsPerCurrencyUnit?: number;
  currencyPerPoint?: number;
  minRedeemPoints?: number;
  welcomeBonus?: number;
  birthdayBonus?: number;
  tiers?: Partial<
    Record<LoyaltyTierKey, { threshold?: number; multiplier?: number }>
  >;
}

const num = (v: unknown, min: number, max: number): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};

/** Merge stored settings over the defaults, ignoring anything out of range. */
export function resolveLoyaltyConfig(raw: unknown): LoyaltyConfig {
  const s = (
    raw && typeof raw === "object" ? raw : {}
  ) as StoredLoyaltySettings;
  const d = DEFAULT_LOYALTY_CONFIG;
  const cpp = num(s.currencyPerPoint, 0.01, 100);
  const tiers = { ...d.tiers };
  for (const k of TIER_ORDER) {
    const t = s.tiers?.[k];
    tiers[k] = {
      name: d.tiers[k].name,
      threshold:
        k === "BRONZE"
          ? 0
          : Math.round(
              num(t?.threshold, 0, 10_000_000) ?? d.tiers[k].threshold,
            ),
      multiplier: num(t?.multiplier, 0, 10) ?? d.tiers[k].multiplier,
    };
  }
  // Thresholds must climb; a misordered set falls back to the defaults.
  const climbing = TIER_ORDER.every(
    (k, i) =>
      i === 0 || tiers[k].threshold > tiers[TIER_ORDER[i - 1]].threshold,
  );
  return {
    pointsPerCurrencyUnit:
      num(s.pointsPerCurrencyUnit, 0, 1000) ?? d.pointsPerCurrencyUnit,
    currencyPerPoint:
      cpp !== undefined
        ? new Prisma.Decimal(cpp.toFixed(2))
        : d.currencyPerPoint,
    minRedeemPoints: Math.round(
      num(s.minRedeemPoints, 0, 1_000_000) ?? d.minRedeemPoints,
    ),
    welcomeBonus: Math.round(
      num(s.welcomeBonus, 0, 1_000_000) ?? d.welcomeBonus,
    ),
    birthdayBonus: Math.round(
      num(s.birthdayBonus, 0, 1_000_000) ?? d.birthdayBonus,
    ),
    tiers: climbing ? tiers : d.tiers,
  };
}

type Db = Pick<Prisma.TransactionClient, "posSettings">;

/** Load a business's loyalty rules (defaults when unset). */
export async function loadLoyaltyConfig(
  db: Db,
  tenantId: string,
): Promise<LoyaltyConfig> {
  // Loyalty is tenant-wide (customers are), so it lives on the
  // tenant-default settings row (branchId null).
  const row = await db.posSettings.findFirst({
    where: { tenantId, branchId: null },
    select: { loyaltySettings: true },
  });
  return resolveLoyaltyConfig(row?.loyaltySettings);
}

/** Plain JSON form for the API. */
export function serializeLoyaltyConfig(c: LoyaltyConfig) {
  return {
    pointsPerCurrencyUnit: c.pointsPerCurrencyUnit,
    currencyPerPoint: c.currencyPerPoint.toNumber(),
    minRedeemPoints: c.minRedeemPoints,
    welcomeBonus: c.welcomeBonus,
    birthdayBonus: c.birthdayBonus,
    tiers: c.tiers,
  };
}
