import { INestApplication } from "@nestjs/common";
import { PrismaService } from "../src/prisma/prisma.service";
import { BranchesService } from "../src/modules/device-mesh/branches.service";
import { CreditService } from "../src/modules/credits/credit.service";
import { bootE2EApp, resetDb, seedTenantBranchUser } from "./helpers/e2e-db";
import {
  grantLicence,
  ownProduct,
  project,
  upsertProduct,
} from "./helpers/e2e-entitlements";

/**
 * Adding a branch and spending a credit take a lock, count what is there and
 * then write. The lock returns `void`; read with $queryRaw it failed both for
 * every tenant, and a mocked client cannot notice that.
 */
describe("Counting under a lock (real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tenantId: string;

  beforeAll(async () => {
    ({ app, prisma } = await bootE2EApp());
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDb(prisma);
    ({ tenantId } = await seedTenantBranchUser(prisma));
  });

  /** Asks five times at once. */
  async function rush(ask: (n: number) => Promise<unknown>) {
    const answers = await Promise.allSettled([1, 2, 3, 4, 5].map(ask));
    return answers.filter((a) => a.status === "fulfilled").length;
  }

  it("adds a branch for each one paid for, and no more", async () => {
    const extra = await upsertProduct(prisma, {
      code: "extra_branch",
      kind: "capacity",
      grants: { "limit.maxBranches": 1, "feature.multiLocation": true },
    });
    await grantLicence(prisma, tenantId);
    await ownProduct(prisma, tenantId, extra.id, { quantity: 2 });
    await project(app, tenantId);

    const branches = app.get(BranchesService);
    const added = await rush((n) =>
      branches.create(tenantId, { name: `Branch ${n}` }),
    );

    expect(added).toBe(2);
    // The first branch is free and was there already.
    expect(await prisma.branch.count({ where: { tenantId } })).toBe(3);
  });

  it("spends the credits there are, and no more", async () => {
    await prisma.creditLot.create({
      data: { tenantId, kind: "PHOTO", units: 3, source: "comp:admin:e2e" },
    });

    const credits = app.get(CreditService);
    const spent = await rush(() => credits.claim(tenantId, "PHOTO", 1));

    expect(spent).toBe(3);
    expect(await credits.balance(tenantId, "PHOTO")).toBe(0);
  });
});
