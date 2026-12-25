import { NesAdapter, NES_LIVE_API_URL } from "./nes.adapter";
import { AccountingInvoiceData } from "./accounting-adapter.interface";

const invoice: AccountingInvoiceData = {
  invoiceNumber: "FTR-2001",
  issueDate: "2026-12-19",
  currency: "TRY",
  totalAmount: 120,
  sellerName: "Test Lokanta",
  sellerTaxId: "1234567890",
  items: [{ description: "Kahve", quantity: 2, unitPrice: 50, taxRate: 20 }],
};

function fakeHttp() {
  return {
    post: jest.fn(),
    get: jest.fn(),
    defaults: { baseURL: "" } as { baseURL?: string },
  };
}

function withHttp() {
  const adapter = new NesAdapter();
  const http = fakeHttp();
  (adapter as any).httpClient = http;
  return { adapter, http };
}

describe("NesAdapter", () => {
  it("authenticate returns the static key without network traffic", async () => {
    const { adapter, http } = withHttp();
    const out = await adapter.authenticate({ apiKey: "k1" });
    expect(out.accessToken).toBe("k1");
    expect(out.expiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(http.get).not.toHaveBeenCalled();
    expect(http.post).not.toHaveBeenCalled();
  });

  it("authenticate throws without an API key", async () => {
    const { adapter } = withHttp();
    await expect(adapter.authenticate({})).rejects.toThrow(/API key/);
  });

  it("e-Arşiv upload goes to the live host with Bearer + multipart fields", async () => {
    const { adapter, http } = withHttp();
    http.post.mockResolvedValue({
      data: { uuid: "u-1", documentNumber: "HT1" },
    });
    const out = await adapter.pushInvoice("k1", "", {
      ...invoice,
      eDocumentType: "EARSIVFATURA",
    });
    expect(out.externalId).toBe("u-1");
    const [url, form, cfg] = http.post.mock.calls[0];
    expect(url).toBe(`${NES_LIVE_API_URL}/earchive/v1/uploads/document`);
    expect(cfg.headers.Authorization).toBe("Bearer k1");
    expect((form as FormData).get("IsDirectSend")).toBe("true");
    expect((form as FormData).get("SourceApp")).toBe("HummyTummy");
    expect((form as FormData).get("SenderAlias")).toBeNull();
    expect((form as FormData).get("File")).toBeTruthy();
  });

  it("e-Fatura upload resolves sender GB and receiver PK aliases", async () => {
    const { adapter, http } = withHttp();
    adapter.setApiBase("https://apitest.nes.com.tr");
    http.get.mockImplementation(async (url: string) => {
      if (url.includes("/users/1234567890/"))
        return {
          data: {
            aliases: [
              { alias: "urn:mail:defaultgb@test.com", type: "GB" },
              { alias: "urn:mail:defaultpk@test.com", type: "PK" },
            ],
          },
        };
      return {
        data: {
          aliases: [{ alias: "urn:mail:defaultpk@buyer.com", type: "PK" }],
        },
      };
    });
    http.post.mockResolvedValue({ data: { uuid: "u-2" } });
    await adapter.pushInvoice("k1", "", {
      ...invoice,
      eDocumentType: "EFATURA",
      customerTaxId: "9876543210",
    });
    const [url, form] = http.post.mock.calls[0];
    expect(url).toBe("https://apitest.nes.com.tr/einvoice/v1/uploads/document");
    expect((form as FormData).get("SenderAlias")).toBe(
      "urn:mail:defaultgb@test.com",
    );
    expect((form as FormData).get("ReceiverAlias")).toBe(
      "urn:mail:defaultpk@buyer.com",
    );
  });

  it("e-Fatura prefers NES's own sender alias over other integrators' ones", async () => {
    const { adapter, http } = withHttp();
    http.get.mockImplementation(async (url: string) => {
      if (url.includes("/users/1234567890/"))
        return {
          data: {
            aliases: [
              { alias: "urn:mail:defaultgb-x@mersel.io", type: "GB" },
              { alias: "urn:mail:defaultgb@nes.com.tr", type: "GB" },
            ],
          },
        };
      return {
        data: { aliases: [{ alias: "urn:mail:pk@b.com", type: "PK" }] },
      };
    });
    http.post.mockResolvedValue({ data: { uuid: "u-3" } });
    await adapter.pushInvoice("k1", "", {
      ...invoice,
      eDocumentType: "EFATURA",
      customerTaxId: "9876543210",
    });
    const [, form] = http.post.mock.calls[0];
    expect((form as FormData).get("SenderAlias")).toBe(
      "urn:mail:defaultgb@nes.com.tr",
    );
  });

  it("e-Fatura fails loudly when the seller has no sender alias", async () => {
    const { adapter, http } = withHttp();
    http.get.mockRejectedValue({ response: { status: 404 } });
    await expect(
      adapter.pushInvoice("k1", "", { ...invoice, eDocumentType: "EFATURA" }),
    ).rejects.toThrow(/sender \(GB\) alias/);
    expect(http.post).not.toHaveBeenCalled();
  });

  it("throws when the upload response has no UUID", async () => {
    const { adapter, http } = withHttp();
    http.post.mockResolvedValue({ data: {} });
    await expect(adapter.pushInvoice("k1", "", invoice)).rejects.toThrow(
      /UUID/,
    );
  });

  it("cancelInvoice posts the uuid list and never throws", async () => {
    const { adapter, http } = withHttp();
    http.post.mockResolvedValueOnce({ data: {} });
    expect(await adapter.cancelInvoice("k1", "", "u-1")).toEqual({
      success: true,
    });
    expect(http.post.mock.calls[0][0]).toBe(
      `${NES_LIVE_API_URL}/earchive/v1/invoices/cancel`,
    );
    expect(http.post.mock.calls[0][1]).toEqual({ uuids: ["u-1"] });

    http.post.mockRejectedValueOnce({
      response: { status: 422, data: { message: "İptal süresi geçti" } },
    });
    const out = await adapter.cancelInvoice("k1", "", "u-1");
    expect(out.success).toBe(false);
    expect(out.error).toMatch(/İptal süresi geçti/);
  });

  it("testConnection hits the credit summary and is false on error", async () => {
    const { adapter, http } = withHttp();
    http.get.mockResolvedValueOnce({ data: {} });
    expect(await adapter.testConnection({ apiKey: "k1" })).toBe(true);
    expect(http.get.mock.calls[0][0]).toBe(
      `${NES_LIVE_API_URL}/general/v1/management/creditsummary`,
    );
    http.get.mockRejectedValueOnce({ response: { status: 401 } });
    expect(await adapter.testConnection({ apiKey: "bad" })).toBe(false);
  });

  it("getRemainingCredits subtracts used and expired credits", async () => {
    const { adapter, http } = withHttp();
    http.get.mockResolvedValue({
      data: {
        totalDefinedCount: 500,
        totalUsedCount: 120,
        totalExpiredUnUsedCount: 30,
      },
    });
    expect(await adapter.getRemainingCredits("k1", "")).toEqual({
      remaining: 350,
      used: 120,
    });
  });

  it("isRegisteredEFaturaUser: aliases → true, 404 → false, other error → null", async () => {
    const { adapter, http } = withHttp();
    http.get.mockResolvedValueOnce({
      data: { aliases: [{ alias: "urn:mail:x", type: "PK" }] },
    });
    expect(await adapter.isRegisteredEFaturaUser("k1", "", "1")).toBe(true);
    http.get.mockRejectedValueOnce({ response: { status: 404 } });
    expect(await adapter.isRegisteredEFaturaUser("k1", "", "1")).toBe(false);
    http.get.mockRejectedValueOnce(new Error("timeout"));
    expect(await adapter.isRegisteredEFaturaUser("k1", "", "1")).toBeNull();
  });

  it("sends an e-İrsaliye with the company's own NES labels", async () => {
    const { adapter, http } = withHttp();
    http.get.mockResolvedValue({
      data: {
        aliases: [
          { alias: "urn:mail:defaultgb@other.com", type: "GB" },
          { alias: "urn:mail:defaultgb@nes.com.tr", type: "GB" },
          { alias: "urn:mail:defaultpk@nes.com.tr", type: "PK" },
        ],
      },
    });
    http.post.mockResolvedValue({ data: { uuid: "d-1" } });
    await adapter.pushDespatch("k1", {
      xml: "<DespatchAdvice/>",
      documentNumber: "IRS2026000000001",
      taxId: "1234567890",
    });
    const [url, form] = http.post.mock.calls[0];
    expect(url).toBe(`${NES_LIVE_API_URL}/edespatch/v1/uploads/document`);
    expect(form.get("SenderAlias")).toBe("urn:mail:defaultgb@nes.com.tr");
    expect(form.get("ReceiverAlias")).toBe("urn:mail:defaultpk@nes.com.tr");
  });

  it("reads the inbox page by page and says when it had to stop", async () => {
    const { adapter, http } = withHttp();
    http.get.mockResolvedValue({
      data: {
        totalCount: 700,
        data: Array.from({ length: 100 }, (_, i) => ({ id: `U-${i}` })),
      },
    });
    const out = await adapter.listIncomingInvoices("k1", {
      from: "2026-12-01",
      to: "2026-12-25",
    });
    expect(http.get).toHaveBeenCalledTimes(5);
    expect(out.truncated).toBe(true);
    expect(out.invoices).toHaveLength(500);
  });
});
