import {
  applyPriceRules,
  isHappyHourOpen,
  localClock,
  PriceRuleContext,
} from "./price-rules";
import { pickTimeZone } from "./price-rules.service";
import {
  isCampaignActive,
  resolveEffectivePrice,
} from "../orders/services/combo-pricing";

// 2026-12-18 is a Friday. 15:30 UTC = 18:30 Istanbul.
const FRI_1830_IST = new Date("2026-12-18T15:30:00Z");
const SAT_0130_IST = new Date("2026-12-18T22:30:00Z");

const rule = (over: Partial<PriceRuleContext["happyHours"][0]> = {}) => ({
  id: "h1",
  name: "Happy hour",
  branchId: null,
  daysOfWeek: [5],
  startTime: "17:00",
  endTime: "19:00",
  discountPercent: 20,
  categoryIds: [],
  productIds: [],
  isActive: true,
  ...over,
});

const ctx = (over: Partial<PriceRuleContext> = {}): PriceRuleContext => ({
  branchId: "b1",
  branchPrices: new Map(),
  happyHours: [],
  timeZone: "Europe/Istanbul",
  ...over,
});

describe("localClock / isHappyHourOpen", () => {
  it("reads Istanbul local time", () => {
    expect(localClock(FRI_1830_IST, "Europe/Istanbul")).toEqual({
      day: 5,
      minutes: 18 * 60 + 30,
    });
  });
  it("is open inside the window on the right day only", () => {
    expect(isHappyHourOpen(rule(), FRI_1830_IST, "Europe/Istanbul")).toBe(true);
    expect(
      isHappyHourOpen(rule({ daysOfWeek: [4] }), FRI_1830_IST, "Europe/Istanbul"),
    ).toBe(false);
    expect(
      isHappyHourOpen(rule({ endTime: "18:30" }), FRI_1830_IST, "Europe/Istanbul"),
    ).toBe(false);
  });
  it("handles windows past midnight as the previous day's", () => {
    const late = rule({ startTime: "22:00", endTime: "02:00", daysOfWeek: [5] });
    expect(isHappyHourOpen(late, SAT_0130_IST, "Europe/Istanbul")).toBe(true);
    expect(
      isHappyHourOpen({ ...late, daysOfWeek: [6] }, SAT_0130_IST, "Europe/Istanbul"),
    ).toBe(false);
  });
  it("is closed when inactive", () => {
    expect(
      isHappyHourOpen(rule({ isActive: false }), FRI_1830_IST, "Europe/Istanbul"),
    ).toBe(false);
  });
});

describe("applyPriceRules", () => {
  const p = { id: "p1", categoryId: "c1", price: 100 };

  it("uses the branch price as list price", () => {
    const out = applyPriceRules(
      p,
      ctx({ branchPrices: new Map([["p1", 120]]) }),
      FRI_1830_IST,
    );
    expect(resolveEffectivePrice(out, FRI_1830_IST)).toBe(120);
    expect(isCampaignActive(out, FRI_1830_IST)).toBe(false);
  });

  it("applies the happy hour as a campaign on the branch price", () => {
    const out = applyPriceRules(
      p,
      ctx({ branchPrices: new Map([["p1", 120]]), happyHours: [rule()] }),
      FRI_1830_IST,
    );
    expect(resolveEffectivePrice(out, FRI_1830_IST)).toBe(96);
    expect(isCampaignActive(out, FRI_1830_IST)).toBe(true);
    expect(out.campaignLabel).toBe("Happy hour");
  });

  it("only touches covered categories / products", () => {
    const only = ctx({ happyHours: [rule({ categoryIds: ["c2"] })] });
    expect(applyPriceRules(p, only, FRI_1830_IST)).toBe(p);
    const byProduct = ctx({ happyHours: [rule({ productIds: ["p1"] })] });
    expect(resolveEffectivePrice(applyPriceRules(p, byProduct, FRI_1830_IST), FRI_1830_IST)).toBe(80);
  });

  it("ignores another branch's happy hour", () => {
    const other = ctx({ happyHours: [rule({ branchId: "b2" })] });
    expect(applyPriceRules(p, other, FRI_1830_IST)).toBe(p);
  });

  it("keeps a running product campaign instead of stacking", () => {
    const camp = { ...p, campaignPrice: 70, campaignLabel: "Kampanya" };
    const out = applyPriceRules(camp, ctx({ happyHours: [rule()] }), FRI_1830_IST);
    expect(resolveEffectivePrice(out, FRI_1830_IST)).toBe(70);
    expect(out.campaignLabel).toBe("Kampanya");
  });

  it("picks the biggest discount when windows overlap", () => {
    const out = applyPriceRules(
      p,
      ctx({ happyHours: [rule(), rule({ id: "h2", name: "Big", discountPercent: 35 })] }),
      FRI_1830_IST,
    );
    expect(resolveEffectivePrice(out, FRI_1830_IST)).toBe(65);
    expect(out.campaignLabel).toBe("Big");
  });
});

describe("pickTimeZone", () => {
  it("treats the UTC placeholder as Istanbul", () => {
    expect(pickTimeZone("UTC", "UTC")).toBe("Europe/Istanbul");
    expect(pickTimeZone("UTC", "Europe/Berlin")).toBe("Europe/Berlin");
    expect(pickTimeZone("Asia/Tashkent", "Europe/Berlin")).toBe("Asia/Tashkent");
  });
});
