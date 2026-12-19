import { applyChannelMarkup } from "./channel-price";

describe("applyChannelMarkup", () => {
  it("keeps the own price when markup is 0 or missing", () => {
    expect(applyChannelMarkup(100, 0)).toBe(100);
    expect(applyChannelMarkup(100, undefined)).toBe(100);
    expect(applyChannelMarkup(100, -5)).toBe(100);
  });

  it("adds the percentage and rounds up to the next 0.50", () => {
    expect(applyChannelMarkup(100, 10)).toBe(110);
    expect(applyChannelMarkup(95, 15)).toBe(109.5); // 109.25 -> 109.50
    expect(applyChannelMarkup(42.9, 20)).toBe(51.5); // 51.48 -> 51.50
  });

  it("caps the markup at 100%", () => {
    expect(applyChannelMarkup(50, 250)).toBe(100);
  });

  it("leaves free items free", () => {
    expect(applyChannelMarkup(0, 20)).toBe(0);
  });
});
