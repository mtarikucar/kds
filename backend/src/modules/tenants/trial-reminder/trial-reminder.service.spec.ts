import { TrialReminderService } from "./trial-reminder.service";

const DAY = 24 * 3600 * 1000;
const NOW = new Date("2026-12-25T07:00:00Z");

function setup(
  rows: { tenantId: string; validUntil: Date }[],
  opts: { paid?: number; status?: string } = {},
) {
  const prisma: any = {
    featureEntitlement: { findMany: jest.fn(async () => rows) },
    tenant: {
      findUnique: jest.fn(async () => ({
        name: "Kafe",
        status: opts.status ?? "ACTIVE",
      })),
    },
    tenantAddOn: { count: jest.fn(async () => opts.paid ?? 0) },
    user: {
      findFirst: jest.fn(async () => ({
        email: "owner@cafe.co",
        firstName: "Ece",
      })),
    },
  };
  const email = { sendEmail: jest.fn(async () => true) };
  return { prisma, email, svc: new TrialReminderService(prisma, email as any) };
}

describe("TrialReminderService", () => {
  it("reminds three days before the trial ends", async () => {
    const { svc, email } = setup([
      { tenantId: "t1", validUntil: new Date(NOW.getTime() + 2.5 * DAY) },
    ]);
    await expect(svc.runOnce(NOW)).resolves.toBe(1);
    const arg = (email.sendEmail.mock.calls[0] as any[])[0];
    expect(arg.to).toBe("owner@cafe.co");
    expect(arg.template).toBe("trial-reminder");
    expect(arg.context.ended).toBe(false);
    expect(arg.context.storeLink).toMatch(/\/admin\/store$/);
  });

  it("tells the owner on the day the trial ended", async () => {
    const { svc, email } = setup([
      { tenantId: "t1", validUntil: new Date(NOW.getTime() - 0.4 * DAY) },
    ]);
    await expect(svc.runOnce(NOW)).resolves.toBe(1);
    expect((email.sendEmail.mock.calls[0] as any[])[0].context.ended).toBe(
      true,
    );
  });

  it("asks the database only for the two one-day windows", async () => {
    const { svc, prisma } = setup([]);
    await svc.runOnce(NOW);
    const where = prisma.featureEntitlement.findMany.mock.calls[0][0].where;
    expect(where.source).toBe("trial:pro");
    expect(where.key).toBe("feature.coreAccess");
    expect(where.OR[0].validUntil.lte.getTime()).toBe(NOW.getTime() + 3 * DAY);
    expect(where.OR[0].validUntil.gt.getTime()).toBe(NOW.getTime() + 2 * DAY);
    expect(where.OR[1].validUntil.gt.getTime()).toBe(NOW.getTime() - DAY);
  });

  it("skips a restaurant that already bought a package", async () => {
    const { svc, email } = setup(
      [{ tenantId: "t1", validUntil: new Date(NOW.getTime() + 2.5 * DAY) }],
      { paid: 1 },
    );
    await expect(svc.runOnce(NOW)).resolves.toBe(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  it("skips a suspended restaurant", async () => {
    const { svc, email } = setup(
      [{ tenantId: "t1", validUntil: new Date(NOW.getTime() + 2.5 * DAY) }],
      { status: "SUSPENDED" },
    );
    await expect(svc.runOnce(NOW)).resolves.toBe(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});
