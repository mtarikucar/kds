import {
  DomainRegistrationService,
  toLabel,
} from "./domain-registration.service";

const quote = (domain: string, over: any = {}) => ({
  domain,
  registrable: true,
  tier: "standard",
  currency: "USD",
  registrationCost: 11.17,
  renewalCost: 11.17,
  ...over,
});

function setup(opts: { paid?: boolean; configured?: boolean } = {}) {
  const row: any = {
    id: "t1",
    name: "Lezzet Durağı",
    registeredDomain: null,
    registeredDomainStatus: null,
    registeredDomainError: null,
    registeredDomainAt: null,
    registeredDomainExpiresAt: null,
    registeredDomainAutoRenew: false,
    registeredDomainUpdatedAt: null,
    registeredDomainCostCents: null,
  };
  let addOn: any = opts.paid ? { id: "a1", cancelAtPeriodEnd: false } : null;
  const prisma: any = {
    tenant: {
      findUniqueOrThrow: jest.fn(async () => ({ ...row })),
      findUnique: jest.fn(async () => ({ ...row })),
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async () => []),
      update: jest.fn(async ({ data }: any) => {
        Object.assign(row, data);
        return { ...row };
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const st = where.registeredDomainStatus;
        const ok =
          !st ||
          (typeof st === "string"
            ? row.registeredDomainStatus === st
            : st.in.includes(row.registeredDomainStatus));
        if (!ok) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
    tenantAddOn: { findFirst: jest.fn(async () => addOn) },
    marketplaceAddOn: {
      findFirst: jest.fn(async () => ({ priceCents: 99000 })),
    },
  };
  const cf: any = {
    isConfigured: () => opts.configured ?? true,
    isReady: async () => opts.configured ?? true,
    check: jest.fn(async (names: string[]) => names.map((n) => quote(n))),
    register: jest.fn(async () => ({
      state: "succeeded",
      completed: true,
      expiresAt: new Date("2027-12-20T00:00:00Z"),
      error: null,
    })),
    registrationStatus: jest.fn(async () => null),
    setAutoRenew: jest.fn(async () => undefined),
    ensureZone: jest.fn(async () => "z1"),
    upsertCname: jest.fn(async () => undefined),
  };
  const customDomains: any = {
    target: "domains.hummytummy.com",
    set: jest.fn(async () => ({})),
  };
  const email: any = { sendPlainEmail: jest.fn(async () => true) };
  const svc = new DomainRegistrationService(
    prisma,
    cf,
    customDomains,
    undefined,
    email,
  );
  return {
    svc,
    prisma,
    cf,
    row,
    customDomains,
    email,
    setAddOn: (a: any) => (addOn = a),
  };
}

describe("toLabel", () => {
  it("turns a restaurant name into a domain label", () => {
    expect(toLabel("Lezzet Durağı Çiğköfte")).toBe("lezzet-duragi-cigkofte");
    expect(toLabel("  Ali'nin  Yeri!! ")).toBe("alinin-yeri");
  });
});

describe("DomainRegistrationService", () => {
  it("search lists every offered extension, marking taken and too expensive", async () => {
    const { svc, cf } = setup();
    cf.check.mockImplementationOnce(async (names: string[]) =>
      names.map((n) =>
        n.endsWith(".net")
          ? quote(n, { registrable: false, reason: "domain_unavailable" })
          : n.endsWith(".app")
            ? quote(n, { renewalCost: 40 })
            : quote(n),
      ),
    );
    const res = await svc.search("Lezzet Durağı");
    expect(res.map((r) => r.domain)).toEqual([
      "lezzet-duragi.com",
      "lezzet-duragi.net",
      "lezzet-duragi.org",
      "lezzet-duragi.xyz",
      "lezzet-duragi.app",
    ]);
    expect(res[1]).toEqual({
      domain: "lezzet-duragi.net",
      available: false,
      reason: "taken",
    });
    expect(res[4]).toMatchObject({ available: false, reason: "too_expensive" });
    expect(res[0].available).toBe(true);
  });

  it("puts a typed extension first", async () => {
    const { svc } = setup();
    const res = await svc.search("ali.xyz");
    expect(res[0].domain).toBe("ali.xyz");
  });

  it("never registers before the add-on is paid", async () => {
    const { svc, cf, row } = setup({ paid: false });
    const v = await svc.reserve("t1", "lezzet.com");
    expect(v.status).toBe("RESERVED");
    expect(row.registeredDomain).toBe("lezzet.com");
    expect(cf.register).not.toHaveBeenCalled();
    await svc.register("t1");
    expect(cf.register).not.toHaveBeenCalled();
  });

  it("registers, points DNS and connects the domain once paid", async () => {
    const { svc, cf, row, customDomains, setAddOn } = setup({ paid: false });
    await svc.reserve("t1", "lezzet.com");
    setAddOn({ id: "a1", cancelAtPeriodEnd: false });
    await svc.onPaid("t1");
    expect(cf.register).toHaveBeenCalledWith("lezzet.com");
    expect(row.registeredDomainStatus).toBe("REGISTERED");
    expect(row.registeredDomainAutoRenew).toBe(true);
    expect(row.registeredDomainCostCents).toBe(1117);
    expect(cf.upsertCname).toHaveBeenCalledWith(
      "z1",
      "lezzet.com",
      "domains.hummytummy.com",
    );
    expect(customDomains.set).toHaveBeenCalledWith("t1", "lezzet.com");
  });

  it("registers at once when the owner picks after paying", async () => {
    const { svc, cf, row } = setup({ paid: true });
    await svc.reserve("t1", "lezzet.com");
    expect(cf.register).toHaveBeenCalledTimes(1);
    expect(row.registeredDomainStatus).toBe("REGISTERED");
  });

  it("does not register twice when two triggers race", async () => {
    const { svc, cf, row } = setup({ paid: true });
    row.registeredDomain = "lezzet.com";
    row.registeredDomainStatus = "RESERVED";
    await Promise.all([svc.register("t1"), svc.register("t1")]);
    expect(cf.register).toHaveBeenCalledTimes(1);
  });

  it("refuses to pay more than the cost cap at registration time", async () => {
    const { svc, cf, row, email } = setup({ paid: true });
    row.registeredDomain = "lezzet.com";
    row.registeredDomainStatus = "RESERVED";
    cf.check.mockImplementationOnce(async (n: string[]) => [
      quote(n[0], { registrationCost: 99 }),
    ]);
    await svc.register("t1");
    expect(cf.register).not.toHaveBeenCalled();
    expect(row.registeredDomainStatus).toBe("FAILED");
    expect(email.sendPlainEmail).toHaveBeenCalledWith(
      "admin@hummytummy.com",
      expect.stringContaining("alınamadı"),
      expect.any(String),
    );
  });

  it("leaves an unknown outcome for the sweep instead of retrying", async () => {
    const { svc, cf, row } = setup({ paid: true });
    row.registeredDomain = "lezzet.com";
    row.registeredDomainStatus = "RESERVED";
    cf.register.mockRejectedValueOnce(new Error("timeout"));
    await svc.register("t1");
    expect(row.registeredDomainStatus).toBe("REGISTERING");
    await svc.register("t1");
    expect(cf.register).toHaveBeenCalledTimes(1);
  });

  it("turns Cloudflare auto-renew off when the add-on is cancelled", async () => {
    const { svc, cf, row, setAddOn } = setup({ paid: true });
    Object.assign(row, {
      registeredDomain: "lezzet.com",
      registeredDomainStatus: "REGISTERED",
      registeredDomainAutoRenew: true,
    });
    setAddOn({ id: "a1", cancelAtPeriodEnd: true });
    await svc.syncAutoRenew("t1");
    expect(cf.setAutoRenew).toHaveBeenCalledWith("lezzet.com", false);
    expect(row.registeredDomainAutoRenew).toBe(false);
    setAddOn({ id: "a1", cancelAtPeriodEnd: false });
    await svc.onPaid("t1");
    expect(cf.setAutoRenew).toHaveBeenLastCalledWith("lezzet.com", true);
  });

  it("rejects extensions we do not sell", async () => {
    const { svc } = setup();
    await expect(svc.reserve("t1", "lezzet.com.tr")).rejects.toMatchObject({
      response: expect.objectContaining({ errorCode: "DOMAIN_UNSUPPORTED" }),
    });
  });
});

describe("domain sales gate", () => {
  it("the store takes only pre-orders until Registrar is usable", async () => {
    const { isPreorderOnly } = await import("../../marketplace/preorder.const");
    const off = setup({ configured: false });
    await off.svc.refreshSalesOpen();
    expect(isPreorderOnly("domain_registration")).toBe(true);
    const on = setup({ configured: true });
    await on.svc.refreshSalesOpen();
    expect(isPreorderOnly("domain_registration")).toBe(false);
    expect(isPreorderOnly("custom_domain")).toBe(false);
  });
});
