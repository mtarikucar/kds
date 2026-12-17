import { BadRequestException } from "@nestjs/common";
import { MerchantGatewayService } from "./merchant-gateway.service";

const TENANT = "11111111-2222-4333-8444-555555555555";

describe("MerchantGatewayService", () => {
  const OLD_KEY = process.env.ENCRYPTION_MASTER_KEY;
  beforeAll(() => {
    process.env.ENCRYPTION_MASTER_KEY = "x".repeat(40);
  });
  afterAll(() => {
    process.env.ENCRYPTION_MASTER_KEY = OLD_KEY;
  });

  let row: any;
  let prisma: any;
  let paytr: { verifyMerchantCredentials: jest.Mock };
  let iyzico: { verify: jest.Mock };
  let svc: MerchantGatewayService;

  beforeEach(() => {
    row = null;
    prisma = {
      integrationSettings: {
        findFirst: jest.fn(async () => row),
        create: jest.fn(async ({ data }: any) => {
          row = { id: "r1", ...data };
          return row;
        }),
        update: jest.fn(async ({ data }: any) => {
          row = { ...row, ...data };
          return row;
        }),
      },
    };
    paytr = {
      verifyMerchantCredentials: jest.fn().mockResolvedValue({ ok: true }),
    };
    iyzico = { verify: jest.fn().mockResolvedValue({ ok: true }) };
    svc = new MerchantGatewayService(
      prisma,
      {
        get: (k: string) =>
          k === "FRONTEND_URL" ? "https://hummytummy.com" : undefined,
      } as any,
      paytr as any,
      iyzico as any,
    );
  });

  it("stores PayTR secrets encrypted and never returns them", async () => {
    const status = await svc.save(TENANT, {
      provider: "paytr",
      merchantId: "123456",
      merchantKey: "KEY-SECRET",
      merchantSalt: "SALT-SECRET",
    });
    const stored = JSON.stringify(row.config);
    expect(stored).not.toContain("KEY-SECRET");
    expect(stored).not.toContain("SALT-SECRET");
    expect(JSON.stringify(status)).not.toContain("KEY-SECRET");
    expect(status).toMatchObject({
      configured: true,
      enabled: true,
      provider: "paytr",
      paytr: {
        merchantId: "123456",
        integration: "iframe",
        hasMerchantKey: true,
        notificationUrl: `https://hummytummy.com/api/webhooks/paytr/merchant/${TENANT}`,
      },
    });
    expect(await svc.paytrOverride(TENANT)).toEqual({
      merchantId: "123456",
      merchantKey: "KEY-SECRET",
      merchantSalt: "SALT-SECRET",
      testMode: "0",
      integration: "iframe",
    });
  });

  it("refuses to save keys the provider rejects", async () => {
    paytr.verifyMerchantCredentials.mockResolvedValue({
      ok: false,
      message: "paytr_token gecersiz",
    });
    await expect(
      svc.save(TENANT, {
        provider: "paytr",
        merchantId: "1",
        merchantKey: "k",
        merchantSalt: "s",
      }),
    ).rejects.toThrow(BadRequestException);
    expect(row).toBeNull();
  });

  it("keeps stored secrets when the form leaves them blank", async () => {
    await svc.save(TENANT, {
      provider: "iyzico",
      apiKey: "API",
      secretKey: "SEC",
      testMode: true,
    });
    await svc.save(TENANT, { provider: "iyzico", testMode: true });
    expect(await svc.load(TENANT)).toEqual({
      provider: "iyzico",
      apiKey: "API",
      secretKey: "SEC",
      sandbox: true,
    });
  });

  it("does not carry one provider's secrets over to the other", async () => {
    await svc.save(TENANT, { provider: "iyzico", apiKey: "A", secretKey: "S" });
    await expect(
      svc.save(TENANT, { provider: "paytr", merchantId: "1" }),
    ).rejects.toThrow(/PayTR için/);
  });

  it("a ciphertext moved to another tenant does not decrypt", async () => {
    await svc.save(TENANT, { provider: "iyzico", apiKey: "A", secretKey: "S" });
    expect(await svc.load("other-tenant")).toBeNull();
  });
});
