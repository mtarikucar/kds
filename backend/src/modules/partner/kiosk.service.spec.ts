import { NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createHash } from "crypto";
import { KioskService, KIOSK_KEY_PREFIX } from "./kiosk.service";

describe("KioskService", () => {
  let prisma: any;
  let screens: any;
  let svc: KioskService;

  beforeEach(() => {
    prisma = {
      partnerApiKey: { findFirst: jest.fn(), create: jest.fn() },
      branch: { findFirst: jest.fn() },
      screenSession: { findFirst: jest.fn(), findMany: jest.fn() },
    };
    screens = {
      mint: jest
        .fn()
        .mockResolvedValue({ screenToken: "s", refreshToken: "r" }),
      refresh: jest.fn().mockResolvedValue({ screenToken: "s2" }),
      revoke: jest.fn(),
    };
    svc = new KioskService(prisma, screens);
  });

  it("creates the built-in kiosk key once and mints a branch session with kiosk scopes", async () => {
    prisma.partnerApiKey.findFirst.mockResolvedValue(null);
    prisma.partnerApiKey.create.mockImplementation(async ({ data }: any) => ({
      id: "k1",
      tenantId: data.tenantId,
      scopes: data.scopes,
      allowedBranchIds: [],
      keyId: data.keyId,
    }));
    await svc.start("t1", "b1");
    const created = prisma.partnerApiKey.create.mock.calls[0][0].data;
    expect(created.keyId.startsWith(KIOSK_KEY_PREFIX)).toBe(true);
    expect(created.scopes).toEqual([
      "menu:read",
      "orders:write",
      "orders:read",
    ]);
    expect(screens.mint).toHaveBeenCalledWith(
      expect.objectContaining({ id: "k1" }),
      { branchId: "b1", scopes: ["menu:read", "orders:write", "orders:read"] },
    );
  });

  it("reuses the existing key and falls back to the first branch", async () => {
    prisma.partnerApiKey.findFirst.mockResolvedValue({
      id: "k1",
      tenantId: "t1",
      scopes: [],
      allowedBranchIds: [],
    });
    prisma.branch.findFirst.mockResolvedValue({ id: "b-main" });
    await svc.start("t1", null);
    expect(prisma.partnerApiKey.create).not.toHaveBeenCalled();
    expect(screens.mint.mock.calls[0][1].branchId).toBe("b-main");
  });

  it("refreshes only sessions of the kiosk key", async () => {
    const hash = createHash("sha256").update("rt").digest("hex");
    prisma.screenSession.findFirst.mockResolvedValueOnce({
      partnerApiKey: {
        id: "k1",
        tenantId: "t1",
        scopes: [],
        allowedBranchIds: [],
        keyId: "pk_live_x",
        status: "active",
      },
    });
    await expect(svc.refresh("rt")).rejects.toThrow(UnauthorizedException);
    expect(
      prisma.screenSession.findFirst.mock.calls[0][0].where.refreshTokenHash,
    ).toBe(hash);

    prisma.screenSession.findFirst.mockResolvedValueOnce({
      partnerApiKey: {
        id: "k1",
        tenantId: "t1",
        scopes: [],
        allowedBranchIds: [],
        keyId: "pk_kiosk_x",
        status: "active",
      },
    });
    await svc.refresh("rt");
    expect(screens.refresh).toHaveBeenCalledWith(
      expect.objectContaining({ id: "k1" }),
      "rt",
    );
  });

  it("revokes only kiosk sessions of the tenant", async () => {
    prisma.screenSession.findFirst.mockResolvedValueOnce(null);
    await expect(svc.revoke("t1", "s1")).rejects.toThrow(NotFoundException);
    prisma.screenSession.findFirst.mockResolvedValueOnce({ id: "s1" });
    await svc.revoke("t1", "s1");
    expect(screens.revoke).toHaveBeenCalledWith("t1", "s1");
  });
});
