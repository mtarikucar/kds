import * as ExcelJS from "exceljs";
import { ACCOUNT_CODE, resolveAccountCodes } from "./account-codes";
import {
  expenseVoucher,
  PaidOrder,
  purchaseReturnVoucher,
  purchaseVoucher,
  salesVouchers,
  supplierPaymentVoucher,
  Voucher,
} from "./journal";
import { journalWorkbook } from "./journal-workbook";

const codes = resolveAccountCodes({
  sales10: "600.10",
  sales20: "600.20",
  salesVat10: "391.10",
  salesVat20: "391.20",
  mealCards: "120.05",
  platforms: "120.06",
  hotel: "120.07",
});

const order = (over: Partial<PaidOrder> = {}): PaidOrder => ({
  day: "2026-12-20",
  source: null,
  finalCents: 11_000,
  itemsByRate: new Map([[10, 11_000]]),
  discountCents: 0,
  chargesByRate: new Map(),
  payments: [{ method: "CASH", cents: 11_000 }],
  ...over,
});
const sales = (...orders: PaidOrder[]) =>
  salesVouchers(orders, codes, (m) => m);

/** `account: debit - credit`, in kuruş. */
const net = (v: Voucher) => {
  const out: Record<string, number> = {};
  for (const l of v.lines) {
    out[l.account] = (out[l.account] ?? 0) + l.debit - l.credit;
  }
  return out;
};
const balanced = (v: Voucher) =>
  v.lines.reduce((s, l) => s + l.debit - l.credit, 0) === 0;

describe("sales vouchers", () => {
  it("adds up a day's bills per tender and KDV rate", () => {
    const { vouchers } = sales(
      order(),
      order({
        finalCents: 23_000,
        itemsByRate: new Map([
          [10, 11_000],
          [20, 12_000],
        ]),
        payments: [{ method: "CARD", cents: 23_000 }],
      }),
    );
    expect(vouchers).toHaveLength(1);
    expect(net(vouchers[0])).toEqual({
      "100": 11_000,
      "108": 23_000,
      "600.10": -20_000,
      "391.10": -2_000,
      "600.20": -10_000,
      "391.20": -2_000,
    });
  });

  it("takes the discount off the items but not off the service charge", () => {
    const { vouchers } = sales(
      order({
        finalCents: 11_100,
        itemsByRate: new Map([[10, 11_000]]),
        discountCents: 1_100,
        chargesByRate: new Map([[20, 1_200]]),
        payments: [{ method: "CASH", cents: 11_100 }],
      }),
    );
    expect(net(vouchers[0])).toEqual({
      "100": 11_100,
      "600.10": -9_000,
      "391.10": -900,
      "600.20": -1_000,
      "391.20": -200,
    });
  });

  it("keeps meal card, platform and hotel sales in vouchers of their own", () => {
    const { vouchers } = sales(
      order({
        payments: [
          { method: "MULTINET", cents: 5_500 },
          { method: "CASH", cents: 5_500 },
        ],
      }),
      order({ source: "GETIR", payments: [] }),
      order({ payments: [{ method: "ROOM", cents: 11_000 }] }),
    );
    expect(vouchers.map((v) => [v.kind, net(v)])).toEqual([
      ["SALES", { "100": 5_500, "600.10": -5_000, "391.10": -500 }],
      [
        "MEAL_CARD_SALES",
        { "120.05": 5_500, "600.10": -5_000, "391.10": -500 },
      ],
      [
        "PLATFORM_SALES",
        { "120.06": 11_000, "600.10": -10_000, "391.10": -1_000 },
      ],
      [
        "HOTEL_SALES",
        { "120.07": 11_000, "600.10": -10_000, "391.10": -1_000 },
      ],
    ]);
  });

  it("does not book what the house wrote off", () => {
    const { vouchers, unpaid } = sales(
      order({
        payments: [
          { method: "CASH", cents: 5_500 },
          { method: "HOUSE", cents: 5_500 },
        ],
      }),
    );
    expect(net(vouchers[0])).toEqual({
      "100": 5_500,
      "600.10": -5_000,
      "391.10": -500,
    });
    expect(unpaid.count).toBe(0);
  });

  it("puts a closed bill nobody paid on the receivables and reports it", () => {
    const { vouchers, unpaid } = sales(order({ payments: [] }));
    expect(net(vouchers[0])["120"]).toBe(11_000);
    expect(unpaid).toEqual({ count: 1, cents: 11_000 });
  });

  it("books what the platform added on top at 20%", () => {
    const { vouchers } = sales(
      order({ source: "GETIR", finalCents: 12_200, payments: [] }),
    );
    expect(net(vouchers[0])).toMatchObject({
      "600.20": -1_000,
      "391.20": -200,
    });
  });

  it("balances whatever the split, to the kuruş", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    const orders = Array.from({ length: 400 }, () => {
      const items = new Map([
        [1, rnd(9_999)],
        [10, 1 + rnd(99_999)],
        [20, rnd(33_333)],
      ]);
      const gross = [...items.values()].reduce((a, b) => a + b, 0);
      const discountCents = rnd(gross);
      const service = rnd(999);
      const finalCents = gross - discountCents + service;
      const first = rnd(finalCents);
      return order({
        day: `2026-12-${10 + rnd(5)}`,
        finalCents,
        itemsByRate: items,
        discountCents,
        chargesByRate: new Map([[10, service]]),
        payments: [
          { method: "CASH", cents: first },
          { method: "SETCARD", cents: finalCents - first },
        ],
      });
    });
    const { vouchers } = sales(...orders);
    expect(vouchers.every(balanced)).toBe(true);
    const debits = vouchers.flatMap((v) => v.lines).map((l) => l.debit);
    expect(debits.reduce((a, b) => a + b, 0)).toBe(
      orders.reduce((s, o) => s + o.finalCents, 0),
    );
    expect(
      vouchers
        .flatMap((v) => v.lines)
        .every((l) => l.debit >= 0 && l.credit >= 0),
    ).toBe(true);
  });
});

