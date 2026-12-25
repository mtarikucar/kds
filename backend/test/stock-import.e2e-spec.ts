import { INestApplication } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import ExcelJS from "exceljs";
import { PrismaService } from "../src/prisma/prisma.service";
import { AdisyonFixture } from "./helpers/adisyon-fixture";
import { bootHttpApp, resetDb } from "./helpers/e2e-db";

/** Loading the store room from a spreadsheet, over HTTP on a real database. */
describe("Stock list from Excel (HTTP, real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let f: AdisyonFixture;
  const IMPORT = "/stock-management/items/import";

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
  });

  const parse = (file: Buffer, name = "stok.csv") =>
    f.call("post", `${IMPORT}/parse`).attach("file", file, name);
  const csv = (text: string) => parse(Buffer.from(text));
  const commit = (rows: object[]) =>
    f.call("post", `${IMPORT}/commit`).send({
      rows: rows.map((r: any) => {
        const { line: _l, existing: _e, problem: _p, ...row } = r;
        return row;
      }),
    });
  const item = (name: string) =>
    prisma.stockItem.findFirstOrThrow({
      where: { name },
      include: { category: true, batches: true, ingredientMovements: true },
    });
  const layers = (i: { batches: { quantity: unknown }[] }) =>
    i.batches.reduce((s, b) => s + Number(b.quantity), 0);

  it("creates the items with their stock, its cost and a category", async () => {
    const res = await csv(
      "Malzeme;Birim;Miktar;Birim Fiyat;Kategori;Kritik Stok\n" +
        "Kıyma;kg;12,5;420;Et;5\nAyran;adet;1.250;9,75;İçecek;\nTuz;kg;;;;\n",
    );
    expect(res.status).toBe(201);
    expect(res.body.rows.map((r: any) => r.problem)).toEqual([
      null,
      null,
      null,
    ]);

    const done = await commit(res.body.rows);
    expect(done.body).toEqual({ created: 3, updated: 0 });
    const meat = await item("Kıyma");
    expect([meat.unit, meat.category?.name]).toEqual(["KG", "Et"]);
    expect(
      [meat.currentStock, meat.costPerUnit, meat.minStock].map(Number),
    ).toEqual([12.5, 420, 5]);
    expect(layers(meat)).toBe(12.5);
    expect(Number((await item("Ayran")).currentStock)).toBe(1250);
    expect((await item("Tuz")).ingredientMovements).toHaveLength(0);
  });

  it("brings a listed item to the sheet's quantity without a second copy or a new cost", async () => {
    const first = await csv(
      "Malzeme;Birim;Miktar;Maliyet\nKıyma;kg;10;400\nUn;kg;10;20\n",
    );
    await commit(first.body.rows).expect(201);

    const again = await csv(
      "Malzeme;Birim;Miktar;Maliyet\nKIYMA;kg;4;999\nun;;15;\n",
    );
    expect(again.body.rows[0].existing).toMatchObject({
      name: "Kıyma",
      currentStock: 10,
    });
    expect(again.body.rows.map((r: any) => r.problem)).toEqual([null, null]);
    expect((await commit(again.body.rows)).body).toEqual({
      created: 0,
      updated: 2,
    });

    const meat = await item("Kıyma");
    expect([
      Number(meat.currentStock),
      layers(meat),
      Number(meat.costPerUnit),
    ]).toEqual([4, 4, 400]);
    const flour = await item("Un");
    expect([Number(flour.currentStock), layers(flour)]).toEqual([15, 15]);
    expect(flour.ingredientMovements.map((m) => m.type).sort()).toEqual([
      "COUNT_ADJUSTMENT",
      "IN",
    ]);

    // The same file once more changes nothing.
    const third = await csv("Malzeme;Birim;Miktar\nKıyma;kg;4\nUn;kg;15\n");
    expect((await commit(third.body.rows)).body).toEqual({
      created: 0,
      updated: 0,
    });
  });

  it("our own Excel comes back unchanged, also with an item below zero", async () => {
    await prisma.stockItem.create({
      data: {
        name: "Mercimek",
        unit: "KG",
        currentStock: -0.5,
        sku: "007",
        tenantId: f.tenantId,
        branchId: f.branchId,
      },
    });
    const file = await f
      .call("get", `${IMPORT}/sheet?lang=tr`)
      .buffer(true)
      .parse((r, cb) => {
        const parts: Buffer[] = [];
        r.on("data", (c: Buffer) => parts.push(c));
        r.on("end", () => cb(null, Buffer.concat(parts)));
      });
    const res = await parse(file.body, "stok.xlsx");
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.rows[0]).toMatchObject({ sku: "007", problem: null });
    expect((await commit(res.body.rows)).body).toEqual({
      created: 0,
      updated: 0,
    });
  });

  it("points at every line it can't save and refuses files it can't read", async () => {
    await commit([{ name: "Süt", unit: "L", currentStock: 1 }]).expect(201);
    const res = await csv(
      "STOK LİSTESİ;;\nMalzeme;Birim;Miktar\nSüt;kg;1\nYağ;varil;1\nPul biber;kg;az\n;kg;1\nBulgur;kg;1\nbulgur;kg;2\nPirinç;kg;-1\n",
    );
    expect(res.body.rows.map((r: any) => [r.line, r.problem])).toEqual([
      [3, "UNIT_DIFFERS"],
      [4, "UNIT_MISSING"],
      [5, "NUMBER_INVALID"],
      [6, "NAME_MISSING"],
      [7, null],
      [8, "DUPLICATE"],
      [9, "NUMBER_INVALID"],
    ]);
    expect((await csv("a;b\n1;2\n")).body.message).toBe(
      "STOCK_IMPORT_NO_HEADER",
    );
    expect((await csv("Malzeme;Birim\n")).body.message).toBe(
      "STOCK_IMPORT_EMPTY",
    );
    expect(
      (await parse(Buffer.from("PK\u0003\u0004bozuk"), "a.xlsx")).body.message,
    ).toBe("STOCK_IMPORT_UNREADABLE");
    // One bad line refuses the whole save, so nothing is left half done.
    expect(
      (
        await commit([
          { name: "Nar", unit: "KG" },
          { name: "Süt", unit: "KG" },
        ])
      ).status,
    ).toBe(400);
    expect(await prisma.stockItem.count({ where: { name: "Nar" } })).toBe(0);
  });

  it("two thousand lines fit in one save", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("x");
    ws.addRow(["Name", "Unit", "Quantity", "Cost"]);
    for (let i = 0; i < 2000; i++) ws.addRow([`Item ${i}`, "pcs", i, 1.5]);
    const res = await parse(Buffer.from(await wb.xlsx.writeBuffer()), "x.xlsx");
    expect((await commit(res.body.rows)).body).toEqual({
      created: 2000,
      updated: 0,
    });
  }, 60_000);
});
