import { evaluatePurchasability } from "./addon-purchasability.rules";
import {
  PREORDER_ADDON_CODES,
  preorderExemptCoupon,
} from "../marketplace/preorder.const";
import { FOUNDER_COUPON } from "./coupons";
import { EntitlementSet } from "../entitlements/entitlement.types";

const licensed = {
  features: { "feature.license": true },
  limits: {},
  integrations: {},
  computedAt: "2026-01-01T00:00:00.000Z",
} as unknown as EntitlementSet;

function facts(code: string, extra: Record<string, unknown> = {}) {
  return {
    addOn: {
      code,
      name: code,
      kind: "integration",
      grants: { [`integration.${code}`]: ["x"] },
      requiresLicense: true,
      maxQuantity: null,
    },
    entitlements: licensed,
    ownedQuantity: 0,
    isOwned: false,
    quantity: 1,
    ...extra,
  };
}

describe("pre-order products (listed, not deliverable yet)", () => {
  it.each([...PREORDER_ADDON_CODES])(
    "%s cannot be bought on its own",
    (code) => {
      expect(evaluatePurchasability(facts(code))?.code).toBe(
        "ADDON_PREORDER_ONLY",
      );
    },
  );

  it("a renewal of something already held is never blocked", () => {
    expect(
      evaluatePurchasability(
        facts("fiscal_hugin", { isRenewal: true, isOwned: true }),
      ),
    ).toBeNull();
  });

  it("the founder bundle carries no pre-order product", () => {
    for (const code of FOUNDER_COUPON.bundleCodes) {
      expect(PREORDER_ADDON_CODES.has(code)).toBe(false);
      expect(preorderExemptCoupon(code)).toBeNull();
    }
  });

  it("no coupon exempts a pre-order product outside its bundle", () => {
    expect(preorderExemptCoupon("fiscal_hugin")).toBeNull();
    expect(preorderExemptCoupon("onsite_install_full")).toBeNull();
    expect(preorderExemptCoupon("sms_integration")).toBeNull();
  });

  it("ordinary products are unaffected", () => {
    expect(evaluatePurchasability(facts("sms_integration"))).toBeNull();
  });
});
