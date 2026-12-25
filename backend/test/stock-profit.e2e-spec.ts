import { INestApplication } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import { PrismaService } from "../src/prisma/prisma.service";
import { AdisyonFixture } from "./helpers/adisyon-fixture";
import { bootHttpApp, resetDb } from "./helpers/e2e-db";

/**
 * Sold dishes against the store room and the profit figures, over HTTP on a
 * real database: what a sale draws, what it costs, and what is left as profit.
 */
describe("Stock and profit of a sale (HTTP, real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let f: AdisyonFixture;
  const day = new Date().toISOString().slice(0, 10);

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
    for (const key of ["inventoryTracking", "advancedReports"]) {
      await prisma.featureEntitlement.create({
        data: {
          tenantId: f.tenantId,
          key: `feature.${key}`,
          value: true,
          scope: "tenant",
          source: "trial:pro",
        } as never,
      });
    }
  });

  const send = (method: "post" | "patch", path: string, body: object = {}) =>
    f.call(method, path, { reason: "test" }).send(body);
  const put = (path: string, body: object) => f.call("put", path).send(body);

  async function item(name: string, unit: string, stock: number, cost: number) {
    const res = await send("post", "/stock-management/items", {
      name,
      unit,
      currentStock: stock,
      minStock: 0,
      costPerUnit: cost,
    });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }
  const recipe = (
    productId: string,
    ingredients: { stockItemId: string; quantity: number }[],
  ) =>
    send("post", "/stock-management/recipes", {
      productId,
      yield: 1,
      ingredients,
    }).expect(201);
  const onHand = async (id: string) =>
    Number(
      (await prisma.stockItem.findUniqueOrThrow({ where: { id } }))
        .currentStock,
    );
  const layers = async (id: string) =>
    Number(
      (
        await prisma.stockBatch.aggregate({
          where: { stockItemId: id },
          _sum: { quantity: true },
        })
      )._sum.quantity ?? 0,
    );
  async function sell(items: object[]) {
    const o = await f.open(items);
    await f.status(o.id, "PREPARING", "READY", "SERVED");
    const paid = await f.pay(o.id, Number(o.finalAmount));
    expect(paid.status).toBe(201);
    return o;
  }
  const report = async (name: string) =>
    (
      await f
        .call("get", `/reports/${name}?startDate=${day}&endDate=${day}`)
        .expect(200)
    ).body;

  it("a missing ingredient does not stop the others from being drawn", async () => {
    const lentil = await item("Mercimek", "KG", 0, 50);
    const meat = await item("Kıyma", "KG", 10, 400);
    await recipe(f.p.corba, [{ stockItemId: lentil, quantity: 0.1 }]);
    await recipe(f.p.kebap, [{ stockItemId: meat, quantity: 0.2 }]);

    const o = await sell([f.line("corba"), f.kebap()]);

    expect(await onHand(lentil)).toBe(-0.1);
    expect(await onHand(meat)).toBe(9.8);
    expect((await report("cogs")).cogs).toBe(85);

    // The delivery that was entered late fills the hole first.
    await send("post", "/stock-management/movements", {
      type: "IN",
      stockItemId: lentil,
      quantity: 5,
      costPerUnit: 50,
    }).expect(201);
    expect(await onHand(lentil)).toBe(4.9);
    expect(await layers(lentil)).toBe(4.9);
    expect(o.id).toBeTruthy();
  });

  it("an extra draws its own stock, times the dishes, and gives it back on cancel", async () => {
    const bread = await item("Lavaş", "PCS", 100, 5);
    await recipe(f.p.kebap, [{ stockItemId: bread, quantity: 2 }]);
    await put(`/stock-management/modifier-ingredients/${f.mod.lavas}`, {
      ingredients: [{ stockItemId: bread, quantity: 1 }],
    }).expect(200);

    const o = await f.open([
      f.kebap({
        quantity: 2,
        modifiers: [
          { modifierId: f.mod.az, quantity: 1 },
          { modifierId: f.mod.lavas, quantity: 1 },
        ],
      }),
    ]);
    await f.status(o.id, "PREPARING");
    expect(await onHand(bread)).toBe(94);

    await f.status(o.id, "CANCELLED");
    expect(await onHand(bread)).toBe(100);
  });

  it("keeps the link per branch and refuses another branch's or a repeated item", async () => {
    const bread = await item("Lavaş", "PCS", 100, 5);
    const path = `/stock-management/modifier-ingredients/${f.mod.lavas}`;
    const other = await prisma.branch.create({
      data: { name: "Şube 2", tenantId: f.tenantId } as never,
    });
    const foreign = await prisma.stockItem.create({
      data: {
        name: "Başka şube",
        unit: "PCS",
        tenantId: f.tenantId,
        branchId: other.id,
      },
    });
    await put(path, {
      ingredients: [{ stockItemId: foreign.id, quantity: 1 }],
    }).expect(400);
    await put(path, {
      ingredients: [
        { stockItemId: bread, quantity: 1 },
        { stockItemId: bread, quantity: 1 },
      ],
    }).expect(400);
    await put(path, {
      ingredients: [{ stockItemId: bread, quantity: 0 }],
    }).expect(400);

    await put(path, {
      ingredients: [{ stockItemId: bread, quantity: 1 }],
    }).expect(200);
    await f
      .call("delete", `/stock-management/items/${bread}`, { reason: "test" })
      .expect(400);
    const list = await f
      .call("get", "/stock-management/modifier-ingredients")
      .expect(200);
    expect(
      list.body.find((m: any) => m.id === f.mod.lavas).ingredients[0].stockItem
        .name,
    ).toBe("Lavaş");

    await put(path, { ingredients: [] }).expect(200);
    await f
      .call("delete", `/stock-management/items/${bread}`, { reason: "test" })
      .expect(200);
  });

  it("counts profit on sales without KDV", async () => {
    const meat = await item("Kıyma", "KG", 10, 400);
    await recipe(f.p.kebap, [{ stockItemId: meat, quantity: 0.25 }]);
    await sell([f.kebap()]); // 300, 10% KDV inside = 27.27
    await send("post", "/expenses", {
      category: "UTILITIES",
      description: "Elektrik",
      amount: 60,
      taxAmount: 10,
      expenseDate: day,
    }).expect(201);

    const pnl = await report("profit-and-loss");
    expect(pnl).toMatchObject({
      grossSales: 300,
      salesTax: 27.27,
      revenue: 272.73,
      cogs: 100,
      grossProfit: 172.73,
      operatingExpenses: 50,
      netProfit: 122.73,
    });
    expect((await report("sales")).totalSales).toBe(300);
  });

  it("matches a supplier bill on the goods value, KDV on top", async () => {
    const rice = await item("Pirinç", "KG", 0, 0);
    const supplier = await send("post", "/stock-management/suppliers", {
      name: "Toptancı",
    }).expect(201);
    const po = await send("post", "/stock-management/purchase-orders", {
      supplierId: supplier.body.id,
      items: [{ stockItemId: rice, quantityOrdered: 100, unitPrice: 42 }],
    }).expect(201);
    await send(
      "post",
      `/stock-management/purchase-orders/${po.body.id}/submit`,
    );
    await send(
      "post",
      `/stock-management/purchase-orders/${po.body.id}/receive`,
      {
        items: [
          { purchaseOrderItemId: po.body.items[0].id, quantityReceived: 100 },
        ],
      },
    ).expect(201);

    const bill = (n: string, subtotal: number) =>
      send("post", "/stock-management/purchase-invoices", {
        supplierId: supplier.body.id,
        purchaseOrderId: po.body.id,
        invoiceNumber: n,
        invoiceDate: day,
        subtotal,
        taxAmount: subtotal / 10,
      }).expect(201);
    expect((await bill("F1", 4200)).body.status).toBe("MATCHED");
    expect((await bill("F2", 4620)).body.status).toBe("DISCREPANCY");
  });
});
