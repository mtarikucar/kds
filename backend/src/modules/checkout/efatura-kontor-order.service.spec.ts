import { EfaturaKontorOrderService } from "./efatura-kontor-order.service";
import { EventTypes } from "../outbox/event-types";

function setup() {
  const handlers: Record<string, (e: any) => Promise<void>> = {};
  const bus = { on: jest.fn((t: string, h: any) => (handlers[t] = h)) };
  const prisma = {
    tenant: {
      findUnique: jest.fn().mockResolvedValue({
        name: "Test Lokanta",
        subdomain: "test",
        users: [
          {
            email: "a@b.com",
            firstName: "Ali",
            lastName: "Veli",
            phone: "555",
          },
        ],
      }),
    },
    accountingSettings: {
      findFirst: jest.fn().mockResolvedValue({
        companyName: "Test Ltd",
        companyTaxId: "1234567890",
        companyTaxOffice: "Ereğli",
        provider: "NES",
      }),
    },
    tenantAddOn: {
      findFirst: jest.fn().mockResolvedValue({
        paymentRef: "PAY1",
        chargedCents: 262800,
        activatedAt: new Date("2026-12-19T20:00:00Z"),
      }),
    },
  };
  const email = { sendEmail: jest.fn().mockResolvedValue(true) };
  const svc = new EfaturaKontorOrderService(
    bus as any,
    prisma as any,
    email as any,
  );
  svc.onModuleInit();
  return { handler: handlers[EventTypes.AddOnPurchased], email };
}

describe("EfaturaKontorOrderService", () => {
  it("emails ops with tax id and units when a kontör pack is bought", async () => {
    const { handler, email } = setup();
    await handler({
      payload: {
        tenantId: "t1",
        addOnId: "ta1",
        addOnCode: "efatura_kontor_500",
        quantity: 1,
      },
    });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    const arg = email.sendEmail.mock.calls[0][0];
    expect(arg.template).toBe("efatura-kontor-order");
    expect(arg.to).toBe("admin@hummytummy.com");
    expect(arg.subject).toContain("500 kontör");
    expect(arg.context.taxId).toBe("1234567890");
    expect(arg.context.charged).toBe("2628.00 TL (KDV dahil)");
  });

  it("ignores every other add-on", async () => {
    const { handler, email } = setup();
    await handler({
      payload: {
        tenantId: "t1",
        addOnId: "x",
        addOnCode: "plan_pro",
        quantity: 1,
      },
    });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});
