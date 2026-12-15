import axios from "axios";
import { BadRequestException } from "@nestjs/common";
import { PaytrAdapter } from "./paytr.adapter";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

/**
 * PaytrAdapter in Direkt API mode (PAYTR_INTEGRATION=direct, the default):
 * hosted payment sessions, card storage (capi/list, capi/delete) and the
 * unattended recurring charge.
 */
function makeConfig(over: Record<string, string | undefined> = {}) {
  const env: Record<string, string | undefined> = {
    PAYTR_MERCHANT_ID: "100001",
    PAYTR_MERCHANT_KEY: "KEY",
    PAYTR_MERCHANT_SALT: "SALT",
    PAYTR_TEST_MODE: "0",
    FRONTEND_URL: "https://hummytummy.com/",
    ...over,
  };
  return { get: (k: string) => env[k] } as any;
}

const baseInput = {
  merchantOid: "CK0193abcdef",
  amount: 4990,
  currency: "TRY",
  email: "buyer@example.com",
  userName: "Buyer",
  userAddress: "Kadıköy",
  userPhone: "+905551112233",
  userBasket: [["Lisans (yıllık)", "4990.00", 1]] as Array<
    [string, string, number]
  >,
  userIp: "85.105.1.2",
  okUrl: "https://hummytummy.com/admin/license",
  failUrl: "https://hummytummy.com/admin/license",
};

