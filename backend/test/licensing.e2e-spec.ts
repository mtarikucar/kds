import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/prisma/prisma.service";
import { bootHttpApp, resetDb, seedLiveTenant, loginAs } from "./helpers/e2e-db";
import {
  grantLicence,
  ownProduct,
  project,
  upsertProduct,
} from "./helpers/e2e-entitlements";
import { ALACARTE_CATALOG_BY_CODE } from "../src/modules/marketplace/alacarte-catalog.const";

/**
 * The licence rule, end to end, on a real database through the real guard
 * chain.
 *
 * This is the property the whole v3.3.0 commercial model rests on, and it is
 * not expressible in a unit test: the grant has to travel catalog row →
 * ownership row → projector → feature_entitlements → EntitlementGuard → HTTP
 * status. Every link is a place it has silently broken before — a fixture
 * granting through a dead plan column, a projector that read ownership but
 * ignored `requiresLicense`, a guard registered in the wrong module.
 *
 * Four things have to hold:
 *   1. buying nothing still gets you the whole free core, unlimited;
 *   2. a paid module without a licence is refused, with an offer attached;
 *   3. owning the module is not enough — the licence has to be live;
 *   4. when the licence lapses the module goes dark WITHOUT losing ownership,
 *      and comes back when the licence does.
 */
describe("Licensing gate (HTTP, real DB, real guards)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tenant: Awaited<ReturnType<typeof seedLiveTenant>>;
  let token: string;

  const PERSONNEL_ROUTE = "/api/personnel/shift-templates";

  // ONE tenant, ONE login for the whole file. `/api/auth/login` is throttled
  // at 5/min per IP — a login per test trips it and the suite starts failing
  // on 429s that have nothing to do with entitlement. Ownership is what varies
  // between these tests, so it is ownership that gets reset, not the tenant.
  beforeAll(async () => {
    ({ app, prisma } = await bootHttpApp());
    await resetDb(prisma);
    tenant = await seedLiveTenant(prisma);
    await project(app, tenant.tenantId);
    token = await loginAs(app, tenant.email, tenant.password);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // Back to "has bought nothing", then re-project so the entitlement cache
    // reflects it (projectTenant invalidates).
    await prisma.tenantAddOn.deleteMany({ where: { tenantId: tenant.tenantId } });
    await project(app, tenant.tenantId);
  });

  async function personnelModule() {
    return upsertProduct(prisma, {
      code: "module_personnel",
      name: "Personel Yönetimi",
      kind: "module",
      priceCents: 99_000,
      grants: { "feature.personnelManagement": true },
      requiresLicense: true,
    });
  }

  const get = (token: string, branchId: string, route: string) =>
    request(app.getHttpServer())
      .get(route)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Branch-Id", branchId);

  it("gives the free core to a tenant that has bought nothing", async () => {
    // No licence, no products, no plan. Tables are core, and core is free and
    // unlimited — under the tier model this same tenant was capped at 5.
    await get(token, tenant.branchId, "/api/tables").expect(200);
  });

  it("refuses a paid module to an unlicensed tenant and says what to buy", async () => {
    await personnelModule();
    await project(app, tenant.tenantId);

    const res = await get(token, tenant.branchId, PERSONNEL_ROUTE).expect(403);

    // A bare 403 makes the customer call support. The body carries the
    // requirement and the cheapest product that satisfies it, which is what
    // the upsell renders — and it comes from the same catalog read checkout
    // prices from, so the number shown is the number charged.
    // The payload rides in `actionable`: the global filter rebuilds every
    // error body from a fixed shape, so anything the exception attaches has to
    // be explicitly carried. It was not, and the resolved offer — a catalog
    // read plus a proration, computed on every single denial — never left the
    // process.
    expect(res.body.actionable).toMatchObject({
      requirement: expect.objectContaining({ key: "feature.personnelManagement" }),
      licenseRequired: true,
    });
    expect(res.body.actionable.offer).toMatchObject({
      code: "module_personnel",
      annualPriceCents: 99_000,
    });
  });

  it("still refuses when the module is OWNED but no licence is live", async () => {
    // The rule that makes the licence a real prerequisite rather than a
    // suggestion. Ownership alone must not open the gate.
    const module = await personnelModule();
    await ownProduct(prisma, tenant.tenantId, module.id);
    await project(app, tenant.tenantId);

    await get(token, tenant.branchId, PERSONNEL_ROUTE).expect(403);
  });

  it("opens the gate once the licence and the module are both live", async () => {
    const module = await personnelModule();
    await grantLicence(prisma, tenant.tenantId);
    await ownProduct(prisma, tenant.tenantId, module.id);
    await project(app, tenant.tenantId);

    await get(token, tenant.branchId, PERSONNEL_ROUTE).expect(200);
  });

  it("keeps the module live while the licence is inside its grace window", async () => {
    // Manual renewal + 7 days of grace: an account that has not paid yet on
    // the anniversary morning must not lose its modules that morning.
    const module = await personnelModule();
    await grantLicence(prisma, tenant.tenantId, {
      status: "past_due",
      periodEnd: new Date(Date.now() - 2 * 24 * 3600 * 1000),
    });
    await ownProduct(prisma, tenant.tenantId, module.id);
    await project(app, tenant.tenantId);

    await get(token, tenant.branchId, PERSONNEL_ROUTE).expect(200);
  });

  it("darkens the module when the licence expires, WITHOUT deleting ownership", async () => {
    const module = await personnelModule();
    const licence = await grantLicence(prisma, tenant.tenantId);
    await ownProduct(prisma, tenant.tenantId, module.id);
    await project(app, tenant.tenantId);
    await get(token, tenant.branchId, PERSONNEL_ROUTE).expect(200);

    // Licence lapses past grace.
    await prisma.tenantAddOn.update({
      where: { id: licence.id },
      data: {
        status: "expired",
        currentPeriodEnd: new Date(Date.now() - 30 * 24 * 3600 * 1000),
      },
    });
    await project(app, tenant.tenantId);

    await get(token, tenant.branchId, PERSONNEL_ROUTE).expect(403);

    // The promise made to the customer: nothing is deleted. The module is
    // still owned, so paying restores it instead of re-buying it.
    const stillOwned = await prisma.tenantAddOn.findFirst({
      where: { tenantId: tenant.tenantId, addOnId: module.id },
    });
    expect(stillOwned?.status).toBe("active");

    // And the free core never went dark with it.
    await get(token, tenant.branchId, "/api/tables").expect(200);
  });

  it("restores the module when the licence is renewed — no repurchase", async () => {
    const module = await personnelModule();
    const licence = await grantLicence(prisma, tenant.tenantId, {
      status: "expired",
      periodEnd: new Date(Date.now() - 30 * 24 * 3600 * 1000),
    });
    await ownProduct(prisma, tenant.tenantId, module.id);
    await project(app, tenant.tenantId);
    await get(token, tenant.branchId, PERSONNEL_ROUTE).expect(403);

    await prisma.tenantAddOn.update({
      where: { id: licence.id },
      data: {
        status: "active",
        currentPeriodEnd: new Date(Date.now() + 365 * 24 * 3600 * 1000),
      },
    });
    await project(app, tenant.tenantId);

    await get(token, tenant.branchId, PERSONNEL_ROUTE).expect(200);
  });

  it("publishes a price list with no monthly cadence in it", async () => {
    // v3.3.0 shipped with the previous catalog still published, so the public
    // price list advertised eight MONTHLY products next to the annual ones —
    // and the pricer sold them as flat one-time charges. Nothing non-annual
    // and non-oneTime may ever appear here again.
    await upsertProduct(prisma, {
      code: "module_personnel",
      kind: "module",
      grants: { "feature.personnelManagement": true },
    });
    await prisma.marketplaceAddOn.create({
      data: {
        code: "legacy_monthly_thing",
        name: "Legacy",
        kind: "SOFTWARE",
        billing: "MONTHLY",
        priceCents: 4_999,
        grants: {},
        status: "archived",
      },
    });

    const res = await request(app.getHttpServer())
      .get("/api/v1/catalog/pricing")
      .expect(200);

    expect(res.body.products.length).toBeGreaterThan(0);
    for (const product of res.body.products) {
      expect(["annual", "oneTime"]).toContain(product.billing);
    }
  });
});

