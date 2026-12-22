import { ParasutAdapter } from "./parasut.adapter";
import { LogoAdapter } from "./logo.adapter";
import { ForibaEfaturaAdapter } from "./foriba-efatura.adapter";
import { AccountingInvoiceData } from "./accounting-adapter.interface";

/**
 * Long-tail spec for the accounting provider adapters (the real impls
 * behind the AccountingAdapter seam, driven against a fake httpClient).
 * Load-bearing contracts shared by all three: authenticate maps the token
 * + expiry off the provider response; testConnection is true on success,
 * false on any auth error (so a bad-credential probe never throws into the
 * settings UI); pushInvoice returns a non-empty externalId.
 */
const invoice: AccountingInvoiceData = {
  invoiceNumber: "FTR-1001",
  issueDate: "2026-06-15",
  currency: "TRY",
  totalAmount: 120,
  items: [{ description: "Coffee", quantity: 2, unitPrice: 50, taxRate: 20 }],
};

function fakeHttp() {
  return {
    post: jest.fn(),
    get: jest.fn(),
    defaults: { baseURL: "" } as { baseURL?: string },
  };
}

describe("ParasutAdapter", () => {
  it("authenticate maps access_token + computes expiry", async () => {
    const adapter = new ParasutAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({
      data: { access_token: "tok", expires_in: 100 },
    });
    (adapter as any).httpClient = http;
    const out = await adapter.authenticate({});
    expect(out.accessToken).toBe("tok");
    expect(out.expiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("testConnection returns false on auth failure (no throw into UI)", async () => {
    const adapter = new ParasutAdapter();
    const http = fakeHttp();
    http.post.mockRejectedValue(new Error("401"));
    (adapter as any).httpClient = http;
    await expect(adapter.testConnection({})).resolves.toBe(false);
  });

  it("pushInvoice returns the created sales-invoice externalId", async () => {
    const adapter = new ParasutAdapter();
    const http = fakeHttp();
    // contact search (none) → create invoice → details
    http.get.mockResolvedValue({ data: { data: [] } });
    http.post
      .mockResolvedValueOnce({ data: { data: { id: "contact-1" } } }) // create contact
      .mockResolvedValueOnce({ data: { data: { id: "si-9" } } }) // create invoice
      .mockResolvedValue({ data: {} }); // line items
    (adapter as any).httpClient = http;
    const out = await adapter.pushInvoice("tok", "co-1", {
      ...invoice,
      customerName: "Acme",
    });
    expect(out.externalId).toBe("si-9");
  });
});

describe("LogoAdapter", () => {
  it("authenticate prefers data.token and sets a 1h expiry", async () => {
    const adapter = new LogoAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { token: "logo-tok" } });
    (adapter as any).httpClient = http;
    const out = await adapter.authenticate({ apiUrl: "https://logo.example" });
    expect(out.accessToken).toBe("logo-tok");
    expect(out.expiresAt).toBeInstanceOf(Date);
  });

  it("pushInvoice maps the INTERNAL_REFERENCE to externalId", async () => {
    const adapter = new LogoAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { INTERNAL_REFERENCE: 4242 } });
    (adapter as any).httpClient = http;
    const out = await adapter.pushInvoice("tok", "co-1", invoice);
    expect(out.externalId).toBe("4242");
  });

  it("testConnection returns true when authenticate succeeds", async () => {
    const adapter = new LogoAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { token: "t" } });
    (adapter as any).httpClient = http;
    await expect(
      adapter.testConnection({ apiUrl: "x", username: "u", password: "p" }),
    ).resolves.toBe(true);
  });

  it("pushInvoice THROWS when the response has no INTERNAL_REFERENCE (no fake id)", async () => {
    const adapter = new LogoAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: {} });
    (adapter as any).httpClient = http;
    await expect(adapter.pushInvoice("tok", "co-1", invoice)).rejects.toThrow(
      /no INTERNAL_REFERENCE/i,
    );
  });
});

