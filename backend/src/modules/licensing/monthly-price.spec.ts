import {
  cyclePriceCents,
  deriveMonthlyPriceCents,
  effectiveMonthlyPriceCents,
  yearlySavingCents,
} from "./monthly-price";

describe("monthly price", () => {
  it.each([
    [490_000, 49_000], // licence 4.900 → 490
    [249_900, 25_000], // 2.499 → 249,90 → 250
    [129_000, 13_000], // 1.290 → 129 → 130
    [99_000, 10_000], // 990 → 99 → 100
    [390_000, 39_000], // 3.900 → 390
    [245_000, 25_000], // exactly 245 → half up → 250
    [244_900, 24_000], // 244,90 → 240
  ])("derives %i/yr → %i/mo (yearly/12×1.2, nearest 10 TL)", (yearly, monthly) => {
    expect(deriveMonthlyPriceCents(yearly)).toBe(monthly);
  });

  it("never rounds a priced product down to zero", () => {
    expect(deriveMonthlyPriceCents(3_000)).toBe(1_000);
    expect(deriveMonthlyPriceCents(0)).toBe(0);
  });

  it("uses the operator's override when set", () => {
    expect(
      effectiveMonthlyPriceCents({
        billing: "annual",
        priceCents: 490_000,
        monthlyPriceCents: 45_000,
      }),
    ).toBe(45_000);
    expect(
      effectiveMonthlyPriceCents({
        billing: "annual",
        priceCents: 490_000,
        monthlyPriceCents: null,
      }),
    ).toBe(49_000);
  });

  it("one-time products have no monthly price", () => {
    expect(
      effectiveMonthlyPriceCents({
        billing: "oneTime",
        priceCents: 50_000,
        monthlyPriceCents: 1_000,
      }),
    ).toBeNull();
    expect(
      cyclePriceCents({ billing: "oneTime", priceCents: 50_000 }, "annual"),
    ).toBeNull();
  });

  it("cyclePriceCents picks the price for the interval", () => {
    const row = { billing: "annual", priceCents: 490_000 };
    expect(cyclePriceCents(row, "annual")).toBe(490_000);
    expect(cyclePriceCents(row, "monthly")).toBe(49_000);
  });

  it("yearly saving = 12 × monthly − yearly", () => {
    expect(yearlySavingCents({ billing: "annual", priceCents: 490_000 })).toBe(
      98_000,
    );
    expect(yearlySavingCents({ billing: "oneTime", priceCents: 490_000 })).toBe(
      0,
    );
  });
});
