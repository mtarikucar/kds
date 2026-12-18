import { HttpException } from "@nestjs/common";
import {
  PackageAccessGuard,
  isAllowlistedWrite,
  isSettlingWrite,
} from "./package-access.guard";

function ctx(req: any) {
  return {
    getType: () => "http",
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

describe("PackageAccessGuard (no free package after the trial)", () => {
  const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
  const features = (f: Record<string, boolean>) => ({
    getForTenant: jest.fn().mockResolvedValue({ features: f }),
  });
  const post = (url: string) => ({
    method: "POST",
    originalUrl: url,
    user: { tenantId: "t-1" },
  });

  it("lets a trial or paying tenant write", async () => {
    for (const f of [
      { "feature.coreAccess": true },
      { "feature.license": true },
    ]) {
      const g = new PackageAccessGuard(reflector as any, features(f) as any);
      await expect(g.canActivate(ctx(post("/api/orders")))).resolves.toBe(true);
    }
  });

  it("refuses a lapsed tenant's write with 402 PACKAGE_REQUIRED", async () => {
    const g = new PackageAccessGuard(reflector as any, features({}) as any);
    const err = await g
      .canActivate(ctx(post("/api/orders")))
      .catch((e) => e as HttpException);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(402);
    expect((err as HttpException).getResponse()).toMatchObject({
      code: "PACKAGE_REQUIRED",
    });
  });

  it("lets a lapsed tenant close bills that were already open", async () => {
    const g = new PackageAccessGuard(reflector as any, features({}) as any);
    for (const url of [
      "/api/orders/o-1/payments",
      "/api/orders/o-1/payments/split",
      "/api/orders/o-1/payments/items",
      "/api/kds/orders/o-1/status",
      "/api/kds/order-items/i-1/status",
      "/api/orders/sync-table-statuses",
      "/api/tables/t-9/status",
      "/api/self-pay/bank-unresolved/SPabc/paid",
    ]) {
      await expect(g.canActivate(ctx(post(url)))).resolves.toBe(true);
    }
    await expect(
      g.canActivate(
        ctx({
          method: "PATCH",
          originalUrl: "/api/orders/o-1/status",
          user: { tenantId: "t-1" },
        }),
      ),
    ).resolves.toBe(true);
  });

  it("still refuses new orders, edits and write-offs after the lock", () => {
    expect(isSettlingWrite("/api/orders")).toBe(false);
    expect(isSettlingWrite("/api/orders/o-1")).toBe(false);
    expect(isSettlingWrite("/api/orders/o-1/payments/write-off")).toBe(false);
    expect(isSettlingWrite("/api/orders/o-1/payments/deposit")).toBe(false);
    expect(isSettlingWrite("/api/menu/products")).toBe(false);
    expect(isSettlingWrite("/api/orders/o-1/payments?x=1")).toBe(true);
  });

  it("keeps reads open so a lapsed tenant still sees its data", async () => {
    const g = new PackageAccessGuard(reflector as any, features({}) as any);
    await expect(
      g.canActivate(
        ctx({
          method: "GET",
          originalUrl: "/api/reports/sales",
          user: { tenantId: "t-1" },
        }),
      ),
    ).resolves.toBe(true);
  });

  it("keeps buying a package, auth and account closure open", async () => {
    const g = new PackageAccessGuard(reflector as any, features({}) as any);
    for (const url of [
      "/api/v1/checkout/intents",
      "/api/v1/payments/paytr/callback",
      "/api/auth/logout",
      "/api/privacy/closure",
    ]) {
      await expect(g.canActivate(ctx(post(url)))).resolves.toBe(true);
    }
  });

  it("does not touch tenant-less (superadmin) or public requests", async () => {
    const svc = features({});
    const g = new PackageAccessGuard(reflector as any, svc as any);
    await expect(
      g.canActivate(
        ctx({ method: "POST", originalUrl: "/api/orders", user: {} }),
      ),
    ).resolves.toBe(true);
    const pub = { getAllAndOverride: jest.fn().mockReturnValue(true) };
    const g2 = new PackageAccessGuard(pub as any, svc as any);
    await expect(g2.canActivate(ctx(post("/api/orders")))).resolves.toBe(true);
    expect(svc.getForTenant).not.toHaveBeenCalled();
  });

  it("matches allowlist prefixes on path segments only", () => {
    expect(isAllowlistedWrite("/api/v1/checkout")).toBe(true);
    expect(isAllowlistedWrite("/api/v1/checkout?x=1")).toBe(true);
    expect(isAllowlistedWrite("/api/v1/checkoutx")).toBe(false);
    expect(isAllowlistedWrite("/api/orders")).toBe(false);
  });
});