describe("purchase, payment and expense vouchers", () => {
  const bill = {
    date: "2026-12-20",
    number: "TDR42",
    supplier: "Toptancı",
    supplierCode: "320.01.014",
    netCents: 100_000,
    vatCents: 1_000,
    totalCents: 101_000,
  };

  it("uses the supplier's own ledger code", () => {
    expect(net(purchaseVoucher(bill, codes))).toEqual({
      "150": 100_000,
      "191": 1_000,
      "320.01.014": -101_000,
    });
    expect(net(purchaseReturnVoucher(bill, codes))).toEqual({
      "320.01.014": 101_000,
      "150": -100_000,
      "391": -1_000,
    });
  });

  it.each([
    ["CASH", "100"],
    ["BANK_TRANSFER", "102"],
    ["CARD", "309"],
    ["OTHER", "329"],
  ])("pays a supplier by %s from %s", (method, account) => {
    const v = supplierPaymentVoucher({ ...bill, method, cents: 500 }, codes);
    expect(net(v)).toEqual({ "320.01.014": 500, [account]: -500 });
  });

  it("splits the KDV out of an expense and leaves out empty lines", () => {
    const row = {
      date: "2026-12-20",
      category: "MARKETING",
      description: "Broşür",
      method: "CASH",
      totalCents: 12_000,
      vatCents: 2_000,
    };
    expect(net(expenseVoucher(row, codes))).toEqual({
      "760": 10_000,
      "191": 2_000,
      "100": -12_000,
    });
    expect(expenseVoucher({ ...row, vatCents: 0 }, codes).lines).toHaveLength(
      2,
    );
  });
});

describe("account codes", () => {
  it("ignores stored values that are not codes", () => {
    expect(resolveAccountCodes({ cash: "=1+1", bank: 5, x: "1" })).toEqual(
      resolveAccountCodes(null),
    );
    expect(ACCOUNT_CODE.test("320.01.014")).toBe(true);
  });
});

describe("workbook", () => {
  it("writes Luca's columns with text codes, real dates and numbers", async () => {
    const bytes = await journalWorkbook(
      [
        supplierPaymentVoucher(
          {
            date: "2026-12-20",
            supplier: "=Toptancı",
            supplierCode: "320.10",
            number: "7",
            method: "CASH",
            cents: 12_345,
          },
          codes,
        ),
      ],
      { currency: "TL", firstNumber: 51 },
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect((ws.getRow(1).values as string[]).slice(1)).toEqual([
      "Fiş No",
      "Fiş Tarihi",
      "Fiş Açıklama",
      "Hesap Kodu",
      "Evrak No",
      "Evrak Tarihi",
      "Detay Açıklama",
      "Borç",
      "Alacak",
      "Miktar",
      "Belge Türü",
      "Para Birimi",
      "Kur",
      "Döviz Tutar",
    ]);
    const row = ws.getRow(2);
    expect(row.getCell(1).value).toBe("51");
    expect(row.getCell(2).value).toEqual(new Date("2026-12-20T00:00:00Z"));
    // A name that starts with "=" stays text, not a formula.
    expect(row.getCell(3).type).toBe(ExcelJS.ValueType.String);
    expect(row.getCell(4).value).toBe("320.10");
    expect([row.getCell(8).value, row.getCell(9).value]).toEqual([123.45, 0]);
  });
});
