import { INestApplication } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import * as ExcelJS from "exceljs";
import { PrismaService } from "../src/prisma/prisma.service";
import { AdisyonFixture } from "./helpers/adisyon-fixture";
import { bootHttpApp, resetDb } from "./helpers/e2e-db";

/**
 * The accountant's Excel over HTTP on a real database: a day of ordinary
 * restaurant work goes in through the same endpoints the screens use, and the
 * file has to balance and agree with the day's Z report.
 */
describe("Accounting export (HTTP, real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let f: AdisyonFixture;
  let today: string;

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
  afterAll(() => app.close());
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
    await prisma.tenant.update({
      where: { id: f.tenantId },
      data: { timezone: "Europe/Istanbul", currency: "TRY" },
    });
    await prisma.branch.update({
      where: { id: f.branchId },
      data: { timezone: "Europe/Istanbul" },
    });
    today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
    }).format(new Date());
  });

  const range = () => `startDate=${today}&endDate=${today}`;
  const preview = async () =>
    (await f.call("get", `/accounting-export/preview?${range()}`).expect(200))
      .body;
  const download = async (query: string) => {
    const res = await f
      .call("get", `/accounting-export/file?${range()}&${query}`)
      .buffer(true)
      .parse((r, done) => {
        const parts: Buffer[] = [];
        r.on("data", (c: Buffer) => parts.push(c));
        r.on("end", () => done(null, Buffer.concat(parts)));
      });
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    return wb;
  };
  const rows = (wb: ExcelJS.Workbook, sheet = 0) => {
    const out: any[][] = [];
    wb.worksheets[sheet].eachRow((r, n) => {
      if (n > 1) out.push((r.values as any[]).slice(1));
    });
    return out;
  };
  /** Debit minus credit per ledger code, in kuruş. */
  const balances = (list: any[][]) => {
    const out: Record<string, number> = {};
    for (const r of list) {
      out[r[3]] = (out[r[3]] ?? 0) + Math.round((r[7] - r[8]) * 100);
    }
    return out;
  };

  async function workDay() {
    // Discounted bill, two KDV rates, two tenders.
    const a = await f.open([f.line("corba", 2), f.line("kola", 3)]);
    await f.edit(a.id, { discount: 35 }).expect(200);
    const due = (await f.get(a.id)).finalAmount;
    await f.pay(a.id, 100).expect(201);
    await f.pay(a.id, Number(due) - 100, { method: "CARD" }).expect(201);
    // Meal card.
    const b = await f.open([f.line("burger")], { tableId: f.tables[1] });
    await f.pay(b.id, 200, { method: "MULTINET" }).expect(201);
    // Paid, then given back: must not appear at all.
    const c = await f.open([f.line("cay")], { tableId: f.tables[2] });
    const paid = await f.pay(c.id, 20).expect(201);
    await f
      .call("post", `/orders/${c.id}/payments/${paid.body.id}/refund`, {
        reason: "test",
      })
      .send({})
      .expect(201);

    const supplier = await prisma.supplier.create({
      data: { name: "Hal", taxId: "9876543210", tenantId: f.tenantId },
    });
    await f
      .call("patch", `/stock-management/suppliers/${supplier.id}`)
      .send({ accountCode: " 320.01.014 " })
      .expect(200);
    const bill = await f
      .call("post", "/stock-management/purchase-invoices")
      .send({
        supplierId: supplier.id,
        invoiceNumber: "HAL2026",
        invoiceDate: today,
        subtotal: 1000,
        taxAmount: 10,
      })
      .expect(201);
    await f
      .call(
        "patch",
        `/stock-management/purchase-invoices/${bill.body.id}/approve`,
        { reason: "test" },
      )
      .send({})
      .expect(200);
    await f
      .call(
        "post",
        `/stock-management/purchase-invoices/${bill.body.id}/payments`,
      )
      .send({ amount: 400, method: "BANK_TRANSFER" })
      .expect(201);
    await f
      .call("post", "/expenses")
      .send({
        category: "RENT",
        description: "Aralık kirası",
        amount: 1200,
        taxAmount: 200,
        expenseDate: today,
        paymentMethod: "BANK_TRANSFER",
      })
      .expect(201);
  }

  it("balances, voucher by voucher, and agrees with the Z report", async () => {
    await workDay();
    const list = rows(await download("format=luca"));

    const perVoucher: Record<string, number> = {};
    for (const r of list) {
      perVoucher[r[0]] =
        (perVoucher[r[0]] ?? 0) + Math.round((r[7] - r[8]) * 100);
    }
    expect(Object.keys(perVoucher)).toEqual(["1", "2", "3", "4", "5"]);
    expect(Object.values(perVoucher).every((x) => x === 0)).toBe(true);

    const z = (
      await f
        .call("post", "/z-reports")
        .send({
          reportDate: today,
          cashDrawerOpening: 0,
          cashDrawerClosing: 100,
        })
        .expect(201)
    ).body;
    const b = balances(list);
    const c = (v: unknown) => Math.round(Number(v) * 100);
    expect(b["100"]).toBe(c(z.cashPayments));
    expect(b["108"]).toBe(c(z.cardPayments));
    expect(b["120"]).toBe(c(z.mealCardPayments));
    expect(-(b["600"] + b["391"])).toBe(c(z.netSales));
    expect(b).toMatchObject({
      "150": 100_000,
      "191": 21_000,
      "320.01.014": -61_000,
      "770": 100_000,
      "102": -160_000,
    });

    const p = await preview();
    expect(p).toMatchObject({ vouchers: 5, lucaFiles: 1, warnings: [] });
    expect(p.kinds.map((k: any) => k.kind)).toEqual([
      "SALES",
      "MEAL_CARD_SALES",
      "PURCHASE",
      "SUPPLIER_PAYMENT",
      "EXPENSE",
    ]);
  });

  it("writes the accountant's own codes and lists the invoices", async () => {
    await workDay();
    const codes = (body: object) =>
      f.call("patch", "/accounting-export/account-codes").send(body);
    await codes({ codes: { sales10: "600.10", cash: "100.01" } }).expect(200);
    const bad = await codes({ codes: { cash: "=1+1" } }).expect(400);
    expect(bad.body.errorCode).toBe("ACCOUNT_CODE_INVALID");
    await codes({ codes: { nope: "1" } }).expect(400);
    const saved = await codes({ codes: { cash: "" } }).expect(200);
    expect(saved.body.codes).toMatchObject({ cash: "100", sales10: "600.10" });

    const wb = await download("format=general");
    expect(balances(rows(wb))).toHaveProperty(["600.10"]);
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      "Fişler",
      "Alış Faturaları",
      "Satış Faturaları",
    ]);
    expect(rows(wb, 1)[0].slice(1)).toEqual([
      "HAL2026",
      "Alış",
      "Hal",
      "9876543210",
      "",
      1000,
      10,
      1010,
    ]);
  });

  it("splits for Luca at 50 vouchers, and keeps other branches out", async () => {
    const other = await prisma.branch.create({
      data: { name: "Şube 2", tenantId: f.tenantId } as never,
    });
    const expense = (branchId: string, i: number) => ({
      tenantId: f.tenantId,
      branchId,
      category: "OTHER",
      description: `Gider ${i}`,
      amount: 10,
      expenseDate: new Date(`${today}T00:00:00Z`),
    });
    await prisma.expense.createMany({
      data: [
        ...Array.from({ length: 51 }, (_, i) => expense(f.branchId, i)),
        expense(other.id, 99),
      ],
    });
    expect(await preview()).toMatchObject({
      vouchers: 51,
      lucaFiles: 2,
      warnings: [{ code: "OTHER_METHOD", records: 51, amount: 510 }],
    });
    const second = rows(await download("format=luca&part=2"));
    expect(second.map((r) => r[0])).toEqual(["51", "51"]);
    await f
      .call("get", `/accounting-export/file?${range()}&format=luca&part=3`)
      .expect(400);
  });

  it("is closed to waiters and to more than a quarter", async () => {
    await f
      .call("get", `/accounting-export/preview?${range()}`, { waiter: true })
      .expect(403);
    const long = await f
      .call(
        "get",
        "/accounting-export/preview?startDate=2026-01-01&endDate=2026-12-31",
      )
      .expect(400);
    expect(long.body.errorCode).toBe("EXPORT_RANGE_TOO_LONG");
  });

  it("points out money given back for a bill of an earlier period", async () => {
    const o = await f.open([f.line("cay")]);
    const paid = await f.pay(o.id, 20).expect(201);
    await prisma.order.update({
      where: { id: o.id },
      data: { createdAt: new Date(Date.now() - 40 * 86_400_000) },
    });
    await f
      .call("post", `/orders/${o.id}/payments/${paid.body.id}/refund`, {
        reason: "test",
      })
      .send({})
      .expect(201);
    expect((await preview()).warnings).toEqual([
      { code: "PAST_REFUNDS", records: 1, amount: 20 },
    ]);
  });
});
