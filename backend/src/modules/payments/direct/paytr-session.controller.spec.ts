import {
  ConflictException,
  GoneException,
  NotFoundException,
} from "@nestjs/common";
import { PaytrSessionController } from "./paytr-session.controller";

/**
 * Public endpoints behind /pay/:id. They must never take card data, must
 * refuse completed/failed/expired sessions clearly, sign the form for the
 * CALLER's IP, and only hand out store_card/utoken when the buyer opted in
 * on a page that offered it.
 */
const ID = "11111111-1111-4111-8111-111111111111";

function session(over: Record<string, unknown> = {}) {
  return {
    id: ID,
    merchantOid: "CK0193abc",
    tenantId: "t-1",
    purpose: "checkout",
    amountCents: 499_000,
    currency: "TRY",
    email: "a@b.com",
    userName: "A",
    userAddress: "B",
    userPhone: "05000000000",
    basketJson: [["Lisans (yıllık)", "4990.00", 1]],
    okUrl: "https://hummytummy.com/admin/license",
    failUrl: "https://hummytummy.com/admin/license?failed=1",
    offerStoreCard: true,
    storeCardChosen: null,
    renewalCents: 695_000,
    renewalChargeAt: new Date("2027-12-14T00:00:00Z"),
    status: "created",
    expiresAt: new Date(Date.now() + 3600_000),
    ...over,
  };
}

function req(ip = "85.105.1.2", body: unknown = {}) {
  return {
    headers: { "cf-connecting-ip": ip },
    socket: {},
    body,
  } as any;
}

