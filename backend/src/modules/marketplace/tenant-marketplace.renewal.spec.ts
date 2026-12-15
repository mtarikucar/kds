import { TenantMarketplaceService } from "./tenant-marketplace.service";
import {
  mockPrismaClient,
  MockPrismaClient,
} from "../../common/test/prisma-mock.service";

/**
 * Settling a renewal extends what the tenant still holds.
 *
 * Auto-renew charges the day BEFORE the boundary (and a buyer may pay a
 * renewal weeks early), when every row is still `active`. Without the
 * renewal path the duplicate guard rejected the line — money taken, nothing
 * provisioned — or, for capacity, ADDED the renewed units on top. Monthly
 * billing runs this every month, so it is pinned here.
 */
describe("TenantMarketplaceService.purchase — renewal of an active row", () => {
  let prisma: MockPrismaClient;
  let outbox: { append: jest.Mock };
  let svc: TenantMarketplaceService;
  const TENANT = "t1";
  const START = new Date("2027-01-31T00:00:00.000Z");
  const END = new Date("2027-02-28T00:00:00.000Z");

  const licensing = {
    loadContext: jest.fn(),
    price: jest.fn(),
    stampAnchorIfAbsent: jest.fn().mockResolvedValue(undefined),
  };

  const addOn = (over: Record<string, unknown> = {}) => ({
    id: "a-cap",
    code: "extra_branch",
    kind: "capacity",
    status: "published",
    billing: "annual",
    priceCents: 120_000,
    deps: [],
    currency: "TRY",
    ...over,
  });

  beforeEach(() => {
    prisma = mockPrismaClient();
    outbox = { append: jest.fn().mockResolvedValue("ok") };
    svc = new TenantMarketplaceService(
      prisma as any,
      { findByCodeOrThrow: jest.fn().mockResolvedValue(addOn()) } as any,
      outbox as any,
      {
        getForTenant: jest
          .fn()
          .mockResolvedValue({ features: {}, limits: {}, integrations: {} }),
      } as any,
      licensing as any,
    );
    (prisma.$transaction as any).mockImplementation(async (fn: any) =>
      fn(prisma),
    );
  });

  it("extends the active row's period instead of adding units", async () => {
    // 1) no paymentRef replay, 2) no lapsed row, 3) the live row.
    (prisma.tenantAddOn.findFirst as any)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "ta-1",
        quantity: 2,
        pendingQuantity: null,
        pricingMeta: {},
      });
    (prisma.tenantAddOn.update as any).mockImplementation(
      async ({ data }: any) => ({ id: "ta-1", ...data }),
    );

    const out: any = await svc.purchase(TENANT, {
      addOnCode: "extra_branch",
      quantity: 2,
      paymentRef: "CK1",
      chargedCents: 20_000,
      periodStart: START,
      periodEnd: END,
      renewal: true,
    });

    expect(out.quantity).toBe(2);
    expect(out.currentPeriodStart).toEqual(START);
    expect(out.currentPeriodEnd).toEqual(END);
    expect(out.paymentRef).toBe("CK1");
    expect(prisma.tenantAddOn.create).not.toHaveBeenCalled();
    // Not the capacity "increment" path.
    expect((prisma.tenantAddOn.update as any).mock.calls[0][0].data.quantity).toBe(
      2,
    );
    expect(outbox.append).toHaveBeenCalledTimes(1);
  });

  it("without the renewal flag an active non-capacity row is still a duplicate", async () => {
    (svc as any).catalog.findByCodeOrThrow.mockResolvedValue(
      addOn({ id: "a-mod", code: "advanced_reports", kind: "module" }),
    );
    (prisma.tenantAddOn.findFirst as any)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "ta-2", quantity: 1 });
    await expect(
      svc.purchase(TENANT, {
        addOnCode: "advanced_reports",
        paymentRef: "CK2",
        periodStart: START,
        periodEnd: END,
      }),
    ).rejects.toThrow(/already active/);
  });
});