describe("ForibaEfaturaAdapter", () => {
  it("authenticate maps access_token off the OAuth response", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({
      data: { access_token: "fb-tok", expires_in: 200 },
    });
    (adapter as any).httpClient = http;
    const out = await adapter.authenticate({
      apiUrl: "https://foriba.example",
      username: "u",
      password: "p",
    });
    expect(out.accessToken).toBe("fb-tok");
  });

  it("pushInvoice base64-encodes UBL and returns the uuid externalId", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-uuid-1" } });
    (adapter as any).httpClient = http;
    const out = await adapter.pushInvoice("tok", "co-1", invoice);
    expect(out.externalId).toBe("fb-uuid-1");
    // the dispatch body carries base64 content
    const body = http.post.mock.calls[0][1];
    expect(typeof body.content).toBe("string");
    expect(Buffer.from(body.content, "base64").toString()).toContain("Invoice");
  });

  it("emits cac:AccountingSupplierParty with the configured seller VKN + name (fake-working sweep #3)", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-uuid-2" } });
    (adapter as any).httpClient = http;
    await adapter.pushInvoice("tok", "co-1", {
      ...invoice,
      sellerName: "Lezzet Lokantası A.Ş.",
      sellerTaxId: "1234567890",
      sellerTaxOffice: "Kadıköy",
      sellerAddress: "Bağdat Cad. No:1",
      sellerPhone: "+902161234567",
      sellerEmail: "fatura@lezzet.example",
    });
    const xml = Buffer.from(
      http.post.mock.calls[0][1].content,
      "base64",
    ).toString();
    expect(xml).toContain("<cac:AccountingSupplierParty>");
    expect(xml).toContain("Lezzet Lokantası A.Ş."); // name present (no XML-special chars)
    expect(xml).toContain('<cbc:ID schemeID="VKN">1234567890</cbc:ID>'); // VKN
    expect(xml).toContain("Kadıköy"); // tax office
    expect(xml).toContain("Bağdat Cad. No:1"); // address
    expect(xml).toContain("+902161234567"); // phone
    expect(xml).toContain("fatura@lezzet.example"); // email
  });

  it("emits a minimal supplier party with a 'Satici' placeholder when no seller is configured", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-uuid-3" } });
    (adapter as any).httpClient = http;
    await adapter.pushInvoice("tok", "co-1", invoice); // no seller* fields
    const xml = Buffer.from(
      http.post.mock.calls[0][1].content,
      "base64",
    ).toString();
    expect(xml).toContain("<cac:AccountingSupplierParty>");
    expect(xml).toContain("Satici");
    // no VKN configured -> no PartyTaxScheme block (no empty CompanyID tag).
    expect(xml).not.toContain("<cac:PartyTaxScheme>");
  });

  it("routes an e-Fatura buyer to the TICARIFATURA profile with a buyer VKN party", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-uuid-4" } });
    (adapter as any).httpClient = http;
    await adapter.pushInvoice("tok", "co-1", {
      ...invoice,
      eDocumentType: "EFATURA",
      customerName: "Alıcı Ltd.",
      customerTaxId: "9876543210",
      customerTaxOffice: "Şişli",
    });
    const xml = Buffer.from(
      http.post.mock.calls[0][1].content,
      "base64",
    ).toString();
    expect(xml).toContain("<cbc:ProfileID>TICARIFATURA</cbc:ProfileID>");
    expect(xml).toContain("<cac:AccountingCustomerParty>");
    expect(xml).toContain('<cbc:ID schemeID="VKN">9876543210</cbc:ID>'); // buyer VKN
    expect(xml).toContain("Şişli"); // buyer tax office
  });

  it("defaults to the EARSIVFATURA profile for a final consumer", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-uuid-5" } });
    (adapter as any).httpClient = http;
    await adapter.pushInvoice("tok", "co-1", invoice); // no eDocumentType
    const xml = Buffer.from(
      http.post.mock.calls[0][1].content,
      "base64",
    ).toString();
    expect(xml).toContain("<cbc:ProfileID>EARSIVFATURA</cbc:ProfileID>");
    expect(xml).toContain("<cac:AccountingCustomerParty>");
  });

  it("emits a WithholdingTaxTotal and reduces the payable for KDV tevkifatı", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-uuid-w" } });
    (adapter as any).httpClient = http;
    await adapter.pushInvoice("tok", "co-1", {
      ...invoice,
      totalAmount: 118,
      withholdingTaxAmount: 9,
      withholdingCode: "601",
    });
    const xml = Buffer.from(
      http.post.mock.calls[0][1].content,
      "base64",
    ).toString();
    expect(xml).toContain("<cac:WithholdingTaxTotal>");
    expect(xml).toContain("KDV Tevkifati");
    expect(xml).toContain(
      "<cbc:InvoiceTypeCode>TEVKIFAT</cbc:InvoiceTypeCode>",
    );
    expect(xml).toContain("601"); // tevkifat code
    // payable reduced by the withheld amount: 118 − 9 = 109.00
    expect(xml).toContain(
      '<cbc:PayableAmount currencyID="TRY">109.00</cbc:PayableAmount>',
    );
  });

  it("testConnection returns false when authenticate throws", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockRejectedValue(new Error("bad creds"));
    (adapter as any).httpClient = http;
    await expect(adapter.testConnection({})).resolves.toBe(false);
  });

  it("pushInvoice THROWS when the response has no uuid/id (no fake id)", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: {} });
    (adapter as any).httpClient = http;
    await expect(adapter.pushInvoice("tok", "co-1", invoice)).rejects.toThrow(
      /no invoice id/i,
    );
  });
});

