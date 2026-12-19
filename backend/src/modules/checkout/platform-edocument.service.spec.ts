import { PlatformEDocumentService } from "./platform-edocument.service";

function makeInvoice(over: Partial<any> = {}) {
  return {
    id: "inv1",
    tenantId: "t1",
    invoiceNumber: "INV-202612-0001-ab",
    status: "PAID",
    kind: "purchase",
    subtotalCents: 350000,
    taxCents: 70000,
    shippingCents: 0,
    totalCents: 420000,
    currency: "TRY",
    issuedAt: new Date("2026-12-21T10:00:00Z"),
    taxIdSnapshot: null,
    eDocumentNumber: null,
    lines: [
      { lineNo: 1, name: "Başlangıç Paketi", qty: 1, subtotalCents: 420000 },
    ],
    ...over,
  };
}

function setup(invoices: any[]) {
  const prisma: any = {
    tenantInvoice: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue(invoices),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    tenant: {
      findUnique: jest
        .fn()
        .mockResolvedValue({
          name: "Test Lokanta",
          taxId: null,
          taxOffice: null,
        }),
    },
    accountingSettings: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const adapter = {
    setApiBase: jest.fn().mockReturnThis(),
    isRegisteredEFaturaUser: jest.fn().mockResolvedValue(false),
    pushInvoice: jest.fn().mockResolvedValue({ externalId: "nes-uuid-1" }),
  };
  class TestSvc extends PlatformEDocumentService {
    protected createAdapter() {
      return adapter as any;
    }
  }
  return { svc: new TestSvc(prisma), prisma, adapter };
}

describe("PlatformEDocumentService", () => {
  const env = process.env;
  beforeEach(() => {
    process.env = { ...env, NES_PLATFORM_API_KEY: "k" };
  });
  afterAll(() => {
    process.env = env;
  });

  it("is inert without NES_PLATFORM_API_KEY", async () => {
    delete process.env.NES_PLATFORM_API_KEY;
    const { svc, prisma } = setup([makeInvoice()]);
    expect(await svc.runOnce()).toBe(0);
    expect(prisma.tenantInvoice.findMany).not.toHaveBeenCalled();
  });

  it("issues an e-Arşiv with a GİB number and reconciled totals", async () => {
    const { svc, prisma, adapter } = setup([makeInvoice()]);
    expect(await svc.runOnce()).toBe(1);
    const data = adapter.pushInvoice.mock.calls[0][2];
    expect(data.eDocumentType).toBe("EARSIVFATURA");
    expect(data.invoiceNumber).toBe("HTA2026000000001");
    expect(data.sellerTaxId).toBe("8841014310");
    expect(data.items[0].lineSubtotal).toBe(3500);
    expect(data.items[0].lineTax).toBe(700);
    expect(data.totalAmount).toBe(4200);
    const last = prisma.tenantInvoice.update.mock.calls.at(-1)[0].data;
    expect(last.eDocumentStatus).toBe("SENT");
    expect(last.eDocumentUuid).toBe("nes-uuid-1");
  });

  it("scales lines to the charged total after a coupon", () => {
    const { svc } = setup([]);
    const inv = makeInvoice({
      subtotalCents: 415833,
      taxCents: 83167,
      totalCents: 499000,
      lines: [
        { name: "Pro", qty: 1, subtotalCents: 990000 },
        { name: "Kontör", qty: 1, subtotalCents: 82800 },
      ],
    });
    const d = svc.buildInvoiceData(inv, "HTA2026000000002", "EARSIVFATURA", {
      name: "X",
    });
    const net = d.items.reduce(
      (a, i) => a + Math.round(i.lineSubtotal! * 100),
      0,
    );
    const tax = d.items.reduce((a, i) => a + Math.round(i.lineTax! * 100), 0);
    expect(net).toBe(415833);
    expect(tax).toBe(83167);
  });

  it("uses e-Fatura for a registered buyer with a tax office", async () => {
    const { svc, prisma, adapter } = setup([
      makeInvoice({ taxIdSnapshot: "1234567890" }),
    ]);
    prisma.accountingSettings.findFirst.mockResolvedValue({
      companyName: "Test Ltd",
      companyTaxId: "1234567890",
      companyTaxOffice: "Konya",
    });
    adapter.isRegisteredEFaturaUser.mockResolvedValue(true);
    await svc.runOnce();
    expect(adapter.pushInvoice.mock.calls[0][2].eDocumentType).toBe("EFATURA");
  });

  it("marks FAILED with the provider message and keeps the number", async () => {
    const { svc, prisma, adapter } = setup([makeInvoice()]);
    adapter.pushInvoice.mockRejectedValue({
      response: { data: { message: "Yetkisiz" } },
    });
    expect(await svc.runOnce()).toBe(0);
    const updates = prisma.tenantInvoice.update.mock.calls.map(
      (c: any) => c[0].data,
    );
    expect(updates[0].eDocumentNumber).toBe("HTA2026000000001");
    expect(updates.at(-1)).toMatchObject({
      eDocumentStatus: "FAILED",
      eDocumentError: "Yetkisiz",
    });
  });

  it("continues the yearly sequence", async () => {
    const { svc, prisma } = setup([]);
    prisma.tenantInvoice.findFirst.mockResolvedValue({
      eDocumentNumber: "HTA2026000000041",
    });
    expect(await svc.nextNumber(new Date("2026-12-21"))).toBe(
      "HTA2026000000042",
    );
  });
});
