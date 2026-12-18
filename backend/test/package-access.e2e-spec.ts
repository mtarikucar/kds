import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  bootHttpApp,
  resetDb,
  seedLiveTenant,
  loginAs,
} from "./helpers/e2e-db";

/**
 * No free package (18 Dec 2026): after the 14-day trial a restaurant without
 * a paid package can read its data and buy a package, but cannot keep
 * working. Exercised through the real global guard chain.
 */
describe("PackageAccessGuard (HTTP, real guards)", () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await bootHttpApp());
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDb(prisma);
  });

  it("refuses a lapsed tenant's write with 402 PACKAGE_REQUIRED", async () => {
    const t = await seedLiveTenant(prisma, { lapsed: true });
    const token = await loginAs(app, t.email, t.password);
    const res = await request(app.getHttpServer())
      .post("/api/v1/devices")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Branch-Id", t.branchId)
      .send({ kind: "kds_screen" })
      .expect(402);
    expect(res.body.errorCode).toBe("PACKAGE_REQUIRED");
  });

  it("still lets a lapsed tenant read and see its licensing state", async () => {
    const t = await seedLiveTenant(prisma, { lapsed: true });
    const token = await loginAs(app, t.email, t.password);
    await request(app.getHttpServer())
      .get("/api/v1/me/licensing")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
  });
});
