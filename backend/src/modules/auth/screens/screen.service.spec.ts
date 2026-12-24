import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { ConnectScreenDto } from "./screen.dto";
import { ScreenService } from "./screen.service";

function setup(device: Record<string, unknown> | null, claimed = 1) {
  const prisma: any = {
    device: {
      findUnique: jest.fn().mockResolvedValue(
        device && {
          id: "d1",
          tenantId: "t1",
          branchId: "b1",
          kind: "kds_screen",
          name: null,
          status: "unprovisioned",
          pairCodeExpiresAt: new Date(Date.now() + 60_000),
          tenant: { status: "ACTIVE" },
          branch: { status: "active" },
          ...device,
        },
      ),
      updateMany: jest.fn().mockResolvedValue({ count: claimed }),
    },
    user: {
      create: jest.fn(({ data }: any) =>
        Promise.resolve({ id: "u1", ...data }),
      ),
    },
  };
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));
  const tokens: any = {
    generateTokens: jest.fn().mockResolvedValue({ accessToken: "a" }),
  };
  const demo: any = { isDemoTenant: jest.fn().mockResolvedValue(false) };
  return { prisma, tokens, demo, svc: new ScreenService(prisma, tokens, demo) };
}

describe("ScreenService.connect", () => {
  it.each([
    ["kds_screen", "KITCHEN"],
    ["tablet_waiter", "WAITER"],
  ])("signs a %s in as %s of its own branch", async (kind, role) => {
    const { svc, prisma, tokens } = setup({ kind, name: "Bahçe" });
    const res = await svc.connect("ABC123");
    expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({
      role,
      firstName: "Bahçe",
      authProvider: "device",
      tenantId: "t1",
      primaryBranchId: "b1",
    });
    expect(tokens.generateTokens).toHaveBeenCalled();
    expect(res.screen).toEqual({ id: "d1", kind, name: "Bahçe" });
  });

  it.each([
    ["unknown code", null],
    ["expired code", { pairCodeExpiresAt: new Date(Date.now() - 1) }],
    ["a kind that is not a screen", { kind: "receipt_printer" }],
    ["a removed device", { status: "retired" }],
    ["a closed branch", { branch: { status: "archived" } }],
    ["a suspended restaurant", { tenant: { status: "SUSPENDED" } }],
  ])("refuses %s without making an account", async (_n, device) => {
    const { svc, prisma } = setup(device as any);
    await expect(svc.connect("ABC123")).rejects.toThrow(NotFoundException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("gives a code to only one of two screens typing it", async () => {
    const { svc, prisma, tokens } = setup({}, 0);
    await expect(svc.connect("ABC123")).rejects.toThrow(NotFoundException);
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(tokens.generateTokens).not.toHaveBeenCalled();
  });

  it("refuses the open demo restaurant", async () => {
    const { svc, demo, prisma } = setup({});
    demo.isDemoTenant.mockResolvedValue(true);
    await expect(svc.connect("ABC123")).rejects.toThrow(ForbiddenException);
    expect(prisma.device.updateMany).not.toHaveBeenCalled();
  });
});

describe("ConnectScreenDto", () => {
  it("takes the code the way people type it", () => {
    expect(plainToInstance(ConnectScreenDto, { code: " a4f-9k2 " }).code).toBe(
      "A4F9K2",
    );
  });
});
