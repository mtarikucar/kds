import { PaytrWebhookController } from "./paytr-webhook.controller";
import { computeCallbackHash } from "./paytr-hash.util";

/**
 * Spec for the PayTR webhook controller — the security/dispatch boundary:
 *  - missing creds → "FAIL" (no settlement)
 *  - bad hash → "FAIL" (no settlement)
 *  - valid hash dispatches by merchant_oid prefix: SP→self-pay, CK-→checkout,
 *    default→subscription settlement
 *  - success vs failure branch within each
 *  - CK- settlement errors are swallowed (still returns "OK")
 */
const KEY = "merchant-key";
const SALT = "merchant-salt";

function makeConfig(
  creds: { key?: string | undefined; salt?: string | undefined } = {},
) {
  const map: Record<string, string | undefined> = {
    PAYTR_MERCHANT_KEY: "key" in creds ? creds.key : KEY,
    PAYTR_MERCHANT_SALT: "salt" in creds ? creds.salt : SALT,
  };
  return { get: (k: string) => map[k] } as any;
}

function signedBody(over: Record<string, string>): Record<string, string> {
  const merchantOid = over.merchant_oid ?? "OID1";
  const status = over.status ?? "success";
  const totalAmount = over.total_amount ?? "1000";
  const hash = computeCallbackHash({
    merchantOid,
    merchantSalt: SALT,
    status,
    totalAmount,
    merchantKey: KEY,
  });
  return {
    merchant_oid: merchantOid,
    status,
    total_amount: totalAmount,
    hash,
    ...over,
  };
}

