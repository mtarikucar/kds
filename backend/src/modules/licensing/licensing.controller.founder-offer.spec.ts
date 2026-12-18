import { LicensingController } from "./licensing.controller";
import { FOUNDER_COUPON } from "../checkout/coupons";

describe("LicensingController.founderOffer", () => {
  const make = (queryRaw: jest.Mock) =>
    new LicensingController(
      { $queryRaw: queryRaw } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

  afterEach(() => jest.useRealTimers());

  it("returns the coupon's own terms and remaining slots", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2027-01-10T00:00:00Z"));
    const q = jest
      .fn()
      .mockResolvedValue([{ tenantId: "a" }, { tenantId: "b" }]);
    const res = await make(q).founderOffer();
    expect(res.offer).toMatchObject({
      code: FOUNDER_COUPON.code,
      bundleCodes: FOUNDER_COUPON.bundleCodes,
      bundleCents: FOUNDER_COUPON.bundleCents,
      remaining: FOUNDER_COUPON.maxRedemptions - 2,
    });
  });

  it("is null after the end date", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2027-02-01T00:00:00Z"));
    const res = await make(jest.fn()).founderOffer();
    expect(res.offer).toBeNull();
  });

  it("is null when every slot is taken", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2027-01-10T00:00:00Z"));
    const rows = Array.from(
      { length: FOUNDER_COUPON.maxRedemptions },
      (_, i) => ({
        tenantId: `t${i}`,
      }),
    );
    const res = await make(jest.fn().mockResolvedValue(rows)).founderOffer();
    expect(res.offer).toBeNull();
  });
});
