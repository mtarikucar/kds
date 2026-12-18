import {
  PRO_TRIAL_DAYS,
  PRO_TRIAL_SOURCE,
  proTrialEndsAt,
  proTrialGrants,
} from "./pro-trial";
import { AuthProvisioningService } from "../auth/services/auth-provisioning.service";

describe("14-day Pro trial", () => {
  const now = new Date("2026-12-18T10:00:00.000Z");

  it("lasts 14 days", () => {
    expect(PRO_TRIAL_DAYS).toBe(14);
    expect(proTrialEndsAt(now).toISOString()).toBe("2027-01-01T10:00:00.000Z");
  });

  it("opens the Standart and Pro features, never the licence itself", () => {
    const grants = proTrialGrants(now);
    const keys = grants.map((g) => g.key);
    for (const k of [
      "feature.advancedReports",
      "feature.reservationSystem",
      "feature.personnelManagement",
      "feature.inventoryTracking",
      "feature.aiContentGeneration",
      "feature.apiAccess",
      "feature.deliveryIntegration",
      "integration.delivery",
    ]) {
      expect(keys).toContain(k);
    }
    expect(keys).not.toContain("feature.license");
    expect(keys).not.toContain("feature.prioritySupport");
    expect(keys).not.toContain("integration.fiscal");
  });

  it("is time-boxed on every row", () => {
    for (const g of proTrialGrants(now)) {
      expect(g.validUntil?.toISOString()).toBe("2027-01-01T10:00:00.000Z");
      expect(g.scope).toBe("tenant");
    }
  });

  it("is written under its own source at signup", async () => {
    const entitlements = { setGrantsForSource: jest.fn() };
    const svc = new AuthProvisioningService(
      {} as any,
      undefined,
      undefined,
      entitlements as any,
    );
    await svc.projectNewTenant("t-1");
    expect(entitlements.setGrantsForSource).toHaveBeenCalledWith(
      "t-1",
      PRO_TRIAL_SOURCE,
      expect.arrayContaining([
        expect.objectContaining({ key: "feature.inventoryTracking" }),
      ]),
    );
  });

  it("never fails a signup when the grant write fails", async () => {
    const entitlements = {
      setGrantsForSource: jest.fn().mockRejectedValue(new Error("db down")),
    };
    const svc = new AuthProvisioningService(
      {} as any,
      undefined,
      undefined,
      entitlements as any,
    );
    await expect(svc.projectNewTenant("t-1")).resolves.toBeUndefined();
  });
});

describe("existing-tenant trial backfill migration", () => {
  it("grants exactly the keys a new signup's trial grants", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { readFileSync } = require("fs");
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { join } = require("path");
    const sql: string = readFileSync(
      join(
        __dirname,
        "../../../prisma/migrations/20261218240000_starter_package/migration.sql",
      ),
      "utf8",
    );
    const block = sql.slice(
      sql.indexOf("TRIAL_KEYS_BEGIN"),
      sql.indexOf("TRIAL_KEYS_END"),
    );
    const keys = [...block.matchAll(/\('([a-zA-Z.]+)', '/g)].map((m) => m[1]);
    expect(keys.sort()).toEqual(
      proTrialGrants(new Date())
        .map((g) => g.key)
        .sort(),
    );
    expect(keys).toContain("feature.coreAccess");
  });
});
