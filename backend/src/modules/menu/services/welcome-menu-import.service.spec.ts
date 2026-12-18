import { WelcomeMenuImportService } from "./welcome-menu-import.service";

describe("WelcomeMenuImportService", () => {
  const prisma = {
    tenant: { findUnique: jest.fn(), updateMany: jest.fn() },
  };
  const svc = new WelcomeMenuImportService(prisma as any);

  beforeEach(() => jest.clearAllMocks());

  it("is available until the tenant spends it", async () => {
    prisma.tenant.findUnique.mockResolvedValueOnce({
      welcomeMenuImportUsedAt: null,
    });
    await expect(svc.isAvailable("t1")).resolves.toBe(true);
    prisma.tenant.findUnique.mockResolvedValueOnce({
      welcomeMenuImportUsedAt: new Date(),
    });
    await expect(svc.isAvailable("t1")).resolves.toBe(false);
  });

  it("claims atomically: only an unused allowance can be taken", async () => {
    prisma.tenant.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(svc.take("t1")).resolves.toBe(true);
    expect(prisma.tenant.updateMany).toHaveBeenCalledWith({
      where: { id: "t1", welcomeMenuImportUsedAt: null },
      data: { welcomeMenuImportUsedAt: expect.any(Date) },
    });
    prisma.tenant.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(svc.take("t1")).resolves.toBe(false);
  });

  it("runs the free path when the allowance is there, and never the paid one", async () => {
    prisma.tenant.updateMany.mockResolvedValueOnce({ count: 1 });
    const free = jest.fn().mockResolvedValue("draft");
    const paid = jest.fn();
    await expect(svc.runFreeOr("t1", free, paid)).resolves.toBe("draft");
    expect(paid).not.toHaveBeenCalled();
  });

  it("gives the allowance back when the free parse fails", async () => {
    prisma.tenant.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 });
    const free = jest.fn().mockRejectedValue(new Error("model down"));
    await expect(svc.runFreeOr("t1", free, jest.fn())).rejects.toThrow(
      "model down",
    );
    expect(prisma.tenant.updateMany).toHaveBeenLastCalledWith({
      where: { id: "t1" },
      data: { welcomeMenuImportUsedAt: null },
    });
  });

  it("falls through to the paid path once the allowance is spent", async () => {
    prisma.tenant.updateMany.mockResolvedValueOnce({ count: 0 });
    const paid = jest.fn().mockResolvedValue("paid-draft");
    await expect(svc.runFreeOr("t1", jest.fn(), paid)).resolves.toBe(
      "paid-draft",
    );
  });
});
