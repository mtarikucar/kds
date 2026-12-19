import {
  activeStampMultiplier,
  baseStampsForOrder,
  resolveStampCardConfig,
} from "./stamp-card.config";

describe("stamp card config", () => {
  it("falls back to defaults for garbage", () => {
    const c = resolveStampCardConfig({ stampsRequired: "abc", enabled: "yes" });
    expect(c.enabled).toBe(false);
    expect(c.stampsRequired).toBe(5);
    expect(c.rewardLabel).toBe("Bir ürün bizden");
  });

  it("clamps numbers and drops invalid windows", () => {
    const c = resolveStampCardConfig({
      enabled: true,
      stampsRequired: 99,
      bonusWindows: [
        { daysOfWeek: [1, 1, 9], startTime: "14:00", endTime: "17:00", multiplier: 9 },
        { daysOfWeek: [1], startTime: "25:00", endTime: "17:00" },
        { daysOfWeek: [], startTime: "10:00", endTime: "11:00" },
      ],
    });
    expect(c.stampsRequired).toBe(30);
    expect(c.bonusWindows).toEqual([
      { daysOfWeek: [1], startTime: "14:00", endTime: "17:00", multiplier: 5 },
    ]);
  });

  it("one stamp per paid order when no products are chosen", () => {
    const c = resolveStampCardConfig({ enabled: true });
    expect(baseStampsForOrder(c, [{ productId: "a", quantity: 3 }])).toBe(1);
    expect(baseStampsForOrder(c, [])).toBe(0);
  });

  it("counts eligible items by product or category, capped", () => {
    const c = resolveStampCardConfig({
      enabled: true,
      productIds: ["latte"],
      categoryIds: ["coffee"],
      maxStampsPerOrder: 4,
    });
    expect(
      baseStampsForOrder(c, [
        { productId: "latte", quantity: 2 },
        { productId: "mocha", categoryId: "coffee", quantity: 1 },
        { productId: "cake", categoryId: "dessert", quantity: 5 },
        { productId: "latte", quantity: 1, countable: false },
      ]),
    ).toBe(3);
    expect(baseStampsForOrder(c, [{ productId: "latte", quantity: 9 }])).toBe(4);
  });

  it("nothing when disabled", () => {
    expect(
      baseStampsForOrder(resolveStampCardConfig({}), [{ productId: "a", quantity: 1 }]),
    ).toBe(0);
  });

  it("applies the double-stamp window in the business time zone", () => {
    const c = resolveStampCardConfig({
      enabled: true,
      bonusWindows: [{ daysOfWeek: [5], startTime: "14:00", endTime: "17:00", multiplier: 2 }],
    });
    // Friday 2026-12-18 12:30 UTC = 15:30 Istanbul
    expect(activeStampMultiplier(c, new Date("2026-12-18T12:30:00Z"), "Europe/Istanbul")).toBe(2);
    expect(activeStampMultiplier(c, new Date("2026-12-18T16:30:00Z"), "Europe/Istanbul")).toBe(1);
  });
});