describe("PaytrWebhookController", () => {
  let selfPay: Record<string, jest.Mock>;
  let settlement: Record<string, jest.Mock>;
  let checkoutSettlement: Record<string, jest.Mock>;

  function make(config = makeConfig()) {
    selfPay = {
      handleWebhookSuccess: jest.fn().mockResolvedValue(undefined),
      handleWebhookFailure: jest.fn().mockResolvedValue(undefined),
    };
    settlement = { settlePayment: jest.fn().mockResolvedValue(undefined) };
    checkoutSettlement = {
      handleSuccess: jest.fn().mockResolvedValue(undefined),
      handleFailure: jest.fn().mockResolvedValue(undefined),
    };
    return new PaytrWebhookController(
      config,
      selfPay as any,
      checkoutSettlement as any,
    );
  }

  it("returns FAIL and does not settle when merchant creds are missing", async () => {
    const ctrl = make(makeConfig({ key: undefined, salt: undefined }));
    const res = await ctrl.handle(signedBody({ merchant_oid: "OID1" }));
    expect(res).toBe("FAIL");
    expect(settlement.settlePayment).not.toHaveBeenCalled();
  });

  it("returns FAIL on a bad hash", async () => {
    const ctrl = make();
    const res = await ctrl.handle({
      merchant_oid: "OID1",
      status: "success",
      total_amount: "1000",
      hash: "definitely-wrong",
    });
    expect(res).toBe("FAIL");
    expect(settlement.settlePayment).not.toHaveBeenCalled();
  });

  it("dispatches an SP success to self-pay and returns OK", async () => {
    const ctrl = make();
    const res = await ctrl.handle(
      signedBody({
        merchant_oid: "SP123",
        status: "success",
        payment_type: "card",
      }),
    );
    expect(res).toBe("OK");
    expect(selfPay.handleWebhookSuccess).toHaveBeenCalledWith("SP123", "card");
    expect(selfPay.handleWebhookFailure).not.toHaveBeenCalled();
  });

  it("dispatches an SP failure with the failure message", async () => {
    const ctrl = make();
    await ctrl.handle(
      signedBody({
        merchant_oid: "SP123",
        status: "failed",
        failed_reason_msg: "declined",
      }),
    );
    expect(selfPay.handleWebhookFailure).toHaveBeenCalledWith(
      "SP123",
      "declined",
    );
  });

  it("swallows an SP settlement error but still returns OK", async () => {
    const ctrl = make();
    selfPay.handleWebhookSuccess.mockRejectedValueOnce(new Error("db blew up"));
    const res = await ctrl.handle(
      signedBody({ merchant_oid: "SP123", status: "success" }),
    );
    expect(res).toBe("OK");
  });

  it("dispatches a CK- success to checkout settlement", async () => {
    const ctrl = make();
    const res = await ctrl.handle(
      signedBody({
        merchant_oid: "CK-9",
        status: "success",
        payment_type: "card",
      }),
    );
    expect(res).toBe("OK");
    expect(checkoutSettlement.handleSuccess).toHaveBeenCalledWith(
      "CK-9",
      "card",
    );
  });

  it("swallows a CK- settlement error but still returns OK", async () => {
    const ctrl = make();
    checkoutSettlement.handleSuccess.mockRejectedValueOnce(
      new Error("provision blew up"),
    );
    const res = await ctrl.handle(
      signedBody({ merchant_oid: "CK-9", status: "success" }),
    );
    expect(res).toBe("OK");
  });

  it("dispatches a new alphanumeric CK<hex> ref to checkout settlement", async () => {
    const ctrl = make();
    await ctrl.handle(
      signedBody({ merchant_oid: "CK0193abcdef0123", status: "success" }),
    );
    expect(checkoutSettlement.handleSuccess).toHaveBeenCalledWith(
      "CK0193abcdef0123",
      undefined,
    );
  });

  it("dispatches a CK failure with the reason", async () => {
    const ctrl = make();
    await ctrl.handle(
      signedBody({
        merchant_oid: "CK0193",
        status: "failed",
        failed_reason_msg: "Yetersiz bakiye",
      }),
    );
    expect(checkoutSettlement.handleFailure).toHaveBeenCalledWith(
      "CK0193",
      "Yetersiz bakiye",
    );
  });

  describe("Direkt API: sessions, stored cards, test mode", () => {
    let sessions: Record<string, jest.Mock>;
    let billing: Record<string, jest.Mock>;

    function makeFull(testMode: string | undefined = "0") {
      const map: Record<string, string | undefined> = {
        PAYTR_MERCHANT_KEY: KEY,
        PAYTR_MERCHANT_SALT: SALT,
        PAYTR_TEST_MODE: testMode,
      };
      const ctrl = make({ get: (k: string) => map[k] } as any);
      sessions = {
        markOutcome: jest.fn().mockResolvedValue(undefined),
        saveUtoken: jest.fn().mockResolvedValue(true),
      };
      billing = {
        saveCardFromNotification: jest.fn().mockResolvedValue("saved"),
      };
      return new PaytrWebhookController(
        (ctrl as any).config,
        selfPay as any,
        checkoutSettlement as any,
        sessions as any,
        billing as any,
      );
    }

    it("a live success with a utoken settles, marks the session and saves the card", async () => {
      const ctrl = makeFull("0");
      const res = await ctrl.handle(
        signedBody({
          merchant_oid: "CK0193",
          status: "success",
          test_mode: "0",
          utoken: "UT-NEW",
          ctoken: "CT-NEW",
        }),
      );
      expect(res).toBe("OK");
      expect(checkoutSettlement.handleSuccess).toHaveBeenCalledWith(
        "CK0193",
        undefined,
      );
      expect(sessions.markOutcome).toHaveBeenCalledWith("CK0193", "completed");
      expect(billing.saveCardFromNotification).toHaveBeenCalledWith({
        merchantOid: "CK0193",
        utoken: "UT-NEW",
        ctoken: "CT-NEW",
      });
    });

    it("no utoken → no card save; ctoken absent is passed as null", async () => {
      const ctrl = makeFull("0");
      await ctrl.handle(
        signedBody({ merchant_oid: "CK0193", status: "success" }),
      );
      expect(billing.saveCardFromNotification).not.toHaveBeenCalled();
      await ctrl.handle(
        signedBody({ merchant_oid: "CK0194", status: "success", utoken: "U" }),
      );
      expect(billing.saveCardFromNotification).toHaveBeenCalledWith({
        merchantOid: "CK0194",
        utoken: "U",
        ctoken: null,
      });
    });

    it("a failed payment never saves a card and marks the session failed", async () => {
      const ctrl = makeFull("0");
      await ctrl.handle(
        signedBody({ merchant_oid: "CK0193", status: "failed", utoken: "U" }),
      );
      expect(billing.saveCardFromNotification).not.toHaveBeenCalled();
      expect(sessions.markOutcome).toHaveBeenCalledWith("CK0193", "failed");
    });

    it("card-saving errors never break the OK reply", async () => {
      const ctrl = makeFull("0");
      billing.saveCardFromNotification.mockRejectedValue(new Error("boom"));
      const res = await ctrl.handle(
        signedBody({ merchant_oid: "CK0193", status: "success", utoken: "U" }),
      );
      expect(res).toBe("OK");
    });

    it("self-pay never stores a card even if a utoken appears", async () => {
      const ctrl = makeFull("0");
      await ctrl.handle(
        signedBody({ merchant_oid: "SP1", status: "success", utoken: "U" }),
      );
      expect(selfPay.handleWebhookSuccess).toHaveBeenCalled();
      expect(billing.saveCardFromNotification).not.toHaveBeenCalled();
    });

    it("TEST-mode notification on a LIVE deployment: settles nothing, keeps the utoken on the session", async () => {
      const ctrl = makeFull("0");
      const res = await ctrl.handle(
        signedBody({
          merchant_oid: "CK0193",
          status: "success",
          test_mode: "1",
          utoken: "UT-TEST",
        }),
      );
      expect(res).toBe("OK");
      expect(checkoutSettlement.handleSuccess).not.toHaveBeenCalled();
      expect(billing.saveCardFromNotification).not.toHaveBeenCalled();
      expect(sessions.markOutcome).not.toHaveBeenCalled();
      expect(sessions.saveUtoken).toHaveBeenCalledWith("CK0193", "UT-TEST");
    });

    it("TEST-mode notification on a TEST deployment settles normally", async () => {
      const ctrl = makeFull("1");
      await ctrl.handle(
        signedBody({
          merchant_oid: "CK0193",
          status: "success",
          test_mode: "1",
        }),
      );
      expect(checkoutSettlement.handleSuccess).toHaveBeenCalled();
    });

    it("TEST-mode self-pay on a LIVE deployment is not settled either", async () => {
      const ctrl = makeFull("false");
      await ctrl.handle(
        signedBody({ merchant_oid: "SP1", status: "success", test_mode: "1" }),
      );
      expect(selfPay.handleWebhookSuccess).not.toHaveBeenCalled();
    });

    it("logs field NAMES, never values", async () => {
      const ctrl = makeFull("0");
      const logSpy = jest
        .spyOn((ctrl as any).logger, "log")
        .mockImplementation(() => undefined);
      await ctrl.handle(
        signedBody({
          merchant_oid: "CK0193",
          status: "success",
          utoken: "SECRET-UTOKEN-VALUE",
        }),
      );
      const logged = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
      expect(logged).toContain("utoken");
      expect(logged).not.toContain("SECRET-UTOKEN-VALUE");
    });
  });
});
