import { DEFAULT_WHEEL, pickSlice, resolveWheelConfig } from "./wheel.config";

describe("wheel config", () => {
  it("uses the default slices when fewer than two usable ones", () => {
    expect(resolveWheelConfig({ slices: [{ label: "x", weight: 10 }] }).slices).toEqual(DEFAULT_WHEEL.slices);
    expect(resolveWheelConfig({ slices: [{ label: "a", weight: 0 }, { label: "b", weight: 0 }] }).slices).toEqual(
      DEFAULT_WHEEL.slices,
    );
  });

  it("clamps numbers and trims labels", () => {
    const c = resolveWheelConfig({
      enabled: true,
      cooldownDays: 0,
      validDays: 500,
      slices: [
        { label: "  Çay   bizden ", weight: 150, win: true },
        { label: "Tekrar dene", weight: 50, win: false },
      ],
    });
    expect(c).toMatchObject({ enabled: true, cooldownDays: 1, validDays: 90 });
    expect(c.slices[0]).toEqual({ label: "Çay bizden", weight: 100, win: true });
  });

  it("picks by weight", () => {
    const slices = [
      { label: "a", weight: 10, win: true },
      { label: "b", weight: 0, win: true },
      { label: "c", weight: 30, win: false },
    ];
    expect(pickSlice(slices, 0)).toBe(0);
    expect(pickSlice(slices, 0.249)).toBe(0);
    expect(pickSlice(slices, 0.25)).toBe(2);
    expect(pickSlice(slices, 0.999)).toBe(2);
  });
});