describe("ForibaEfaturaAdapter — signing before dispatch", () => {
  it("signs the UBL with the configured signer before base64-encoding", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const signer: any = {
      name: "MOCK",
      isConfigured: () => true,
      sign: jest
        .fn()
        .mockImplementation(async (xml: string) =>
          xml.replace("</Invoice>", "<Signed/></Invoice>"),
        ),
    };
    adapter.setSigner(signer);
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-signed" } });
    (adapter as any).httpClient = http;

    await adapter.pushInvoice("tok", "co-1", invoice);

    expect(signer.sign).toHaveBeenCalledTimes(1);
    const dispatched = Buffer.from(
      http.post.mock.calls[0][1].content,
      "base64",
    ).toString();
    expect(dispatched).toContain("<Signed/>"); // the signed artifact is what gets dispatched
  });

  it("dispatches unsigned when no signer is configured (isConfigured=false)", async () => {
    const adapter = new ForibaEfaturaAdapter();
    adapter.setSigner({
      name: "NONE",
      isConfigured: () => false,
      sign: jest.fn(),
    } as any);
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-unsigned" } });
    (adapter as any).httpClient = http;

    const out = await adapter.pushInvoice("tok", "co-1", invoice);
    expect(out.externalId).toBe("fb-unsigned");
  });
});

