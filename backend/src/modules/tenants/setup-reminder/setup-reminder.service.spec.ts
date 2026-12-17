import { SetupReminderService } from "./setup-reminder.service";

const DAY = 24 * 3600 * 1000;
const NOW = new Date("2026-12-25T07:00:00Z");

function setup(tenants: any[], counts: { products: number; orders: number }) {
  const prisma: any = {
    tenant: {
      findMany: jest.fn(async () => tenants),
      updateMany: jest.fn(async ({ where }: any) => {
        const t = tenants.find((x) => x.id === where.id);
        return { count: t && t.setupRemindersSent === where.setupRemindersSent ? 1 : 0 };
      }),
    },
    product: { count: jest.fn(async () => counts.products) },
    order: { count: jest.fn(async () => counts.orders) },
    user: {
      findFirst: jest.fn(async () => ({ email: "owner@cafe.co", firstName: "Ece" })),
    },
  };
  const email = { sendEmail: jest.fn(async () => true) };
  return { prisma, email, svc: new SetupReminderService(prisma, email as any) };
}

const tenant = (ageDays: number, sent = 0) => ({
  id: "t1",
  name: "Kafe",
  createdAt: new Date(NOW.getTime() - ageDays * DAY),
  setupRemindersSent: sent,
});

describe("SetupReminderService", () => {
  it("sends the first reminder a day after signup when nothing is set up", async () => {
    const { svc, email, prisma } = setup([tenant(1.2)], { products: 0, orders: 0 });
    await expect(svc.runOnce(NOW)).resolves.toBe(1);
    const arg = (email.sendEmail.mock.calls[0] as any[])[0];
    expect(arg.to).toBe("owner@cafe.co");
    expect(arg.template).toBe("setup-reminder");
    expect(arg.context.second).toBe(false);
    expect(prisma.tenant.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ setupRemindersSent: 1 }) }),
    );
  });

  it("waits until day 4 for the second reminder", async () => {
    const early = setup([tenant(2, 1)], { products: 0, orders: 0 });
    await expect(early.svc.runOnce(NOW)).resolves.toBe(0);
    const due = setup([tenant(4.5, 1)], { products: 0, orders: 0 });
    await expect(due.svc.runOnce(NOW)).resolves.toBe(1);
    expect((due.email.sendEmail.mock.calls[0] as any[])[0].context.second).toBe(true);
  });

  it("stays quiet for a business that has a menu and an order", async () => {
    const { svc, email } = setup([tenant(2)], { products: 12, orders: 3 });
    await expect(svc.runOnce(NOW)).resolves.toBe(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  it("only looks at signups from the release date, within 14 days", async () => {
    const { svc, prisma } = setup([], { products: 0, orders: 0 });
    await svc.runOnce(new Date("2026-12-19T07:00:00Z"));
    const where = prisma.tenant.findMany.mock.calls[0][0].where;
    expect(where.createdAt.gte.toISOString()).toBe("2026-12-18T00:00:00.000Z");
    await svc.runOnce(new Date("2027-02-01T07:00:00Z"));
    const later = prisma.tenant.findMany.mock.calls[1][0].where;
    expect(later.createdAt.gte.toISOString()).toBe("2027-01-18T07:00:00.000Z");
  });
});
