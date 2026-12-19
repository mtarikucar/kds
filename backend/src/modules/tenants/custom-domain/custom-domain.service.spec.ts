import { CustomDomainService } from "./custom-domain.service";
import { isCustomDomainOrigin } from "../../../common/net/custom-domain-origins";

function setup(configured: boolean) {
  const row: any = {
    id: "t1",
    customDomain: null,
    customDomainStatus: null,
    customDomainProviderId: null,
    customDomainRecords: null,
    customDomainError: null,
    customDomainCheckedAt: null,
  };
  const prisma: any = {
    tenant: {
      findUniqueOrThrow: jest.fn(async () => ({ ...row })),
      findFirst: jest.fn(async () => null),
      count: jest.fn(async () => 0),
      findMany: jest.fn(async () =>
        row.customDomainStatus === "ACTIVE" ? [{ customDomain: row.customDomain }] : [],
      ),
      update: jest.fn(async ({ data }: any) => {
        Object.assign(row, data);
        return { ...row };
      }),
    },
  };
  const cf: any = {
    isConfigured: () => configured,
    create: jest.fn(async () => ({
      id: "cf1",
      status: "pending",
      sslStatus: "pending_validation",
      ownership: { type: "TXT", name: "_cf-custom-hostname.menu.ali.com", value: "abc" },
      errors: [],
    })),
    get: jest.fn(async () => ({ id: "cf1", status: "active", sslStatus: "active", errors: [] })),
    remove: jest.fn(async () => undefined),
  };
  const email: any = { sendPlainEmail: jest.fn(async () => true) };
  return { svc: new CustomDomainService(prisma, cf, email), prisma, cf, row, email };
}

describe("CustomDomainService", () => {
  it("rejects invalid and platform domains with an error code", async () => {
    const { svc } = setup(true);
    await expect(svc.set("t1", "not a domain")).rejects.toMatchObject({
      response: expect.objectContaining({ errorCode: "DOMAIN_INVALID" }),
    });
    await expect(svc.set("t1", "x.hummytummy.com")).rejects.toMatchObject({
      response: expect.objectContaining({ errorCode: "DOMAIN_PLATFORM" }),
    });
  });

  it("refuses a domain another restaurant holds", async () => {
    const { svc, prisma } = setup(true);
    prisma.tenant.findFirst.mockResolvedValueOnce({ id: "t2" });
    await expect(svc.set("t1", "menu.ali.com")).rejects.toMatchObject({
      response: expect.objectContaining({ errorCode: "DOMAIN_TAKEN" }),
    });
  });

  it("stops serving a domain once the paid add-on lapses", async () => {
    const { prisma, cf } = setup(true);
    const ent: any = {
      getForTenant: jest.fn(async () => ({ features: { customDomain: false } })),
    };
    const svc = new CustomDomainService(prisma, cf, undefined, ent);
    prisma.tenant.findFirst.mockResolvedValueOnce({ id: "t1" });
    expect(await svc.tenantIdForHost("menu.ali.com")).toBeNull();
    ent.getForTenant.mockResolvedValueOnce({ features: { customDomain: true } });
    prisma.tenant.findFirst.mockResolvedValueOnce({ id: "t1" });
    expect(await svc.tenantIdForHost("menu.ali.com")).toBe("t1");
  });

  it("stops at the free Cloudflare limit and warns before reaching it", async () => {
    const { svc, prisma, cf, email } = setup(true);
    prisma.tenant.count.mockResolvedValueOnce(100);
    await expect(svc.set("t1", "menu.ali.com")).rejects.toMatchObject({
      response: expect.objectContaining({ errorCode: "DOMAIN_LIMIT" }),
    });
    expect(cf.create).not.toHaveBeenCalled();

    prisma.tenant.count.mockResolvedValueOnce(5);
    await svc.set("t1", "menu.ali.com");
    expect(email.sendPlainEmail).not.toHaveBeenCalled();

    const near = setup(true);
    near.prisma.tenant.count.mockResolvedValueOnce(89);
    await near.svc.set("t1", "menu.veli.com");
    expect(near.email.sendPlainEmail).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("90/100"),
      expect.any(String),
    );
  });

  it("registers with Cloudflare, shows CNAME + TXT, then goes ACTIVE on check", async () => {
    const { svc, cf, row } = setup(true);
    // Fresh checkedAt keeps get() from re-checking inside set().
    const v = await svc.set("t1", "https://Menu.Ali.com/");
    expect(cf.create).toHaveBeenCalledWith("menu.ali.com");
    expect(v.status).toBe("PENDING");
    expect(v.records.map((r) => r.type)).toEqual(["CNAME", "TXT"]);
    expect(v.records[0]).toMatchObject({ name: "menu.ali.com", value: "domains.hummytummy.com" });
    expect(isCustomDomainOrigin("https://menu.ali.com")).toBe(false);

    const after = await svc.check("t1");
    expect(after.status).toBe("ACTIVE");
    expect(after.records.map((r) => r.type)).toEqual(["CNAME"]);
    expect(row.customDomainError).toBeNull();
    expect(isCustomDomainOrigin("https://menu.ali.com")).toBe(true);

    await svc.remove("t1");
    expect(cf.remove).toHaveBeenCalledWith("cf1");
    expect(isCustomDomainOrigin("https://menu.ali.com")).toBe(false);
  });

  it("without platform keys it saves the domain as pending with the CNAME step", async () => {
    const { svc, cf } = setup(false);
    const v = await svc.set("t1", "siparis.ali.com");
    expect(cf.create).not.toHaveBeenCalled();
    expect(v).toMatchObject({ domain: "siparis.ali.com", status: "PENDING", providerReady: false });
    expect(v.records).toHaveLength(1);
  });
});
