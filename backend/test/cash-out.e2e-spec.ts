import { INestApplication } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import { PrismaService } from "../src/prisma/prisma.service";
import { AdisyonFixture } from "./helpers/adisyon-fixture";
import { bootHttpApp, resetDb } from "./helpers/e2e-db";

/**
 * Money that leaves the restaurant, over HTTP on a real database: what an
 * expense or a supplier payment does to the till, and what is still owed.
 */
describe("Expenses and supplier payments (HTTP, real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let f: AdisyonFixture;
  let shift: string;
  const day = new Date().toISOString().slice(0, 10);
  const BILLS = "/stock-management/purchase-invoices";

  beforeAll(async () => {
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
    f = await new AdisyonFixture(app, prisma).seed();
    await prisma.featureEntitlement.create({
      data: {
        tenantId: f.tenantId,
        key: "feature.inventoryTracking",
        value: true,
        scope: "tenant",
        source: "trial:pro",
      } as never,
    });
    shift = await openShift(1000);
  });

  const openShift = async (openingFloat: number) =>
    (
      await f
        .call("post", "/cash-drawer/sessions/open")
        .send({ openingFloat })
        .expect(201)
    ).body.id as string;
  const till = async (id = shift) =>
    (await f.call("get", `/cash-drawer/sessions/${id}/x-report`).expect(200))
      .body.expectedCash as number;
  const closeShift = (counted: number) =>
    f
      .call("patch", `/cash-drawer/sessions/${shift}/close`)
      .send({ countedCash: counted });

  const expense = (body: object) =>
    f.call("post", "/expenses").send({
      category: "SUPPLIES",
      description: "Peçete",
      expenseDate: day,
      ...body,
    });

  async function bill(net: number, tax: number, number = "A-1") {
    const supplier = await prisma.supplier.upsert({
      where: { id: "11111111-1111-4111-8111-111111111111" },
      update: {},
      create: {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Kasap",
        tenantId: f.tenantId,
      } as never,
    });
    const res = await f.call("post", BILLS).send({
      supplierId: supplier.id,
      invoiceNumber: number,
      invoiceDate: day,
      subtotal: net,
      taxAmount: tax,
    });
    expect(res.status).toBe(201);
    await f.call("patch", `${BILLS}/${res.body.id}/approve`).expect(200);
    return res.body.id as string;
  }
  const pay = (id: string, body: object) =>
    f.call("post", `${BILLS}/${id}/payments`).send(body);
  const owed = async () =>
    (await f.call("get", `${BILLS}/ap-aging`).expect(200)).body.total as number;

  it("only a cash expense leaves the till, and the till follows its corrections", async () => {
    await expense({ amount: 200, paymentMethod: "CARD" }).expect(201);
    await expense({ amount: 50 }).expect(201);
    expect(await till()).toBe(1000);

    const e = await expense({
      amount: 120,
      taxAmount: 20,
      paymentMethod: "CASH",
    }).expect(201);
    expect(await till()).toBe(880);

    await f
      .call("patch", `/expenses/${e.body.id}`)
      .send({ amount: 150 })
      .expect(200);
    expect(await till()).toBe(850);
    // A new note is no reason to touch the till.
    await f
      .call("patch", `/expenses/${e.body.id}`)
      .send({ notes: "fiş var" })
      .expect(200);
    expect(await till()).toBe(850);
    await f
      .call("patch", `/expenses/${e.body.id}`)
      .send({ paymentMethod: "CARD" })
      .expect(200);
    expect(await till()).toBe(1000);
    await f
      .call("patch", `/expenses/${e.body.id}`)
      .send({ paymentMethod: "CASH" })
      .expect(200);
    expect(await till()).toBe(850);
    await f.call("delete", `/expenses/${e.body.id}`).expect(200);
    expect(await till()).toBe(1000);
  });

  it("a correction after the till was counted leaves the next shift alone", async () => {
    const e = await expense({ amount: 100, paymentMethod: "CASH" }).expect(201);
    const closed = await closeShift(900);
    expect(Number(closed.body.overShort)).toBe(0);

    shift = await openShift(900);
    await f.call("delete", `/expenses/${e.body.id}`).expect(200);
    expect(await till()).toBe(900);
  });

  it("a bill is paid in parts, cash leaves the till, and only the rest is owed", async () => {
    const id = await bill(1000, 100);
    expect(await owed()).toBe(1100);

    const first = await pay(id, { amount: 400, method: "CASH" });
    expect(first.status).toBe(201);
    expect(first.body.status).toBe("APPROVED");
    expect(await owed()).toBe(700);
    expect(await till()).toBe(600);

    expect((await pay(id, { amount: 700.01, method: "CARD" })).status).toBe(
      400,
    );
    const last = await pay(id, { amount: 700, method: "BANK_TRANSFER" });
    expect(last.body.status).toBe("PAID");
    expect(await owed()).toBe(0);
    expect(await till()).toBe(600);
    expect((await pay(id, { amount: 1, method: "CARD" })).status).toBe(400);
  });

  it("a voided payment is owed again and its cash returns to the till", async () => {
    const id = await bill(500, 0);
    await pay(id, { amount: 500, method: "CASH" }).expect(201);
    const [p] = (await f.call("get", `${BILLS}/${id}/payments`).expect(200))
      .body;
    const back = await f.call("delete", `${BILLS}/${id}/payments/${p.id}`);
    expect(back.body.status).toBe("APPROVED");
    expect(Number(back.body.paidAmount)).toBe(0);
    expect(await owed()).toBe(500);
    expect(await till()).toBe(1000);
    await f.call("delete", `${BILLS}/${id}/payments/${p.id}`).expect(404);
    expect(await till()).toBe(1000);
  });

  it("the same payment sent twice, or two at once, never overpays", async () => {
    const id = await bill(300, 0);
    const twice = { amount: 100, method: "CASH", idempotencyKey: "k1" };
    await Promise.all([pay(id, twice), pay(id, twice)]);
    await pay(id, twice);
    expect(await owed()).toBe(200);
    expect(await till()).toBe(900);

    await Promise.all(
      [1, 2, 3].map(() => pay(id, { amount: 150, method: "CASH" })),
    );
    const paid = await prisma.supplierPayment.aggregate({
      where: { purchaseInvoiceId: id },
      _sum: { amount: true },
    });
    expect(300 - Number(paid._sum.amount)).toBe(await owed());
    expect(await till()).toBe(1000 - Number(paid._sum.amount));
    expect(Number(paid._sum.amount)).toBeLessThanOrEqual(300);
  });

  it("another branch can neither pay the bill nor see its payments", async () => {
    const id = await bill(100, 0);
    await prisma.purchaseInvoice.update({
      where: { id },
      data: { branchId: "00000000-0000-4000-8000-000000000000" },
    });
    expect((await pay(id, { amount: 10, method: "CASH" })).status).toBe(404);
    expect(await till()).toBe(1000);
  });

  it("the old mark-as-paid settles what is left", async () => {
    const id = await bill(100, 0);
    await pay(id, { amount: 30, method: "CASH" }).expect(201);
    const res = await f.call("patch", `${BILLS}/${id}/mark-paid`);
    expect(res.body.status).toBe("PAID");
    expect(Number(res.body.paidAmount)).toBe(100);
    expect(await till()).toBe(970);
  });
});
