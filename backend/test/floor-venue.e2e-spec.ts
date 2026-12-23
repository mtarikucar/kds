import { INestApplication } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import request from "supertest";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  bootHttpApp,
  resetDb,
  seedLiveTenant,
  loginAs,
} from "./helpers/e2e-db";

/**
 * Quick venue setup against the real schema and guard chain: whole storeys are
 * created all-or-nothing, existing unplaced tables are adopted (never moved
 * once placed), and another branch's tables stay out of reach.
 */
describe("Floor plan venue setup (HTTP, real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let t1: Awaited<ReturnType<typeof seedLiveTenant>>;
  let token: string;

  beforeAll(async () => {
    // Every test signs in anew, which is more than a minute allows.
    ({ app, prisma } = await bootHttpApp((b) =>
      b.overrideProvider(ThrottlerStorage).useValue({
        increment: async () => ({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      }),
    ));
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetDb(prisma);
    t1 = await seedLiveTenant(prisma);
    token = await loginAs(app, t1.email, t1.password);
  });

  const call = (method: "get" | "post" | "patch", path: string) =>
    request(app.getHttpServer())
      [method](`/api/floor-plan${path}`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Branch-Id", t1.branchId);

  const geo = {
    posX: 100,
    posY: 100,
    width: 80,
    height: 80,
    rotation: 0,
    shape: "ROUND",
  };
  const floor = (name: string, level: number, tables: object[]) => ({
    name,
    level,
    canvasWidth: 1000,
    canvasHeight: 700,
    theme: { floor: "WOOD", wall: "#f3d3b8", furniture: "WARM" },
    elements: [
      { type: "WALL", x: 0, y: 0, width: 1000, height: 15 },
      { type: "STAIRS", x: 800, y: 40, width: 120, height: 300 },
    ],
    tables,
  });

  it("creates two storeys and adopts an existing unplaced table", async () => {
    const old = await prisma.table.create({
      data: {
        number: "1",
        capacity: 4,
        tenantId: t1.tenantId,
        branchId: t1.branchId,
      },
    });
    await call("post", "/venue")
      .send({
        floors: [
          floor("Zemin", 0, [{ id: old.id, ...geo }]),
          floor("Üst kat", 1, [{ number: "2", capacity: 2, ...geo }]),
        ],
      })
      .expect(201);

    const { body } = await call("get", "").expect(200);
    expect(body.zones.map((z: any) => [z.name, z.level])).toEqual([
      ["Zemin", 0],
      ["Üst kat", 1],
    ]);
    expect(body.zones[0]).toMatchObject({
      unitsPerMeter: 100,
      wallHeight: 3,
      theme: { floor: "WOOD" },
    });
    expect(body.zones[0].tables[0].id).toBe(old.id);
    expect(body.zones[1].tables[0].number).toBe("2");
    expect(body.zones[1].elements).toHaveLength(2);
    expect(body.unplacedTables).toHaveLength(0);
  });

  it("creates nothing when a table number is taken", async () => {
    await prisma.table.create({
      data: {
        number: "7",
        capacity: 4,
        tenantId: t1.tenantId,
        branchId: t1.branchId,
      },
    });
    await call("post", "/venue")
      .send({
        floors: [
          floor("Zemin", 0, [{ number: "8", capacity: 4, ...geo }]),
          floor("Üst kat", 1, [{ number: "7", capacity: 4, ...geo }]),
        ],
      })
      .expect(409);
    expect(await prisma.floorZone.count()).toBe(0);
    expect(await prisma.table.count()).toBe(1);
  });

  it("does not touch another tenant's table", async () => {
    const t2 = await seedLiveTenant(prisma);
    const foreign = await prisma.table.create({
      data: {
        number: "1",
        capacity: 4,
        tenantId: t2.tenantId,
        branchId: t2.branchId,
      },
    });
    await call("post", "/venue")
      .send({ floors: [floor("Zemin", 0, [{ id: foreign.id, ...geo }])] })
      .expect(409);
    expect(
      (await prisma.table.findUnique({ where: { id: foreign.id } }))!.zoneId,
    ).toBeNull();
  });

  it("rejects an unknown material and a table with neither id nor number", async () => {
    await call("post", "/venue")
      .send({
        floors: [{ ...floor("Zemin", 0, []), theme: { floor: "LAVA" } }],
      })
      .expect(400);
    await call("post", "/venue")
      .send({ floors: [floor("Zemin", 0, [geo])] })
      .expect(400);
  });

  it("tells the floor what a table still has to pay, and the kitchen nothing about money", async () => {
    const at = { tenantId: t1.tenantId, branchId: t1.branchId };
    const table = await prisma.table.create({
      data: { number: "3", capacity: 4, ...at },
    });
    const order = (n: number, finalAmount: number, status = "SERVED") =>
      prisma.order.create({
        data: {
          orderNumber: `E2E-${n}`,
          type: "DINE_IN",
          status,
          totalAmount: finalAmount,
          finalAmount,
          tableId: table.id,
          ...at,
        },
      });
    const first = await order(1, 1180);
    await order(2, 60);
    await order(3, 999, "PAID");
    const pay = (amount: number, status: string) =>
      prisma.payment.create({
        data: { amount, status, method: "CASH", orderId: first.id, ...at },
      });
    await pay(500, "COMPLETED");
    await pay(300, "REFUNDED");

    // The role is read afresh with every request; no second login needed.
    const seen = async (role: string) => {
      await prisma.user.update({ where: { id: t1.userId }, data: { role } });
      const { body } = await call("get", "").expect(200);
      return body.unplacedTables[0];
    };
    for (const role of ["ADMIN", "WAITER"]) {
      expect(await seen(role)).toMatchObject({
        activeOrderCount: 2,
        openAmount: 740,
      });
    }
    const kitchen = await seen("KITCHEN");
    expect(kitchen.activeOrderCount).toBe(2);
    expect(kitchen).not.toHaveProperty("openAmount");
  });

  it("keeps a plan drawn before the scale existed at 100 units per metre", async () => {
    const zone = await prisma.floorZone.create({
      data: { name: "Eski", tenantId: t1.tenantId, branchId: t1.branchId },
    });
    const verified = await call("patch", `/zones/${zone.id}`)
      .send({ unitsPerMeter: 80, scaleVerified: true })
      .expect(200);
    expect(verified.body).toMatchObject({ unitsPerMeter: 80, level: 0 });
    expect(verified.body.scaleVerifiedAt).not.toBeNull();

    // Position in the building does not invalidate the measurement; the size does.
    const moved = await call("patch", `/zones/${zone.id}`)
      .send({ originX: 4, originY: null, level: -1 })
      .expect(200);
    expect(moved.body).toMatchObject({ originX: 4, originY: null, level: -1 });
    expect(moved.body.scaleVerifiedAt).not.toBeNull();

    const resized = await call("patch", `/zones/${zone.id}`)
      .send({ canvasWidth: 900 })
      .expect(200);
    expect(resized.body.scaleVerifiedAt).toBeNull();
  });
});
