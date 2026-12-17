import { PaytrWebhookController } from "./paytr-webhook.controller";
import { computeCallbackHash } from "./paytr-hash.util";

/**
 * The restaurant's OWN PayTR store posts QR self-pay notifications to
 * /webhooks/paytr/merchant/:tenantId. They are signed with the restaurant's
 * key/salt (never the platform's) and may only settle that tenant's SP
 * intents.
 */
const TENANT = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";
const R_KEY = "restaurant-key";
const R_SALT = "restaurant-salt";

function signed(
  over: Record<string, string> = {},
  key = R_KEY,
  salt = R_SALT,
): Record<string, string> {
  const merchant_oid = over.merchant_oid ?? "SPabc";
  const status = over.status ?? "success";
  const total_amount = over.total_amount ?? "2500";
  return {
    merchant_oid,
    status,
    total_amount,
    hash: computeCallbackHash({
      merchantOid: merchant_oid,
      merchantSalt: salt,
      status,
      totalAmount: total_amount,
      merchantKey: key,
    }),
    ...over,
  };
}

describe("PaytrWebhookController — restaurant store notifications", () => {
  let selfPay: Record<string, jest.Mock>;
  let gateway: { paytrOverride: jest.Mock };
  let prisma: any;
  let sessions: { markOutcome: jest.Mock };

  function make() {
    selfPay = {
      handleWebhookSuccess: jest.fn().mockResolvedValue(undefined),
      handleWebhookFailure: jest.fn().mockResolvedValue(undefined),
    };
    gateway = {
      paytrOverride: jest.fn().mockResolvedValue({
        merchantId: "999",
        merchantKey: R_KEY,
        merchantSalt: R_SALT,
        testMode: "0",
        integration: "iframe",
      }),
    };
    prisma = {
      pendingSelfPayment: {
        findUnique: jest.fn().mockResolvedValue({ tenantId: TENANT }),
      },
    };
    sessions = { markOutcome: jest.fn().mockResolvedValue(undefined) };
    return new PaytrWebhookController(
      { get: () => undefined } as any,
      selfPay as any,
      {} as any,
      sessions as any,
      undefined,
      gateway as any,
      prisma,
    );
  }

  it("settles a self-pay intent signed with the restaurant's key/salt", async () => {
    const ctrl = make();
    await expect(ctrl.handleMerchant(TENANT, signed())).resolves.toBe("OK");
    expect(gateway.paytrOverride).toHaveBeenCalledWith(TENANT);
    expect(selfPay.handleWebhookSuccess).toHaveBeenCalledWith(
      "SPabc",
      undefined,
    );
  });

  it("FAILs a callback signed with any other key (e.g. the platform's)", async () => {
    const ctrl = make();
    const res = await ctrl.handleMerchant(
      TENANT,
      signed({}, "platform-key", "platform-salt"),
    );
    expect(res).toBe("FAIL");
    expect(selfPay.handleWebhookSuccess).not.toHaveBeenCalled();
  });

  it("FAILs (so PayTR retries) when the tenant has no PayTR account connected", async () => {
    const ctrl = make();
    gateway.paytrOverride.mockResolvedValue(null);
    expect(await ctrl.handleMerchant(TENANT, signed())).toBe("FAIL");
  });

  it("never settles another tenant's intent", async () => {
    const ctrl = make();
    prisma.pendingSelfPayment.findUnique.mockResolvedValue({ tenantId: OTHER });
    expect(await ctrl.handleMerchant(TENANT, signed())).toBe("OK");
    expect(selfPay.handleWebhookSuccess).not.toHaveBeenCalled();
  });

  it("ignores non-self-pay orders of the restaurant's own store", async () => {
    const ctrl = make();
    expect(
      await ctrl.handleMerchant(TENANT, signed({ merchant_oid: "WEB123" })),
    ).toBe("OK");
    expect(selfPay.handleWebhookSuccess).not.toHaveBeenCalled();
  });

  it("does not settle a test-mode notification on a live account", async () => {
    const ctrl = make();
    expect(await ctrl.handleMerchant(TENANT, signed({ test_mode: "1" }))).toBe(
      "OK",
    );
    expect(selfPay.handleWebhookSuccess).not.toHaveBeenCalled();
  });

  it("routes a failed payment to the failure path", async () => {
    const ctrl = make();
    await ctrl.handleMerchant(
      TENANT,
      signed({ status: "failed", failed_reason_msg: "Yetersiz bakiye" }),
    );
    expect(selfPay.handleWebhookFailure).toHaveBeenCalledWith(
      "SPabc",
      "Yetersiz bakiye",
    );
  });
});