describe("ForibaEfaturaAdapter — total reconciliation + configured host", () => {
  it("emits the stored net line subtotal/tax (not unitPrice×qty) so totals reconcile", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-recon" } });
    (adapter as any).httpClient = http;
    // unitPrice 8.33 × 3 = 24.99, but the stored net subtotal is 25.00.
    await adapter.pushInvoice("tok", "co-1", {
      ...invoice,
      totalAmount: 30,
      items: [
        {
          description: "X",
          quantity: 3,
          unitPrice: 8.33,
          taxRate: 20,
          lineSubtotal: 25,
          lineTax: 5,
        },
      ],
    });
    const xml = Buffer.from(
      http.post.mock.calls[0][1].content,
      "base64",
    ).toString();
    expect(xml).toContain(
      '<cbc:LineExtensionAmount currencyID="TRY">25.00</cbc:LineExtensionAmount>',
    );
    // header TaxExclusive 25.00 + TaxTotal 5.00 == TaxInclusive 30.00 (reconciles)
    expect(xml).toContain(
      '<cbc:TaxExclusiveAmount currencyID="TRY">25.00</cbc:TaxExclusiveAmount>',
    );
    expect(xml).toContain(
      '<cbc:TaxInclusiveAmount currencyID="TRY">30.00</cbc:TaxInclusiveAmount>',
    );
  });

  it("pins the client to the tenant apiUrl on authenticate (dispatch same host as auth)", async () => {
    const adapter = new ForibaEfaturaAdapter();
    const http = fakeHttp();
    http.post.mockResolvedValue({
      data: { access_token: "t", expires_in: 100 },
    });
    (adapter as any).httpClient = http;
    await adapter.authenticate({
      apiUrl: "https://sandbox.foriba.example",
      username: "u",
      password: "p",
    });
    expect(http.defaults.baseURL).toBe("https://sandbox.foriba.example");
  });
});

describe("ForibaEfaturaAdapter.setApiBase", () => {
  it("pins the dispatch baseURL independent of authenticate (cached-token path)", async () => {
    const adapter = new ForibaEfaturaAdapter();
    adapter.setApiBase("https://sandbox.foriba.example");
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { uuid: "fb-x" } });
    // preserve the pinned baseURL on the injected client
    http.defaults.baseURL = "https://sandbox.foriba.example";
    (adapter as any).httpClient = http;
    await adapter.pushInvoice("tok", "co-1", invoice);
    // dispatch URL resolves against the pinned host, not the hardcoded prod one
    expect(http.post.mock.calls[0][0]).toContain(
      "https://sandbox.foriba.example",
    );
  });
});

/**
 * A3 — cancelInvoice GATED stubs. Until the providers' real void/cancel
 * APIs are integrated, every adapter must HONESTLY refuse (success:false +
 * a manual-cancel instruction) and must never touch the network — a stub
 * that pretended success would silently leave live documents at GİB.
 */
describe("cancelInvoice — honest GATED stubs (A3)", () => {
  it.each([
    ["LogoAdapter", () => new LogoAdapter(), /Logo panel/],
    ["ForibaEfaturaAdapter", () => new ForibaEfaturaAdapter(), /Foriba panel/],
  ])(
    "%s refuses with a manual-cancel error and no HTTP call",
    async (_name, make, panelRe) => {
      const adapter: any = make();
      const http = fakeHttp();
      adapter.httpClient = http;

      const out = await adapter.cancelInvoice("tok", "co-1", "EXT-1");

      expect(out.success).toBe(false);
      expect(out.error).toMatch(/cancel API not yet integrated/i);
      expect(out.error).toMatch(panelRe);
      expect(http.post).not.toHaveBeenCalled();
      expect(http.get).not.toHaveBeenCalled();
    },
  );
});

/**
 * ParasutAdapter now calls the documented cancel endpoint
 * (DELETE /v4/{company}/sales_invoices/{id}/cancel); parasut.adapter.spec.ts
 * covers success and refusal.
 */

/**
 * NilveraAdapter — statik API-anahtarı (Persisted Access Token) modeli.
 * Kilitlenen sözleşmeler: authenticate ağa çıkmaz (anahtar=token);
 * pushInvoice eDocumentType'a göre earchive/einvoice Send/Xml yoluna Bearer
 * ile POST'lar ve UUID'yi savunmacı ayrıştırır; cancelInvoice ASLA throw
 * etmez (gerçek DELETE denemesi — Foriba/Logo/Parasut'un GATED stub'ından
 * farklı); VKN sorgusu true/false/null (bilinmiyor) üçlüsünü döndürür.
 */
