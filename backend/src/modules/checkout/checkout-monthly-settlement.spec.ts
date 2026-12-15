import { CheckoutService } from "./checkout.service";

/**
 * Settlement bookkeeping for monthly billing:
 *  - the interval a cart was priced in becomes the tenant's billing interval
 *    (profile row created when missing);
 *  - paying a renewal that carried a switched interval completes the switch;
 *  - renewal lines are provisioned with `renewal: true`, so an ACTIVE row is
 *    extended instead of failing the duplicate guard (auto-renew charges the
 *    day BEFORE the boundary, while everything is still active).
 */
describe("CheckoutService.confirmAndProvision — monthly billing", () => {
  const TENANT = "t-1";
  const REF = "CK0193abc";
  const tenantInvoices = {
    createFromQuote: jest.fn().mockResolvedValue({ id: "inv-1" }),
  };

  let prisma: any;
  let quoteSvc: any;
  let tenantMarketplace: any;
  let tx: any;
  let svc: CheckoutService;

  const monthlyLine = (code: string, kind: string) => ({
    type: "addon",
    code,
    name: code,
    qty: 1,
    unitCents: 49_000,
    subtotalCents: 49_000,
    cadence: "monthly",
    meta: {
      kind,
      annualPriceCents: 490_000,
      billingInterval: "monthly",
      cyclePriceCents: 49_000,
      periodStart: "2027-01-31T00:00:00.000Z",
      periodEnd: "2027-02-28T00:00:00.000Z",
    },
  });

  const quote = (interval: "annual" | "monthly", kind = "license") => ({
    lines: [
      interval === "monthly"
        ? monthlyLine("license_annual", kind)
        : {
            ...monthlyLine("license_annual", kind),
            cadence: "yearly",
            unitCents: 490_000,
            subtotalCents: 490_000,
            meta: {
              ...monthlyLine("license_annual", kind).meta,
              billingInterval: "annual",
              cyclePriceCents: 490_000,
            },
          },
    ],
    subtotalCents: 0,
    taxCents: 0,
    shippingCents: 0,
    totalCents: interval === "monthly" ? 49_000 : 490_000,
    currency: "TRY",
    billingInterval: interval,
    warnings: [],
  });

  const intent = (over: Record<string, unknown> = {}) => ({
    status: "succeeded",
    cartJson: { items: [], billingInterval: "monthly" },
    amountCents: 49_000,
    pricedAt: new Date("2027-01-31T00:00:00Z"),
    expiresAt: null,
    referralCode: null,
    referredByMarketingUserId: null,
    renewalCycleId: null,
    ...over,
  });

  beforeEach(() => {
    tx = {
      outboxEvent: { create: jest.fn().mockResolvedValue({}) },
      renewalCycle: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      tenantBillingProfile: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
      checkoutIntent: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    prisma = {
      checkoutIntent: {
        findFirst: jest.fn().mockResolvedValue(intent()),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      hardwareOrder: { findFirst: jest.fn().mockResolvedValue(null) },
      tenantAddOn: { findMany: jest.fn().mockResolvedValue([]) },
      branch: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn().mockImplementation(async (fn: any) => fn(tx)),
    };
    quoteSvc = { quote: jest.fn().mockResolvedValue(quote("monthly")) };
    tenantMarketplace = {
      purchase: jest.fn().mockResolvedValue({ id: "ta1" }),
    };
    svc = new CheckoutService(
      prisma,
      { append: jest.fn().mockResolvedValue("evt") } as any,
      quoteSvc,
      { allocate: jest.fn() } as any,
      tenantMarketplace,
      tenantInvoices as any,
    );
  });

  it("a first monthly purchase creates the billing profile as monthly", async () => {
    await svc.confirmAndProvision(TENANT, {} as any, REF);
    expect(tx.tenantBillingProfile.create).toHaveBeenCalledWith({
      data: { tenantId: TENANT, billingInterval: "monthly" },
    });
    // Provisioned with the monthly period from the priced line.
    expect(tenantMarketplace.purchase.mock.calls[0][1]).toMatchObject({
      periodEnd: new Date("2027-02-28T00:00:00.000Z"),
      renewal: false,
    });
  });

  it("an annual purchase without a profile writes nothing (annual is the default)", async () => {
    prisma.checkoutIntent.findFirst.mockResolvedValue(
      intent({ amountCents: 490_000, cartJson: { items: [] } }),
    );
    quoteSvc.quote.mockResolvedValue(quote("annual"));
    await svc.confirmAndProvision(TENANT, {} as any, REF);
    expect(tx.tenantBillingProfile.create).not.toHaveBeenCalled();
    expect(tx.tenantBillingProfile.update).not.toHaveBeenCalled();
  });

  it("paying a renewal in the switched interval completes the switch", async () => {
    prisma.checkoutIntent.findFirst.mockResolvedValue(
      intent({ renewalCycleId: "rc-1" }),
    );
    tx.tenantBillingProfile.findUnique.mockResolvedValue({
      billingInterval: "annual",
      pendingBillingInterval: "monthly",
    });
    await svc.confirmAndProvision(TENANT, {} as any, REF);
    expect(tx.tenantBillingProfile.update).toHaveBeenCalledWith({
      where: { tenantId: TENANT },
      data: { billingInterval: "monthly", pendingBillingInterval: null },
    });
    // Renewal lines extend what the tenant already holds.
    expect(tenantMarketplace.purchase.mock.calls[0][1].renewal).toBe(true);
  });

  it("a mid-period purchase keeps a pending switch for the next renewal", async () => {
    prisma.checkoutIntent.findFirst.mockResolvedValue(
      intent({ amountCents: 49_000 }),
    );
    quoteSvc.quote.mockResolvedValue(quote("monthly", "module"));
    tx.tenantBillingProfile.findUnique.mockResolvedValue({
      billingInterval: "monthly",
      pendingBillingInterval: "annual",
    });
    await svc.confirmAndProvision(TENANT, {} as any, REF);
    expect(tx.tenantBillingProfile.update).not.toHaveBeenCalled();
  });
});