/**
 * The delivery package, end to end.
 *
 * Two claims are only checkable here. First, that ONE purchase lights up all
 * four vendors — the observable proof that Migros needed no SKU of its own,
 * which is the whole argument for collapsing three products into one. Second,
 * that Semt is refused at the DTO before any config row can exist, because
 * the enum now contains it and @IsEnum would have waved it straight through.
 *
 * The fixture is sourced from the REAL catalog (`ALACARTE_CATALOG_BY_CODE`),
 * not a hand-written literal. A hand-rolled `{ code: "delivery_platforms",
 * grants: {...} }` here would keep passing even if Görev 1's catalog entry
 * were reverted to three separate SKUs — this suite exists to prove that
 * change, so surviving its reversal is a bug in the test, not a feature.
 * Verified with a mutation round-trip (task-12-report.md — Görev 12 fix
 * round, Finding 1): renaming the catalog code and dropping "migros" from
 * its grant list each turned this suite red, confirming the coupling is
 * real, not incidental.
 */
describe("Delivery bundle (HTTP, real DB, real guards)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tenant: Awaited<ReturnType<typeof seedLiveTenant>>;
  let token: string;
  let catalogEntry: NonNullable<
    ReturnType<typeof ALACARTE_CATALOG_BY_CODE.get>
  >;

  beforeAll(async () => {
    ({ app, prisma } = await bootHttpApp());
    await resetDb(prisma);
    tenant = await seedLiveTenant(prisma);
    await grantLicence(prisma, tenant.tenantId);

    const entry = ALACARTE_CATALOG_BY_CODE.get("delivery_platforms");
    if (!entry) {
      throw new Error(
        "ALACARTE_CATALOG has no 'delivery_platforms' entry — the bundle " +
          "this whole suite exists to prove has been reverted or renamed.",
      );
    }
    catalogEntry = entry;

    const bundle = await upsertProduct(prisma, {
      code: catalogEntry.code,
      name: catalogEntry.name,
      kind: catalogEntry.kind,
      billing: catalogEntry.billing,
      priceCents: catalogEntry.priceCents,
      grants: catalogEntry.grants,
      requiresLicense: catalogEntry.requiresLicense,
    });
    await ownProduct(prisma, tenant.tenantId, bundle.id);
    await project(app, tenant.tenantId);
    token = await loginAs(app, tenant.email, tenant.password);
  });

  afterAll(async () => {
    await app.close();
  });

  it("grants all four vendors from the single package", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/entitlements/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    // Expected list is DERIVED from the catalog entry, not hand-copied — the
    // engine folds integration.* with UNION and returns it sorted, so the
    // catalog's own (unsorted, source) vendor list is sorted the same way
    // before comparing. This proves the catalog->entitlement-engine PLUMBING
    // (whatever the catalog grants arrives sorted and correctly keyed) — it
    // canNOT catch catalog CONTENT loss on its own, because a vendor quietly
    // dropped from the catalog would just be dropped from `expectedVendors`
    // too and the comparison would still pass. Content-pinning for all four
    // vendors lives in the hardcoded loop in the MIGROS test below.
    const expectedVendors = [
      ...(catalogEntry.grants["integration.delivery"] as string[]),
    ].sort();
    expect(res.body.integrations["integration.delivery"]).toEqual(
      expectedVendors,
    );
    // `features` is keyed by the FULL grant key, not a short name: the engine
    // writes `features[g.key]` (entitlement-engine.ts:61) and production
    // consumers read it the same way (tenants.service.ts:89
    // `set.features["feature.customBranding"]`, partner-key.guard.ts:71
    // `set.features["feature.externalDisplay"]`). `res.body.features
    // .deliveryIntegration` is always undefined and the assertion would fail.
    expect(res.body.features["feature.deliveryIntegration"]).toBe(true);
  });

  it("opens the delivery settings route", async () => {
    await request(app.getHttpServer())
      .get("/api/delivery-platforms/configs")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Branch-Id", tenant.branchId)
      .expect(200);
  });

  it("refuses a config for the coming-soon platform", async () => {
    await request(app.getHttpServer())
      .post("/api/delivery-platforms/configs")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Branch-Id", tenant.branchId)
      .send({ platform: "SEMT", credentials: { apiKey: "x" } })
      .expect(400);
  });

  it("accepts a Migros config, and separately confirms all four vendors are still granted", async () => {
    // This 201 proves only that MIGROS is a valid
    // @IsIn(AVAILABLE_DELIVERY_PLATFORMS) value and that the domain-wide
    // delivery gate is open. It does NOT prove the package covers Migros
    // specifically: DeliveryConfigService.create() has no per-vendor
    // entitlement check, and by design (delivery-gate.spec.ts, DEF-3)
    // @RequiresIntegration("delivery") passes any tenant who owns ANY
    // delivery vendor, not Migros in particular — a tenant entitled to only
    // the three retired SKUs would get the same 201 here. There is no
    // observable difference at THIS endpoint between "bundle-entitled" and
    // "old three-SKU-entitled".
    await request(app.getHttpServer())
      .post("/api/delivery-platforms/configs")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Branch-Id", tenant.branchId)
      .send({ platform: "MIGROS", credentials: { apiKey: "x" } })
      .expect(201);

    // The actual, catalog-sourced CONTENT pin: four HARDCODED vendor names,
    // not derived from the same catalog entry the fixture was built from.
    // The "grants all four vendors" test above derives its expectation from
    // the catalog, so it would silently adapt if a vendor vanished from the
    // catalog's grant list — it proves plumbing, not content. These four
    // literals are what actually catch that: if ANY of the four silently
    // disappears from `delivery_platforms`' grants, one of these lines goes
    // red regardless of what the catalog itself now says.
    const res = await request(app.getHttpServer())
      .get("/api/v1/entitlements/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    for (const vendor of ["yemeksepeti", "getir", "trendyol_yemek", "migros"]) {
      expect(res.body.integrations["integration.delivery"]).toContain(
        vendor,
      );
    }
    for (const vendor of ["yemeksepeti", "getir", "trendyol_yemek", "migros"]) {
      expect(
        catalogEntry.grants["integration.delivery"] as string[],
      ).toContain(vendor);
    }
  });
});
