import { isApexLike, normalizeDomain } from "./custom-domain.util";

describe("normalizeDomain", () => {
  it("accepts and normalises hostnames and pasted URLs", () => {
    expect(normalizeDomain("Menu.Restoran.com")).toEqual({ domain: "menu.restoran.com" });
    expect(normalizeDomain(" https://menu.restoran.com.tr/menu?x=1 ")).toEqual({
      domain: "menu.restoran.com.tr",
    });
    expect(normalizeDomain("siparis.cafe-ali.com.")).toEqual({ domain: "siparis.cafe-ali.com" });
  });

  it("rejects junk, IPs and the platform's own domain", () => {
    expect(normalizeDomain("restoran")).toEqual({ error: "DOMAIN_INVALID" });
    expect(normalizeDomain("1.2.3.4")).toEqual({ error: "DOMAIN_INVALID" });
    expect(normalizeDomain("-x.restoran.com")).toEqual({ error: "DOMAIN_INVALID" });
    expect(normalizeDomain("a_b.restoran.com")).toEqual({ error: "DOMAIN_INVALID" });
    expect(normalizeDomain("demo.hummytummy.com")).toEqual({ error: "DOMAIN_PLATFORM" });
    expect(normalizeDomain("hummytummy.com")).toEqual({ error: "DOMAIN_PLATFORM" });
    expect(normalizeDomain(`${"a".repeat(250)}.com`)).toEqual({ error: "DOMAIN_TOO_LONG" });
  });
});

describe("isApexLike", () => {
  it("spots bare domains", () => {
    expect(isApexLike("restoran.com")).toBe(true);
    expect(isApexLike("restoran.com.tr")).toBe(true);
    expect(isApexLike("menu.restoran.com")).toBe(false);
    expect(isApexLike("menu.restoran.com.tr")).toBe(false);
  });
});