describe("PaytrSessionController", () => {
  let sessions: Record<string, jest.Mock>;
  let paytr: { buildDirectForm: jest.Mock; directTestMode: "0" | "1" };
  let billing: { existingUtoken: jest.Mock };
  let ctrl: PaytrSessionController;
  const RESTAURANT_STORE = {
    merchantId: "999",
    merchantKey: "rk",
    merchantSalt: "rs",
    testMode: "1",
    integration: "direct",
  };
  let merchantGateway: { paytrOverride: jest.Mock };

  beforeEach(() => {
    sessions = {
      findById: jest.fn().mockResolvedValue(session()),
      markSubmitted: jest.fn().mockResolvedValue(undefined),
    };
    paytr = {
      directTestMode: "0",
      buildDirectForm: jest.fn((s: any, ip: string) => ({
        action: "https://www.paytr.com/odeme",
        fields: { merchant_oid: s.merchantOid, user_ip: ip, paytr_token: "T" },
      })),
    };
    billing = { existingUtoken: jest.fn().mockResolvedValue("UT-OLD") };
    merchantGateway = {
      paytrOverride: jest.fn().mockResolvedValue(RESTAURANT_STORE),
    };
    ctrl = new PaytrSessionController(
      sessions as any,
      paytr as any,
      billing as any,
      { get: () => "https://hummytummy.com" } as any,
      merchantGateway as any,
    );
  });

  describe("GET sessions/:id", () => {
    it("returns the summary, store-card offer and a form signed for the caller's IP", async () => {
      const out = await ctrl.get(ID, req("85.105.1.2"));
      expect(out).toMatchObject({
        amountCents: 499_000,
        basket: [{ name: "Lisans (yıllık)", price: "4990.00", qty: 1 }],
        storeCard: {
          offered: true,
          renewalCents: 695_000,
          renewalChargeAt: "2027-12-14T00:00:00.000Z",
        },
        testMode: false,
      });
      expect(out.form.action).toBe("https://www.paytr.com/odeme");
      expect(paytr.buildDirectForm).toHaveBeenCalledWith(
        expect.objectContaining({ id: ID }),
        "85.105.1.2",
        "tr",
        null,
      );
      // Licence checkout is signed with the platform store, not a tenant's.
      expect(merchantGateway.paytrOverride).not.toHaveBeenCalled();
      // The utoken is never exposed on the GET.
      expect(JSON.stringify(out)).not.toContain("UT-OLD");
    });

    it("hides the renewal offer when storage is not offered", async () => {
      sessions.findById.mockResolvedValue(
        session({ offerStoreCard: false, purpose: "self_pay" }),
      );
      const out = await ctrl.get(ID, req());
      expect(out.storeCard).toEqual({
        offered: false,
        required: false,
        billingInterval: "annual",
        renewalCents: null,
        renewalChargeAt: null,
      });
      // QR self-pay is signed with the RESTAURANT's own PayTR store.
      expect(paytr.buildDirectForm).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(String),
        "tr",
        RESTAURANT_STORE,
      );
      expect(out.testMode).toBe(true);
    });

    it("refuses a self-pay session whose restaurant account was removed", async () => {
      sessions.findById.mockResolvedValue(
        session({ offerStoreCard: false, purpose: "self_pay" }),
      );
      merchantGateway.paytrOverride.mockResolvedValue(null);
      await expect(ctrl.get(ID, req())).rejects.toMatchObject({
        status: 410,
      });
    });

    it("404 for an unknown session", async () => {
      sessions.findById.mockResolvedValue(null);
      await expect(ctrl.get(ID, req())).rejects.toThrow(NotFoundException);
    });

    it("409 for completed and failed sessions", async () => {
      sessions.findById.mockResolvedValue(session({ status: "completed" }));
      await expect(ctrl.get(ID, req())).rejects.toThrow(ConflictException);
      sessions.findById.mockResolvedValue(session({ status: "failed" }));
      await expect(ctrl.get(ID, req())).rejects.toThrow(ConflictException);
    });

    it("410 for an expired session", async () => {
      sessions.findById.mockResolvedValue(
        session({ expiresAt: new Date(Date.now() - 1000) }),
      );
      await expect(ctrl.get(ID, req())).rejects.toThrow(GoneException);
    });
  });

  describe("POST sessions/:id/submit", () => {
    it("storeCard=true → records the choice + IP, adds store_card=1 and the existing utoken", async () => {
      const out = await ctrl.submit(ID, { storeCard: true }, req("9.9.9.9"));
      expect(sessions.markSubmitted).toHaveBeenCalledWith(ID, true, "9.9.9.9");
      expect(out.form.fields).toMatchObject({
        store_card: "1",
        utoken: "UT-OLD",
        user_ip: "9.9.9.9",
      });
    });

    it("first card: no utoken yet → only store_card=1", async () => {
      billing.existingUtoken.mockResolvedValue(null);
      const out = await ctrl.submit(ID, { storeCard: true }, req());
      expect(out.form.fields.store_card).toBe("1");
      expect(out.form.fields).not.toHaveProperty("utoken");
    });

    it("storeCard=false → no store_card, no utoken", async () => {
      const out = await ctrl.submit(ID, { storeCard: false }, req());
      expect(sessions.markSubmitted).toHaveBeenCalledWith(
        ID,
        false,
        "85.105.1.2",
      );
      expect(out.form.fields).not.toHaveProperty("store_card");
      expect(out.form.fields).not.toHaveProperty("utoken");
      expect(billing.existingUtoken).not.toHaveBeenCalled();
    });

    it("a page that does not offer storage ignores storeCard=true", async () => {
      sessions.findById.mockResolvedValue(session({ offerStoreCard: false }));
      const out = await ctrl.submit(ID, { storeCard: true }, req());
      expect(sessions.markSubmitted).toHaveBeenCalledWith(
        ID,
        false,
        "85.105.1.2",
      );
      expect(out.form.fields).not.toHaveProperty("store_card");
    });

    it("refuses a completed session", async () => {
      sessions.findById.mockResolvedValue(session({ status: "completed" }));
      await expect(ctrl.submit(ID, { storeCard: true }, req())).rejects.toThrow(
        ConflictException,
      );
      expect(sessions.markSubmitted).not.toHaveBeenCalled();
    });
  });

  describe("return/:id/:outcome", () => {
    function res() {
      return { redirect: jest.fn() } as any;
    }
    it("303s ok to the caller's ok URL", async () => {
      const r = res();
      await ctrl.return(ID, "ok", req(), r);
      expect(r.redirect).toHaveBeenCalledWith(
        303,
        "https://hummytummy.com/admin/license",
      );
    });
    it("303s a POSTed fail to the caller's fail URL", async () => {
      const r = res();
      await ctrl.return(
        ID,
        "fail",
        req("1.1.1.1", { fail_message: "Yetersiz bakiye" }),
        r,
      );
      expect(r.redirect).toHaveBeenCalledWith(
        303,
        "https://hummytummy.com/admin/license?failed=1",
      );
    });
    it("unknown/garbage id → home", async () => {
      sessions.findById.mockResolvedValue(null);
      const r = res();
      await ctrl.return("../../etc", "ok", req(), r);
      expect(sessions.findById).not.toHaveBeenCalled();
      expect(r.redirect).toHaveBeenCalledWith(303, "https://hummytummy.com");
    });
  });
});