describe("PaytrAdapter — Direkt API", () => {
  let sessions: { create: jest.Mock };

  beforeEach(() => {
    jest.resetAllMocks();
    sessions = {
      create: jest.fn().mockImplementation(async (d) => ({
        id: "11111111-1111-4111-8111-111111111111",
        ...d,
      })),
    };
  });

  describe("getIframeToken (direct mode)", () => {
    it("creates a hosted session and returns OUR /pay link — no PayTR call", async () => {
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      const out = await adapter.getIframeToken({
        ...baseInput,
        tenantId: "t-1",
        purpose: "checkout",
        offerStoreCard: true,
        renewalCents: 695_000,
        renewalChargeAt: new Date("2027-12-14T00:00:00Z"),
      });
      expect(mockedAxios.post).not.toHaveBeenCalled();
      expect(out.paymentLink).toBe(
        "https://hummytummy.com/pay/11111111-1111-4111-8111-111111111111",
      );
      expect(out.token).toBe("11111111-1111-4111-8111-111111111111");
      expect(out.amount).toBe("499000");
      const created = sessions.create.mock.calls[0][0];
      expect(created).toMatchObject({
        merchantOid: "CK0193abcdef",
        tenantId: "t-1",
        purpose: "checkout",
        amountCents: 499_000,
        offerStoreCard: true,
        renewalCents: 695_000,
      });
    });

    it("defaults: self-pay purpose from the SP prefix, no store-card offer", async () => {
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      await adapter.getIframeToken({ ...baseInput, merchantOid: "SPabc123" });
      expect(sessions.create.mock.calls[0][0]).toMatchObject({
        purpose: "self_pay",
        offerStoreCard: false,
        tenantId: null,
      });
    });

    it("refuses a non-alphanumeric merchant_oid before creating anything", async () => {
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      await expect(
        adapter.getIframeToken({ ...baseInput, merchantOid: "CK-0193-abc" }),
      ).rejects.toThrow(BadRequestException);
      expect(sessions.create).not.toHaveBeenCalled();
    });

    it("PAYTR_INTEGRATION=iframe keeps the old get-token flow", async () => {
      mockedAxios.post.mockResolvedValue({
        data: { status: "success", token: "IFRAME-TOK" },
      });
      const adapter = new PaytrAdapter(
        makeConfig({ PAYTR_INTEGRATION: "iframe" }),
        sessions as any,
      );
      const out = await adapter.getIframeToken(baseInput);
      expect(sessions.create).not.toHaveBeenCalled();
      expect(mockedAxios.post.mock.calls[0][0]).toBe(
        "https://www.paytr.com/odeme/api/get-token",
      );
      expect(out.paymentLink).toBe(
        "https://www.paytr.com/odeme/guvenli/IFRAME-TOK",
      );
    });
  });

  describe("buildDirectForm", () => {
    it("signs for the given IP and points ok/fail at the backend redirector", () => {
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      const form = adapter.buildDirectForm(
        {
          id: "sess-1",
          merchantOid: "CK1",
          amountCents: 12_345,
          email: "a@b.com",
          userName: "A",
          userAddress: "B",
          userPhone: "05000000000",
          basketJson: [["X", "123.45", 1]],
        },
        "1.2.3.4",
      );
      expect(form.action).toBe("https://www.paytr.com/odeme");
      expect(form.fields).toMatchObject({
        user_ip: "1.2.3.4",
        payment_amount: "123.45",
        test_mode: "0",
        non_3d: "0",
        merchant_ok_url:
          "https://hummytummy.com/api/v1/payments/paytr/return/sess-1/ok",
        merchant_fail_url:
          "https://hummytummy.com/api/v1/payments/paytr/return/sess-1/fail",
      });
      expect(form.fields.paytr_token).toEqual(expect.any(String));
    });
  });

  describe("listCards / deleteCard", () => {
    it("lists cards via capi/list with the utoken hash", async () => {
      mockedAxios.post.mockResolvedValue({
        data: [{ ctoken: "c1", last_4: "4242", require_cvv: "0" }],
      });
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      const cards = await adapter.listCards("UT");
      expect(cards[0]).toMatchObject({ ctoken: "c1", last4: "4242" });
      const [url, body] = mockedAxios.post.mock.calls[0];
      expect(url).toBe("https://www.paytr.com/odeme/capi/list");
      const params = new URLSearchParams(body as string);
      expect(params.get("utoken")).toBe("UT");
      expect(params.get("paytr_token")).toEqual(expect.any(String));
    });

    it("deleteCard never throws", async () => {
      mockedAxios.post.mockRejectedValue(new Error("ECONNRESET"));
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      await expect(adapter.deleteCard("UT", "CT")).resolves.toEqual({
        status: "failed",
        reason: "paytr_unreachable",
      });
    });

    it("deleteCard success", async () => {
      mockedAxios.post.mockResolvedValue({ data: { status: "success" } });
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      await expect(adapter.deleteCard("UT", "CT")).resolves.toEqual({
        status: "success",
      });
      expect(mockedAxios.post.mock.calls[0][0]).toBe(
        "https://www.paytr.com/odeme/capi/delete",
      );
    });
  });

  describe("chargeStoredCard", () => {
    const chargeInput = {
      merchantOid: "CK0193abcdef",
      amountCents: 695_000,
      utoken: "UT",
      ctoken: "CT",
      email: "owner@example.com",
      userName: "Owner",
      userAddress: "Restoran",
      userPhone: "05551112233",
      userIp: "85.105.1.2",
      basket: [["Lisans (yıllık)", "6950.00", 1]] as Array<
        [string, string, number]
      >,
      okUrl: "https://hummytummy.com/admin/license",
      failUrl: "https://hummytummy.com/admin/license",
    };

    it("posts a recurring non-3D charge with utoken/ctoken (no card data)", async () => {
      mockedAxios.post.mockResolvedValue({ data: { status: "success" } });
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      const out = await adapter.chargeStoredCard(chargeInput);
      expect(out.status).toBe("success");
      const [url, body] = mockedAxios.post.mock.calls[0];
      expect(url).toBe("https://www.paytr.com/odeme");
      const p = new URLSearchParams(body as string);
      expect(p.get("recurring_payment")).toBe("1");
      expect(p.get("non_3d")).toBe("1");
      expect(p.get("utoken")).toBe("UT");
      expect(p.get("ctoken")).toBe("CT");
      expect(p.get("payment_amount")).toBe("6950.00");
      expect(p.get("installment_count")).toBe("0");
      expect(p.get("card_number")).toBeNull();
      expect(p.get("cvv")).toBeNull();
    });

    it("maps failed with the reason and try_again", async () => {
      mockedAxios.post.mockResolvedValue({
        data: { status: "failed", msg: "Yetersiz bakiye", try_again: "1" },
      });
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      await expect(
        adapter.chargeStoredCard(chargeInput),
      ).resolves.toMatchObject({
        status: "failed",
        reason: "Yetersiz bakiye",
        tryAgain: true,
      });
    });

    it("maps wait_callback", async () => {
      mockedAxios.post.mockResolvedValue({
        data: JSON.stringify({ status: "wait_callback" }),
      });
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      await expect(
        adapter.chargeStoredCard(chargeInput),
      ).resolves.toMatchObject({ status: "wait_callback" });
    });

    it("a network error is UNKNOWN, not failed (the card may be charged)", async () => {
      mockedAxios.post.mockRejectedValue(new Error("timeout of 30000ms"));
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      await expect(
        adapter.chargeStoredCard(chargeInput),
      ).resolves.toMatchObject({ status: "unknown" });
    });

    it("a garbage response is UNKNOWN", async () => {
      mockedAxios.post.mockResolvedValue({ data: "<html>err</html>" });
      const adapter = new PaytrAdapter(makeConfig(), sessions as any);
      await expect(
        adapter.chargeStoredCard(chargeInput),
      ).resolves.toMatchObject({ status: "unknown" });
    });

    it("fake adapter: deterministic, overridable, no HTTP", async () => {
      const adapter = new PaytrAdapter(
        makeConfig({
          PAYTR_USE_FAKE_ADAPTER: "true",
          PAYTR_FAKE_RECURRING_STATUS: "failed",
        }),
        sessions as any,
      );
      await expect(
        adapter.chargeStoredCard(chargeInput),
      ).resolves.toMatchObject({ status: "failed" });
      expect(mockedAxios.post).not.toHaveBeenCalled();
      expect((await adapter.listCards("UT-123456"))[0].ctoken).toBe(
        "fake-ctoken-123456",
      );
    });
  });

  it("refuses to boot with the fake adapter in production", () => {
    expect(
      () =>
        new PaytrAdapter(
          makeConfig({
            NODE_ENV: "production",
            PAYTR_USE_FAKE_ADAPTER: "true",
          }),
        ),
    ).toThrow(/forbidden in production/);
  });
});
