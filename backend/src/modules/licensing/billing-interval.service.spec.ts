import { BadRequestException } from "@nestjs/common";
import { BillingIntervalService } from "./billing-interval.service";

/**
 * Yearly ↔ monthly from the panel: recorded as a pending switch for the next
 * renewal, never touching the running period.
 */
describe("BillingIntervalService", () => {
  let prisma: any;
  let billing: any;
  let cycles: any;
  let svc: BillingIntervalService;
  const NOW = new Date("2027-01-10T09:00:00Z");

  const card = (over: Record<string, unknown> = {}) => ({
    tenantId: "t-1",
    billingInterval: "annual",
    pendingBillingInterval: null,
    autoRenew: false,
    utokenEnc: "u",
    ctokenEnc: "c",
    cardRequireCvv: false,
    ...over,
  });

  beforeEach(() => {
    prisma = {
      tenant: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ licenseAnchorAt: new Date("2026-03-10") }),
      },
      tenantBillingProfile: { upsert: jest.fn().mockResolvedValue({}) },
    };
    billing = {
      findForTenant: jest.fn().mockResolvedValue(card()),
      summary: jest.fn().mockResolvedValue({ ok: true }),
    };
    cycles = { regenerateForInterval: jest.fn().mockResolvedValue(null) };
    svc = new BillingIntervalService(prisma, billing, cycles);
  });

  it("yearly → monthly is recorded as pending, turns auto-renew on and re-prices the open cycle", async () => {
    await svc.setInterval("t-1", "monthly", NOW);
    expect(prisma.tenantBillingProfile.upsert).toHaveBeenCalledWith({
      where: { tenantId: "t-1" },
      create: {
        tenantId: "t-1",
        billingInterval: "annual",
        pendingBillingInterval: "monthly",
      },
      update: {
        pendingBillingInterval: "monthly",
        autoRenew: true,
        consentAt: NOW,
      },
    });
    expect(cycles.regenerateForInterval).toHaveBeenCalledWith("t-1", NOW);
    expect(billing.summary).toHaveBeenCalledWith("t-1");
  });

  it("monthly needs a stored card", async () => {
    billing.findForTenant.mockResolvedValue(card({ ctokenEnc: null }));
    await expect(svc.setInterval("t-1", "monthly", NOW)).rejects.toMatchObject({
      response: { code: "NO_STORED_CARD" },
    });
    expect(prisma.tenantBillingProfile.upsert).not.toHaveBeenCalled();
  });

  it("monthly refuses a card that needs the CVV on every charge", async () => {
    billing.findForTenant.mockResolvedValue(card({ cardRequireCvv: true }));
    await expect(svc.setInterval("t-1", "monthly", NOW)).rejects.toThrow(
      BadRequestException,
    );
  });

  it("monthly → yearly needs no card and leaves auto-renew as it is", async () => {
    billing.findForTenant.mockResolvedValue(
      card({ billingInterval: "monthly", ctokenEnc: null, autoRenew: false }),
    );
    await svc.setInterval("t-1", "annual", NOW);
    expect(prisma.tenantBillingProfile.upsert.mock.calls[0][0].update).toEqual({
      pendingBillingInterval: "annual",
    });
  });

  it("choosing the current interval cancels a pending switch", async () => {
    billing.findForTenant.mockResolvedValue(
      card({ billingInterval: "annual", pendingBillingInterval: "monthly" }),
    );
    await svc.setInterval("t-1", "annual", NOW);
    expect(
      prisma.tenantBillingProfile.upsert.mock.calls[0][0].update
        .pendingBillingInterval,
    ).toBeNull();
    expect(cycles.regenerateForInterval).toHaveBeenCalled();
  });

  it("refuses before the first licence", async () => {
    prisma.tenant.findUnique.mockResolvedValue({ licenseAnchorAt: null });
    await expect(svc.setInterval("t-1", "monthly", NOW)).rejects.toMatchObject({
      response: { code: "NO_LICENCE" },
    });
  });
});
