import { DEFAULT_LOYALTY_CONFIG, resolveLoyaltyConfig } from "./loyalty-config";

describe("resolveLoyaltyConfig", () => {
  it("falls back to the defaults when nothing is stored", () => {
    const c = resolveLoyaltyConfig(null);
    expect(c.pointsPerCurrencyUnit).toBe(1);
    expect(c.currencyPerPoint.toNumber()).toBe(0.1);
    expect(c.tiers).toEqual(DEFAULT_LOYALTY_CONFIG.tiers);
  });

  it("takes the business's own values", () => {
    const c = resolveLoyaltyConfig({
      pointsPerCurrencyUnit: 2,
      currencyPerPoint: 0.05,
      birthdayBonus: 250,
      tiers: { SILVER: { threshold: 300, multiplier: 1.1 } },
    });
    expect(c.pointsPerCurrencyUnit).toBe(2);
    expect(c.currencyPerPoint.toNumber()).toBe(0.05);
    expect(c.birthdayBonus).toBe(250);
    expect(c.tiers.SILVER).toMatchObject({ threshold: 300, multiplier: 1.1 });
    expect(c.tiers.GOLD).toEqual(DEFAULT_LOYALTY_CONFIG.tiers.GOLD);
  });

  it("ignores out-of-range values and misordered thresholds", () => {
    const c = resolveLoyaltyConfig({
      currencyPerPoint: -1,
      tiers: { SILVER: { threshold: 9000 } },
    });
    expect(c.currencyPerPoint.toNumber()).toBe(0.1);
    expect(c.tiers).toEqual(DEFAULT_LOYALTY_CONFIG.tiers);
  });
});
