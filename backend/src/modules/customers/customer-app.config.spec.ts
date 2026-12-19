import { appUrls, letterIconSvg, resolveCustomerAppConfig } from "./customer-app.config";

describe("resolveCustomerAppConfig", () => {
  it("defaults and sanitises", () => {
    const c = resolveCustomerAppConfig({
      enabled: true,
      name: "  Ali'nin   <b>Burger</b>  Evi  ",
      shortName: "Ali Burger Evi Uzun",
      themeColor: "#abcdef",
      backgroundColor: "red",
      iconPath: "../../etc/passwd",
      shortcuts: { orders: false },
    });
    expect(c.name).toBe("Ali'nin bBurger/b Evi");
    expect(c.shortName).toHaveLength(12);
    expect(c.themeColor).toBe("#ABCDEF");
    expect(c.backgroundColor).toBe("#FFFFFF");
    expect(c.iconPath).toBeNull();
    expect(c.shortcuts).toEqual({ orders: false, loyalty: true });
    expect(resolveCustomerAppConfig(null).enabled).toBe(false);
    expect(resolveCustomerAppConfig({ iconPath: "uploads/app-icons/t-1.png" }).iconPath).toBe(
      "uploads/app-icons/t-1.png",
    );
  });
});

describe("appUrls", () => {
  it("scopes the app to the restaurant on the platform host", () => {
    expect(appUrls("https://hummytummy.com", "t1", true)).toEqual({
      start: "https://hummytummy.com/qr-menu/t1?source=app",
      scope: "https://hummytummy.com/qr-menu/t1",
      orders: "https://hummytummy.com/qr-menu/t1/orders",
      loyalty: "https://hummytummy.com/qr-menu/t1/loyalty",
    });
  });
  it("uses the whole site on the restaurant's own host", () => {
    expect(appUrls("https://menu.ali.com", "t1", false)).toMatchObject({
      start: "https://menu.ali.com/?source=app",
      scope: "https://menu.ali.com/",
      orders: "https://menu.ali.com/orders",
    });
  });
});

describe("letterIconSvg", () => {
  it("draws the first letter (Turkish upper-case)", () => {
    expect(letterIconSvg("istanbul kebap", "#F97316", 192)).toContain(">İ</text>");
  });
});
