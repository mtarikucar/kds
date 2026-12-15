import { TokenxFiscalProvider } from "./tokenx-fiscal-provider";

const ENV: Record<string, string> = {
  TOKENX_AUTH_URL: "https://auth.example/",
  TOKENX_BASKET_URL: "https://basket.example",
  TOKENX_CLIENT_SETTINGS_URL: "https://settings.example",
  TOKENX_CLIENT_ID: "cid",
  TOKENX_CLIENT_SECRET: "secret",
  TOKENX_CALLBACK_SECRET: "cb",
  BACKEND_URL: "https://api.example",
};

const REQ = {
  tenantId: "t1",
  fiscalDeviceId: "fd-1",
  orderId: "order-123456789",
  idempotencyKey: "k",
  fiscalReceiptId: "fr-000042",
  lines: [
    {
      productCode: "p1",
      name: "Adana Kebap",
      qty: 2,
      unitPriceCents: 25000,
      vatRate: 10,
      discountCents: 1000,
    },
    {
      productCode: "p2",
      name: "Ayran",
      qty: 1,
      unitPriceCents: 3000,
      vatRate: 1,
    },
  ],
  payments: [
    { method: "cash" as const, amountCents: 30000 },
    { method: "card" as const, amountCents: 22000, brand: "VISA" },
    { method: "qr" as const, amountCents: 0 },
  ],
};

function json(status: number, body: unknown) {
  return { ok: status < 400, status, json: async () => body } as any;
}

describe("TokenxFiscalProvider", () => {
  let env: Record<string, string>;
  let prisma: any;
  let provider: TokenxFiscalProvider;
  let fetchMock: jest.Mock;
  const realFetch = global.fetch;

  beforeEach(() => {
    env = { ...ENV };
    prisma = {
      fiscalDeviceRecord: {
        findFirst: jest.fn().mockResolvedValue({
          serial: "TERM-1",
          config: { sectionMap: { "10": 2 } },
        }),
      },
    };
    const config = { get: (k: string) => env[k] };
    provider = new TokenxFiscalProvider(
      { register: jest.fn() } as any,
      prisma,
      config as any,
    );
    fetchMock = jest.fn();
    global.fetch = fetchMock as any;
  });

  afterEach(() => {
    global.fetch = realFetch;
  });

  it("maps lines, payments and discount into a Token basket", () => {
    const b = TokenxFiscalProvider.buildBasket("fr-000042", REQ, { "10": 2 });
    expect(b.basketID).toBe("fr-000042");
    expect(b.checkNumber).toBe(42);
    expect(b.items).toEqual([
      {
        name: "Adana Kebap",
        price: 25000,
        sectionNo: 2,
        taxPercent: 1000,
        quantity: 2000,
      },
      {
        name: "Ayran",
        price: 3000,
        sectionNo: 1,
        taxPercent: 100,
        quantity: 1000,
      },
    ]);
    // zero-amount tenders are dropped; card = 3, cash = 1
    expect(b.paymentItems).toEqual([
      { amount: 30000, type: 1, description: "cash" },
      { amount: 22000, type: 3, description: "VISA" },
    ]);
    expect(b.adjust).toMatchObject({ value: 1000, discountOrSurcharge: 0 });
  });

  it("sends the basket and reports queued on status 0", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json(200, {
          status: 0,
          result: { accessToken: "tok", expiresIn: 900 },
        }),
      )
      .mockResolvedValueOnce(json(200, { status: 0 }));
    const out = await provider.issueReceipt(REQ);
    expect(out).toMatchObject({ status: "queued", receiptId: "fr-000042" });
    const [authUrl, authInit] = fetchMock.mock.calls[0];
    expect(authUrl).toBe("https://auth.example/v1/auth/token");
    expect(authInit.headers.Authorization).toBe(
      `Basic ${Buffer.from("cid:secret").toString("base64")}`,
    );
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://basket.example/v1/instant-basket");
    expect(init.headers["terminal-id"]).toBe("TERM-1");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body).items[0].sectionNo).toBe(2);
  });

  it("treats 1007 (same basket already sent) as still queued", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json(200, { result: { accessToken: "tok", expiresIn: 900 } }),
      )
      .mockResolvedValueOnce(json(200, { status: 1007 }));
    expect((await provider.issueReceipt(REQ)).status).toBe("queued");
  });

  it("reports failed on any other Token status", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json(200, { result: { accessToken: "tok", expiresIn: 900 } }),
      )
      .mockResolvedValueOnce(
        json(200, { status: 1002, description: "terminal busy" }),
      );
    const out = await provider.issueReceipt(REQ);
    expect(out.status).toBe("failed");
    expect(out.error).toContain("terminal busy");
  });

  it("fails closed without credentials and never calls Token", async () => {
    delete env.TOKENX_CLIENT_SECRET;
    const out = await provider.issueReceipt(REQ);
    expect(out.status).toBe("failed");
    expect(out.error).toMatch(/not configured/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reuses the access token across calls", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json(200, { result: { accessToken: "tok", expiresIn: 900 } }),
      )
      .mockResolvedValue(json(200, { status: 0 }));
    await provider.issueReceipt(REQ);
    await provider.issueReceipt(REQ);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("registers the callback URL with Token", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json(200, { result: { accessToken: "tok", expiresIn: 900 } }),
      )
      .mockResolvedValueOnce(json(200, { status: 0 }));
    await provider.ensureClientSettings();
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://settings.example/v1/client-settings");
    expect(JSON.parse(init.body)).toEqual({
      callbackUrl: "https://api.example/api/v1/fiscal/tokenx/callback",
      callbackAuthHeader: "Bearer cb",
    });
  });
});
