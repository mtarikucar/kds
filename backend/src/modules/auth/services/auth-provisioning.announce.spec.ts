import { AuthProvisioningService } from "./auth-provisioning.service";

describe("AuthProvisioningService.announceNewTenant", () => {
  const tenant = {
    name: "Kebapçı Ali",
    subdomain: "kebapci-ali",
    createdAt: new Date("2026-12-13T10:00:00Z"),
  };
  const admin = {
    firstName: "Ali",
    lastName: "Veli",
    email: "ali@example.com",
    phone: "+905551112233",
  };

  function make(sendEmail = jest.fn().mockResolvedValue(true)) {
    const prisma = {
      tenant: { findUnique: jest.fn().mockResolvedValue(tenant) },
      user: { findFirst: jest.fn().mockResolvedValue(admin) },
    };
    const svc = new AuthProvisioningService(prisma as any, undefined, {
      sendEmail,
    } as any);
    return { svc, sendEmail, prisma };
  }

  it("emails the operator the new restaurant's contact details", async () => {
    const { svc, sendEmail } = make();
    await svc.announceNewTenant("t1", "e-posta");
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const arg = sendEmail.mock.calls[0][0];
    expect(arg.template).toBe("new-signup-admin");
    expect(arg.subject).toContain("Kebapçı Ali");
    expect(arg.context).toMatchObject({
      restaurantName: "Kebapçı Ali",
      email: "ali@example.com",
      phone: "+905551112233",
      via: "e-posta",
    });
  });

  it("sends the owner a welcome email that links to quick setup", async () => {
    const { svc, sendEmail } = make();
    await svc.announceNewTenant("t1", "e-posta");
    const welcome = sendEmail.mock.calls[1][0];
    expect(welcome.template).toBe("welcome");
    expect(welcome.to).toBe("ali@example.com");
    expect(welcome.context.setupLink).toMatch(/\/setup$/);
    expect(welcome.context.restaurantName).toBe("Kebapçı Ali");
  });

  it("never throws when sending fails", async () => {
    const { svc } = make(jest.fn().mockRejectedValue(new Error("smtp down")));
    await expect(
      svc.announceNewTenant("t1", "e-posta"),
    ).resolves.toBeUndefined();
  });

  it("does nothing without a mailer", async () => {
    const svc = new AuthProvisioningService({} as any);
    await expect(
      svc.announceNewTenant("t1", "e-posta"),
    ).resolves.toBeUndefined();
  });
});
