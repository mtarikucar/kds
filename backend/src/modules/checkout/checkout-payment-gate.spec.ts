import { ForbiddenException } from "@nestjs/common";
import { CheckoutService } from "./checkout.service";

/**
 * deep-review C1 — confirmAndProvision payment gate.
 *
 * The tenant-facing POST /v1/checkout/confirm endpoint is reachable by any
 * tenant ADMIN/MANAGER and forwards a client-supplied paymentRef. Without a
 * server-side payment check a tenant could self-provision hardware/add-ons/
 * plan-upgrades for free with any made-up ref. confirmAndProvision now
 * REQUIRES a settled CheckoutIntent (status 'succeeded' | 'provisioned') for
 * (tenantId, paymentRef) before provisioning anything.
 */
// v3.3.0 — CheckoutService writes the itemized tenant invoice inside the
// provisioning transaction, so a bare construction needs the collaborator.
const tenantInvoices = { createFromQuote: jest.fn().mockResolvedValue({ id: "inv-1" }) };

describe("CheckoutService — confirmAndProvision payment gate (C1)", () => {
  let prisma: any;
  let outbox: any;
  let quoteSvc: any;
  let catalog: any;
  let tenantMarketplace: any;
  let svc: CheckoutService;

  beforeEach(() => {
    const tx = {
      hardwareOrder: {
        create: jest.fn(async (args: any) => ({ id: "hw-1", ...args.data })),
      },
      hardwareOrderItem: { create: jest.fn() },
      installationRequest: { create: jest.fn() },
      outboxEvent: { create: jest.fn() },
    };
    prisma = {
      checkoutIntent: { findFirst: jest.fn() },
      hardwareOrder: { findFirst: jest.fn().mockResolvedValue(null) },
      tenantAddOn: { findMany: jest.fn().mockResolvedValue([]) },
      branch: { findFirst: jest.fn() },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    outbox = { append: jest.fn() };
    catalog = { allocate: jest.fn().mockResolvedValue({ serials: [] }) };
    tenantMarketplace = { purchase: jest.fn() };
    quoteSvc = {
      quote: jest.fn().mockResolvedValue({
        lines: [],
        currency: "TRY",
        subtotalCents: 0,
        taxCents: 0,
        shippingCents: 0,
        totalCents: 0,
        warnings: [],
        isPureRecurring: false,
      }),
    };
    svc = new CheckoutService(
      prisma,
      outbox,
      quoteSvc,
      catalog,
      tenantMarketplace,
      tenantInvoices as any,
    );
  });

  it("rejects a forged paymentRef with no CheckoutIntent and provisions nothing", async () => {
    prisma.checkoutIntent.findFirst.mockResolvedValue(null);

    await expect(
      svc.confirmAndProvision("t-1", { items: [] as any }, "forged-ref"),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.hardwareOrder.findFirst).not.toHaveBeenCalled();
  });

  it("rejects a paymentRef whose intent is still pending (unpaid)", async () => {
    prisma.checkoutIntent.findFirst.mockResolvedValue({ status: "pending" });

    await expect(
      svc.confirmAndProvision("t-1", { items: [] as any }, "CK-pending"),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("provisions when the CheckoutIntent is settled (succeeded)", async () => {
    prisma.checkoutIntent.findFirst.mockResolvedValue({
      status: "succeeded",
      cartJson: { items: [] },
    });

    await expect(
      svc.confirmAndProvision("t-1", { items: [] as any }, "CK-ok"),
    ).resolves.toBeDefined();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  // deep-review C1 verification follow-up — the cart-swap / amount-mismatch
  // hole the status-only gate left open: pay for a cheap cart, then /confirm
  // an expensive one under the SAME settled ref. The server must provision the
  // cart that was actually paid for (intent.cartJson), never the client cart.
  it("provisions intent.cartJson, not a swapped client cart, for a settled ref", async () => {
    const paidCart = {
      items: [{ type: "addon", code: "advanced_reports" }],
    };
    const pricedAt = new Date("2026-03-20T20:58:00.000Z");
    prisma.checkoutIntent.findFirst.mockResolvedValue({
      status: "succeeded",
      cartJson: paidCart,
      // v3.3.0 — the frozen pricing instant is replayed into the re-quote so
      // an intent that crosses midnight cannot re-price a day cheaper and
      // strand a cart the buyer already paid for.
      pricedAt,
      expiresAt: new Date(Date.now() + 24 * 3600_000),
      referralCode: null,
      referredByMarketingUserId: null,
      renewalCycleId: null,
    });

    const swappedCart = {
      items: [{ type: "hardware", sku: "EXPENSIVE", qty: 5 }],
    };
    await svc.confirmAndProvision("t-1", swappedCart as any, "CK-paid");

    // Priced + provisioned the PAID cart, never the attacker's swapped cart,
    // and at the FROZEN instant rather than "now".
    expect(quoteSvc.quote).toHaveBeenCalledWith(paidCart, "t-1", {
      now: pricedAt,
      settling: true,
    });
    expect(quoteSvc.quote).not.toHaveBeenCalledWith(
      swappedCart,
      expect.anything(),
      expect.anything(),
    );
  });

  it("allows the null-paymentRef internal comp path only with an explicit allowComp flag", async () => {
    await expect(
      svc.confirmAndProvision("t-1", { items: [] as any }, null, {
        allowComp: true,
      }),
    ).resolves.toBeDefined();
    expect(prisma.checkoutIntent.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  // deep-review C1 residual — the null branch is the operator-comp path that
  // SKIPS the settled-CheckoutIntent gate and provisions the client-supplied
  // cart. Today it's safe only because the public DTO forbids an empty ref —
  // an implicit, fragile contract. Make the trust boundary EXPLICIT: a null
  // ref WITHOUT the internal allowComp flag (i.e. anything a future caller
  // might forward from client input) must be rejected, never silently
  // provisioned for free.
  it("rejects a null paymentRef when the internal allowComp flag is not set", async () => {
    await expect(
      svc.confirmAndProvision("t-1", { items: [] as any }, null),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects an empty-string paymentRef as if it were an ungated comp", async () => {
    await expect(
      svc.confirmAndProvision("t-1", { items: [] as any }, ""),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
