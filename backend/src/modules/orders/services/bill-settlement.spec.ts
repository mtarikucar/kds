import { Prisma } from "@prisma/client";
import {
  expandCombos,
  openLines,
  payableLines,
  priceEntries,
  spreadAmount,
} from "./bill-settlement";

const item = (
  id: string,
  quantity: number,
  subtotal: number,
  parentOrderItemId?: string,
  productId = id,
) => ({ id, quantity, subtotal, parentOrderItemId, productId });

describe("bill-settlement", () => {
  /** Pay every unit one at a time; returns what each payer was charged. */
  const settleOneByOne = (finalAmount: number, items: any[], prepaid = 0) => {
    const paid = new Map<string, number>();
    let collected = new Prisma.Decimal(prepaid);
    const charged: number[] = [];
    for (let i = 0; i < 500; i++) {
      const open = openLines(
        { finalAmount, orderItems: items },
        collected,
        paid,
      );
      const next = [...open.keys()][0];
      if (!next) break;
      const { total } = priceEntries(open, [
        { orderItemId: next, quantity: 1 },
      ]);
      paid.set(next, (paid.get(next) ?? 0) + 1);
      collected = collected.add(total);
      charged.push(total.toNumber());
    }
    return { charged, collected: collected.toNumber() };
  };

  it("closes to the kuruş with a discount that never divides evenly", () => {
    const { collected, charged } = settleOneByOne(88.99, [item("a", 60, 89.4)]);
    expect(collected).toBe(88.99);
    expect(Math.max(...charged) - Math.min(...charged)).toBeLessThanOrEqual(
      0.02,
    );
  });

  it("shares cover and service charge from the first payer on", () => {
    // 2 x 100 food + 120 charges: both guests owe 160.
    expect(settleOneByOne(320, [item("a", 2, 200)]).charged).toEqual([
      160, 160,
    ]);
  });

  it("lowers everyone's share after a part-payment without items", () => {
    const r = settleOneByOne(300, [item("a", 3, 300)], 250);
    expect(r.collected).toBe(300);
  });

  it("leaves free lines and settled bills out", () => {
    const items = [item("ikram", 1, 0), item("a", 1, 50)];
    expect([
      ...openLines({ finalAmount: 50, orderItems: items }, 0, new Map()).keys(),
    ]).toEqual(["a"]);
    expect(
      openLines({ finalAmount: 50, orderItems: items }, 50, new Map()).size,
    ).toBe(0);
    expect(
      openLines({ finalAmount: 0, orderItems: items }, 0, new Map()).size,
    ).toBe(0);
  });

  describe("combos", () => {
    const combo = [
      item("menu", 2, 0),
      item("b1", 1, 200, "menu", "burger"),
      item("c1", 1, 50, "menu", "cola"),
      item("b2", 1, 200, "menu", "burger"),
      item("c2", 1, 50, "menu", "cola"),
    ];
    const order = { finalAmount: 500, orderItems: combo };

    it("shows two menus as one line that can be paid one at a time", () => {
      const [line] = payableLines(order, 0, new Map());
      expect(line).toMatchObject({ quantity: 2, remainingQuantity: 2 });
      expect(line.unitAmount.toNumber()).toBe(250);
      expect(line.remainingAmount.toNumber()).toBe(500);

      const paid = new Map([
        ["b1", 1],
        ["c1", 1],
      ]);
      const [after] = payableLines(order, 250, paid);
      expect(after).toMatchObject({ paidQuantity: 1, remainingQuantity: 1 });
      expect(
        expandCombos(combo, [{ orderItemId: "menu", quantity: 1 }], paid).map(
          (e) => e.orderItemId,
        ),
      ).toEqual(["b2", "c2"]);
    });

    it("refuses more menus than are left, and the ones a guest is paying", () => {
      const one = [{ orderItemId: "menu", quantity: 1 }];
      const all = new Map(combo.map((c) => [c.id, 1]));
      expect(() => expandCombos(combo, one, all)).toThrow("kalmadı");
      expect(() => expandCombos(combo, one, new Map(), all)).toThrow(
        "telefonundan",
      );
    });
  });

  it("spreads a fixed card charge over its lines exactly", () => {
    const parts = spreadAmount(
      [
        { orderItemId: "a", quantity: 1, amount: new Prisma.Decimal(10) },
        { orderItemId: "b", quantity: 1, amount: new Prisma.Decimal(20) },
      ],
      new Prisma.Decimal("29.98"),
    );
    expect(parts.reduce((s, p) => s + p.amount.toNumber(), 0)).toBeCloseTo(
      29.98,
      5,
    );
  });
});
