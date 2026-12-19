import { CustomerAppService } from "./customer-app.service";

function svc(settings: any, tenant: any = {}) {
  const prisma: any = {
    posSettings: { findFirst: jest.fn(async () => ({ customerAppSettings: settings })) },
    tenant: {
      findFirst: jest.fn(async () => ({
        id: "t1",
        name: "Ali Burger",
        subdomain: "aliburger",
        customDomain: "menu.ali.com",
        customDomainStatus: "ACTIVE",
        ...tenant,
      })),
    },
  };
  return new CustomerAppService(prisma);
}

const on = { enabled: true, name: "Ali Burger", themeColor: "#E11D48" };
const api = "https://hummytummy.com/api";

describe("CustomerAppService.manifest", () => {
  const prevEnv = process.env.NODE_ENV;
  beforeAll(() => (process.env.NODE_ENV = "production"));
  afterAll(() => (process.env.NODE_ENV = prevEnv));

  it("is not served until published", async () => {
    await expect(svc({ enabled: false }).manifest("t1", "https://hummytummy.com", api)).rejects.toThrow();
  });

  it("scopes to the restaurant on the platform host", async () => {
    const m = await svc(on).manifest("t1", "https://hummytummy.com", api);
    expect(m.start_url).toBe("https://hummytummy.com/qr-menu/t1?source=app");
    expect(m.scope).toBe("https://hummytummy.com/qr-menu/t1");
    expect(m.theme_color).toBe("#E11D48");
    expect(m.icons[0].src).toMatch(/^https:\/\/hummytummy\.com\/api\/customer-public\/app\/t1\/icon-192\.png\?v=/);
  });

  it("uses the whole site on the restaurant's subdomain or active own domain", async () => {
    expect((await svc(on).manifest("t1", "https://aliburger.hummytummy.com", api)).scope).toBe(
      "https://aliburger.hummytummy.com/",
    );
    expect((await svc(on).manifest("t1", "https://menu.ali.com", api)).start_url).toBe(
      "https://menu.ali.com/?source=app",
    );
  });

  it("ignores forged, foreign or inactive origins", async () => {
    for (const o of ["https://evil.com", "http://hummytummy.com", "https://other.hummytummy.com", "nonsense"]) {
      expect((await svc(on).manifest("t1", o, api)).start_url).toBe(
        `${(process.env.FRONTEND_URL || "https://hummytummy.com").replace(/\/+$/, "")}/qr-menu/t1?source=app`,
      );
    }
    const pending = svc(on, { customDomainStatus: "PENDING" });
    expect((await pending.manifest("t1", "https://menu.ali.com", api)).start_url).not.toContain("menu.ali.com");
  });
});