describe("NilveraAdapter", () => {
  const { NilveraAdapter } = require("./nilvera.adapter");

  function nilvera() {
    const adapter = new NilveraAdapter();
    const http = {
      post: jest.fn(),
      get: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
      defaults: { baseURL: "" } as { baseURL?: string },
    };
    (adapter as any).httpClient = http;
    return { adapter, http };
  }

  it("authenticate returns the static key as token WITHOUT network traffic", async () => {
    const { adapter, http } = nilvera();
    const out = await adapter.authenticate({
      apiKey: "nlv-key",
      apiUrl: "https://api.example",
    });
    expect(out.accessToken).toBe("nlv-key");
    expect(out.expiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(http.post).not.toHaveBeenCalled();
    expect(http.defaults.baseURL).toBe("https://api.example");
  });

  it("authenticate throws when the API key is missing", async () => {
    const { adapter } = nilvera();
    await expect(adapter.authenticate({})).rejects.toThrow(/API key/i);
  });

  it("pushInvoice defaults to the e-Arşiv path with a Bearer header and parses UUID", async () => {
    const { adapter, http } = nilvera();
    http.defaults.baseURL = "https://api.example";
    http.post.mockResolvedValue({ data: { UUID: "uuid-1" } });

    const out = await adapter.pushInvoice("tok", "", invoice);

    expect(out.externalId).toBe("uuid-1");
    const [url, body, opts] = http.post.mock.calls[0];
    expect(url).toBe("https://api.example/earchive/Send/Xml");
    expect(opts.headers.Authorization).toBe("Bearer tok");
    // Node 18+ global FormData ile multipart dosya gönderilir.
    expect(body).toBeInstanceOf(FormData);
  });

  it("pushInvoice routes EFATURA to the e-Fatura path and accepts array responses", async () => {
    const { adapter, http } = nilvera();
    http.defaults.baseURL = "https://api.example";
    http.post.mockResolvedValue({ data: [{ uuid: "uuid-b2b" }] });

    const out = await adapter.pushInvoice("tok", "", {
      ...invoice,
      eDocumentType: "EFATURA",
    });

    expect(out.externalId).toBe("uuid-b2b");
    expect(http.post.mock.calls[0][0]).toBe(
      "https://api.example/einvoice/Send/Xml",
    );
  });

  it("pushInvoice uses Nilvera's documented live host when apiUrl is empty", async () => {
    const { adapter, http } = nilvera();
    http.post.mockResolvedValue({ data: { UUID: "uuid-live" } });
    await adapter.pushInvoice("tok", "", invoice);
    expect(http.post.mock.calls[0][0]).toBe(
      "https://api.nilvera.com/earchive/Send/Xml",
    );
  });

  it("setApiBase pins the host independent of authenticate (cached-token path — Foriba parity)", async () => {
    // The sync service builds a FRESH adapter per call and skips authenticate()
    // on a warm token cache; authenticate() is otherwise the only baseURL
    // writer. Without setApiBase every call after the first failed
    // "apiUrl is not configured" for the whole 24h token TTL.
    const { adapter, http } = nilvera();
    http.post.mockResolvedValue({ data: { UUID: "uuid-pinned" } });
    http.put.mockResolvedValue({ data: [] });

    adapter.setApiBase("https://apitest.nilvera.com");

    const pushed = await adapter.pushInvoice("tok", "", invoice);
    expect(pushed.externalId).toBe("uuid-pinned");
    expect(http.post.mock.calls[0][0]).toBe(
      "https://apitest.nilvera.com/earchive/Send/Xml",
    );

    const cancelled = await adapter.cancelInvoice("tok", "", "uuid-pinned");
    expect(cancelled.success).toBe(true);
    expect(http.put.mock.calls[0][0]).toBe(
      "https://apitest.nilvera.com/earchive/Invoices/uuid-pinned/Cancel",
    );
  });

  it("pushInvoice throws a clear error when the response carries no UUID", async () => {
    const { adapter, http } = nilvera();
    http.defaults.baseURL = "https://api.example";
    http.post.mockResolvedValue({ data: { ok: true } });
    await expect(adapter.pushInvoice("tok", "", invoice)).rejects.toThrow(
      /no invoice UUID/i,
    );
  });

  it("cancelInvoice really calls the e-Arşiv cancel endpoint and reports success", async () => {
    const { adapter, http } = nilvera();
    http.defaults.baseURL = "https://api.example";
    http.put.mockResolvedValue({ data: [] });

    const out = await adapter.cancelInvoice("tok", "", "uuid-1");

    expect(out).toEqual({ success: true });
    const [url, body, opts] = http.put.mock.calls[0];
    expect(url).toBe("https://api.example/earchive/Invoices/uuid-1/Cancel");
    expect(body).toBeUndefined();
    expect(opts.headers.Authorization).toBe("Bearer tok");
  });

  it("cancelInvoice NEVER throws — provider refusal maps to success:false with a manual-cancel hint", async () => {
    const { adapter, http } = nilvera();
    http.defaults.baseURL = "https://api.example";
    http.put.mockRejectedValue({
      response: { status: 422, data: { Message: "already reported to GİB" } },
    });

    const out = await adapter.cancelInvoice("tok", "", "uuid-1");

    expect(out.success).toBe(false);
    expect(out.error).toMatch(/already reported/);
    expect(out.error).toMatch(/manually/i);
  });

  it("testConnection is true on a 2xx company read and false on failure (no throw into UI)", async () => {
    const { adapter, http } = nilvera();
    http.get.mockResolvedValue({ data: {} });
    await expect(
      adapter.testConnection({ apiKey: "k", apiUrl: "https://api.example" }),
    ).resolves.toBe(true);
    expect(http.get.mock.calls[0][0]).toBe(
      "https://api.example/general/Company",
    );

    http.get.mockRejectedValue(new Error("401"));
    await expect(
      adapter.testConnection({ apiKey: "k", apiUrl: "https://api.example" }),
    ).resolves.toBe(false);
  });

  it("isRegisteredEFaturaUser: boolean body → verbatim; 404 → false; unknown shape → null; network error → null", async () => {
    const { adapter, http } = nilvera();
    const url = "https://api.example";

    http.get.mockResolvedValueOnce({ data: true });
    await expect(
      adapter.isRegisteredEFaturaUser("k", url, "1234567890"),
    ).resolves.toBe(true);
    expect(http.get.mock.calls[0][0]).toBe(
      "https://api.example/general/GlobalCompany/Check/TaxNumber/1234567890?globalUserType=Invoice",
    );

    http.get.mockRejectedValueOnce({ response: { status: 404 } });
    await expect(
      adapter.isRegisteredEFaturaUser("k", url, "1234567890"),
    ).resolves.toBe(false);

    http.get.mockResolvedValueOnce({ data: { weird: "shape" } });
    await expect(
      adapter.isRegisteredEFaturaUser("k", url, "1234567890"),
    ).resolves.toBeNull();

    http.get.mockRejectedValueOnce(new Error("ECONNRESET"));
    await expect(
      adapter.isRegisteredEFaturaUser("k", url, "1234567890"),
    ).resolves.toBeNull();
  });

  it("signs the UBL before dispatch when a signer is configured (Foriba parity)", async () => {
    const { adapter, http } = nilvera();
    http.defaults.baseURL = "https://api.example";
    http.post.mockResolvedValue({ data: { UUID: "uuid-signed" } });
    adapter.setSigner({
      name: "test-signer",
      isConfigured: () => true,
      sign: async (xml: string) => `<signed>${xml.length}</signed>`,
    } as any);

    await adapter.pushInvoice("tok", "", invoice);

    const form = http.post.mock.calls[0][1] as FormData;
    const file = form.get("file") as Blob;
    const text = await file.text();
    expect(text).toMatch(/^<signed>\d+<\/signed>$/);
  });
});
