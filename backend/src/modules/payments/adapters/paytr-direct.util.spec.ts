import {
  buildCapiDeleteToken,
  buildCapiListToken,
  buildDirectBasketJson,
  buildDirectFormFields,
  buildDirectPaymentToken,
  formatPaytrAmount,
  isValidMerchantOid,
  normalizeTestMode,
  notificationFieldNames,
  parseCapiCards,
  resolveIntegration,
  sanitizePaytrEmail,
  toAscii,
} from "./paytr-direct.util";

/**
 * PayTR Direkt API primitives. The expected hashes below were computed
 * independently (Python hmac/hashlib/base64) from the formulas on
 * dev.paytr.com, so a drift in the concatenation order fails here.
 */
const CREDS = { merchantKey: "KEY123", merchantSalt: "SALT456" };

describe("PayTR Direkt API primitives", () => {
  describe("buildDirectPaymentToken", () => {
    it("matches the documented HMAC over merchant_id..non_3d + salt", () => {
      expect(
        buildDirectPaymentToken(
          {
            merchantId: "100001",
            userIp: "85.105.1.2",
            merchantOid: "CK0193abc",
            email: "buyer@example.com",
            paymentAmount: "4990.00",
            paymentType: "card",
            installmentCount: "0",
            currency: "TL",
            testMode: "1",
            non3d: "0",
          },
          CREDS,
        ),
      ).toBe("qIUxWtjbp07icKU2+HWpO+vEavWsXCI5pBOGqvaTa6Q=");
    });
  });

  describe("card storage API tokens", () => {
    it("capi/list = HMAC(utoken + salt)", () => {
      expect(buildCapiListToken("UTOK", CREDS)).toBe(
        "MTNPFKWJ8geiZZVtv6PGZ2JVd8HlG52LiCn20ZkNiYc=",
      );
    });
    it("capi/delete = HMAC(ctoken + utoken + salt)", () => {
      expect(buildCapiDeleteToken("CTOK", "UTOK", CREDS)).toBe(
        "ONGFcpjcmCccHYCbpHADdsHZa+fYFZcTkIXjB4r/VcE=",
      );
    });
  });

  describe("formatPaytrAmount", () => {
    it("formats kuruş as a major-unit decimal string with a dot", () => {
      expect(formatPaytrAmount(499_000)).toBe("4990.00");
      expect(formatPaytrAmount(695_050)).toBe("6950.50");
      expect(formatPaytrAmount(5)).toBe("0.05");
      expect(formatPaytrAmount(0)).toBe("0.00");
    });
    it("refuses negative and fractional cents", () => {
      expect(() => formatPaytrAmount(-1)).toThrow();
      expect(() => formatPaytrAmount(1.5)).toThrow();
    });
  });

  describe("email transliteration", () => {
    it("maps Turkish letters to ASCII and drops whitespace", () => {
      expect(sanitizePaytrEmail("Şükrü.Çağlı@örnek.com")).toBe(
        "Sukru.Cagli@ornek.com",
      );
      expect(sanitizePaytrEmail(" ılık @x.com")).toBe("ilik@x.com");
    });
    it("caps at 100 characters", () => {
      expect(sanitizePaytrEmail("a".repeat(150) + "@x.com")).toHaveLength(100);
    });
    it("toAscii drops other non-ASCII characters", () => {
      expect(toAscii("İstanbul ☕ café")).toBe("Istanbul  cafe");
    });
  });

  describe("buildDirectBasketJson", () => {
    it("is a PLAIN JSON string (not base64) of [name, price, qty]", () => {
      const json = buildDirectBasketJson([
        ["Lisans (yıllık)", "4990.00", 1],
        ["Kurye\nmodülü", "12.34", 2],
      ]);
      expect(JSON.parse(json)).toEqual([
        ["Lisans (yıllık)", "4990.00", 1],
        ["Kurye modülü", "12.34", 2],
      ]);
    });
  });

  describe("isValidMerchantOid", () => {
    it("accepts alphanumeric up to 64", () => {
      expect(isValidMerchantOid("CK0193abcdef")).toBe(true);
      expect(isValidMerchantOid("SPabc123")).toBe(true);
      expect(isValidMerchantOid("A".repeat(64))).toBe(true);
    });
    it("rejects dashes (legacy CK- refs), spaces and >64", () => {
      expect(isValidMerchantOid("CK-0193-abc")).toBe(false);
      expect(isValidMerchantOid("CK 1")).toBe(false);
      expect(isValidMerchantOid("A".repeat(65))).toBe(false);
      expect(isValidMerchantOid("")).toBe(false);
    });
  });

  describe("normalizeTestMode / resolveIntegration", () => {
    it("treats 1/true as test, 0/false as live, unset as test", () => {
      expect(normalizeTestMode("1")).toBe("1");
      expect(normalizeTestMode("true")).toBe("1");
      expect(normalizeTestMode("0")).toBe("0");
      expect(normalizeTestMode("false")).toBe("0");
      expect(normalizeTestMode(undefined)).toBe("1");
    });
    it("defaults to direct", () => {
      expect(resolveIntegration(undefined)).toBe("direct");
      expect(resolveIntegration("direct")).toBe("direct");
      expect(resolveIntegration("IFRAME")).toBe("iframe");
      expect(resolveIntegration("bogus")).toBe("direct");
    });
  });

  describe("buildDirectFormFields", () => {
    const input = {
      merchantId: "100001",
      merchantOid: "CK0193abc",
      userIp: "85.105.1.2",
      email: "Büyer@example.com",
      amountCents: 499_000,
      userName: "Ayşe Yılmaz",
      userAddress: "Kadıköy",
      userPhone: "+905551112233",
      basket: [["Lisans", "4990.00", 1]] as Array<[string, string, number]>,
      okUrl: "https://hummytummy.com/api/v1/payments/paytr/return/s/ok",
      failUrl: "https://hummytummy.com/api/v1/payments/paytr/return/s/fail",
      testMode: "1" as const,
      non3d: "0" as const,
    };

    it("carries every hidden Direkt API field, signed, without card data", () => {
      const f = buildDirectFormFields(input, CREDS);
      expect(f).toMatchObject({
        merchant_id: "100001",
        user_ip: "85.105.1.2",
        merchant_oid: "CK0193abc",
        email: "Buyer@example.com",
        payment_type: "card",
        payment_amount: "4990.00",
        installment_count: "0",
        currency: "TL",
        test_mode: "1",
        non_3d: "0",
        client_lang: "tr",
        user_name: "Ayşe Yılmaz",
        debug_on: "1",
      });
      expect(JSON.parse(f.user_basket)).toEqual([["Lisans", "4990.00", 1]]);
      // The token is computed over the SANITISED email.
      expect(f.paytr_token).toBe(
        buildDirectPaymentToken(
          {
            merchantId: "100001",
            userIp: "85.105.1.2",
            merchantOid: "CK0193abc",
            email: "Buyer@example.com",
            paymentAmount: "4990.00",
            paymentType: "card",
            installmentCount: "0",
            currency: "TL",
            testMode: "1",
            non3d: "0",
          },
          CREDS,
        ),
      );
      for (const k of ["cc_owner", "card_number", "cvv", "expiry_month"]) {
        expect(f).not.toHaveProperty(k);
      }
    });

    it("clips fields to PayTR's limits", () => {
      const f = buildDirectFormFields(
        { ...input, userName: "x".repeat(80), userPhone: "1".repeat(30) },
        CREDS,
      );
      expect(f.user_name).toHaveLength(60);
      expect(f.user_phone).toHaveLength(20);
    });

    it("debug_on is off in live mode", () => {
      expect(
        buildDirectFormFields({ ...input, testMode: "0" }, CREDS).debug_on,
      ).toBe("0");
    });
  });

  describe("parseCapiCards", () => {
    const card = {
      ctoken: "c1",
      last_4: "4242",
      require_cvv: "0",
      month: "12",
      year: "29",
      c_bank: "Garanti",
      c_name: "Bonus",
      c_brand: "bonus",
      c_type: "credit",
      businessCard: "n",
      initial: "4",
      schema: "VISA",
    };
    it("accepts an array", () => {
      const out = parseCapiCards([card]);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({
        ctoken: "c1",
        last4: "4242",
        requireCvv: false,
        bank: "Garanti",
        brand: "bonus",
        month: "12",
        year: "29",
      });
    });
    it("accepts an index-keyed object and a JSON string", () => {
      expect(
        parseCapiCards({ 0: card, 1: { ...card, ctoken: "c2" } }),
      ).toHaveLength(2);
      expect(parseCapiCards(JSON.stringify([card]))[0].ctoken).toBe("c1");
    });
    it("reads require_cvv=1", () => {
      expect(
        parseCapiCards([{ ...card, require_cvv: "1" }])[0].requireCvv,
      ).toBe(true);
    });
    it("throws on status=error", () => {
      expect(() =>
        parseCapiCards({ status: "error", err_msg: "utoken bulunamadi" }),
      ).toThrow(/utoken bulunamadi/);
    });
    it("empty/null → no cards", () => {
      expect(parseCapiCards(null)).toEqual([]);
      expect(parseCapiCards([])).toEqual([]);
    });
  });

  it("notificationFieldNames lists names, never values", () => {
    const out = notificationFieldNames({
      utoken: "SECRET-U",
      merchant_oid: "CK1",
      hash: "h",
    });
    expect(out).toBe("hash,merchant_oid,utoken");
    expect(out).not.toContain("SECRET");
  });
});
