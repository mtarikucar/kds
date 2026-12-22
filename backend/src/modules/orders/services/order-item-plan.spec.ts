import { ConflictException } from "@nestjs/common";
import {
  childrenPerCombo,
  combosTouched,
  isDivisibleCombo,
  pickCombos,
} from "./combo-units";
import {
  planOrderItems,
  RequestedLine,
  StoredLine,
  PlanInput,
} from "./order-item-plan";

const row = (id: string, over: Partial<StoredLine> = {}): StoredLine => ({
  id,
  productId: "soup",
  quantity: 1,
  status: "PENDING",
  notes: null,
  unitPrice: 100,
  modifierTotal: 0,
  subtotal: 100 * (over.quantity ?? 1),
  taxRate: 10,
  taxAmount: 9.09 * (over.quantity ?? 1),
  ...over,
});
const want = (over: Partial<RequestedLine> = {}): RequestedLine => ({
  productId: "soup",
  quantity: 1,
  ...over,
});
const plan = (
  stored: StoredLine[],
  requested: RequestedLine[],
  over: Partial<PlanInput> = {},
) => planOrderItems({ stored, requested, lockedUnits: new Map(), ...over });
const summary = (p: ReturnType<typeof plan>) =>
  p.rows.map((r) => [r.id, r.quantity, r.subtotal]);

describe("planOrderItems", () => {
  it("changes nothing when the same bill is sent back", () => {
    const p = plan([row("a", { quantity: 2 })], [want({ quantity: 2 })]);
    expect(p.rows.map((r) => r.changed)).toEqual([false]);
    expect([p.additions, p.deletedIds, p.voided]).toEqual([[], [], []]);
  });

  it("keeps the stored row and its price; extra units become a new line", () => {
    const p = plan([row("a", { quantity: 2 })], [want({ quantity: 5 })]);
    expect(summary(p)).toEqual([["a", 2, 200]]);
    expect(p.additions.map((a) => a.quantity)).toEqual([3]);
  });

  it("takes removed units off the row the kitchen has not started", () => {
    const p = plan(
      [row("cooking", { status: "PREPARING" }), row("waiting")],
      [want()],
    );
    expect(summary(p)).toEqual([["cooking", 1, 100]]);
    expect(p.deletedIds).toEqual(["waiting"]);
    expect(p.voided.map((v) => [v.source.id, v.quantity])).toEqual([
      ["waiting", 1],
    ]);
  });

  it("merges two identical stored rows against one cart line without moving either", () => {
    const p = plan(
      [row("a"), row("b", { quantity: 2 })],
      [want({ quantity: 3 })],
    );
    expect(summary(p)).toEqual([
      ["a", 1, 100],
      ["b", 2, 200],
    ]);
    expect(p.additions).toEqual([]);
  });

  it("never drops units that are paid or being paid", () => {
    const lockedUnits = new Map([["a", 2]]);
    const stored = [row("a", { quantity: 3 })];
    expect(
      summary(plan(stored, [want({ quantity: 2 })], { lockedUnits })),
    ).toEqual([["a", 2, 200]]);
    expect(() => plan(stored, [want()], { lockedUnits })).toThrow(
      ConflictException,
    );
  });

  it("makes one unit ikram: the paid unit stays on the old row", () => {
    const p = plan(
      [row("a", { quantity: 2 })],
      [want(), want({ complimentary: true })],
      { lockedUnits: new Map([["a", 1]]) },
    );
    const [main, comp] = p.rows;
    expect([main.id, main.quantity, main.subtotal]).toEqual(["a", 1, 100]);
    expect([
      comp.splitFrom,
      comp.quantity,
      comp.subtotal,
      comp.listUnitPrice,
    ]).toEqual(["a", 1, 0, 100]);
  });

  it("gives the original price back when an ikram is undone", () => {
    const p = plan(
      [
        row("a", {
          unitPrice: 0,
          subtotal: 0,
          taxAmount: 0,
          isComplimentary: true,
          listUnitPrice: 115,
          modifiers: [{ modifierId: "m", quantity: 1, priceAdjustment: 15 }],
        }),
      ],
      [want({ modifiers: [{ modifierId: "m", quantity: 1 }] })],
    );
    const [r] = p.rows;
    expect([r.unitPrice, r.modifierTotal, r.subtotal, r.listUnitPrice]).toEqual(
      [100, 15, 115, null],
    );
    expect(r.taxAmount).toBe(10.45);
  });

  it("splits a line when only some units get a note, and marks a held unit as fired", () => {
    const p = plan(
      [row("a", { quantity: 3, held: true })],
      [want({ quantity: 2, held: true }), want({ notes: "tuzsuz" })],
    );
    expect(p.rows.map((r) => [r.quantity, r.notes, r.held, r.fired])).toEqual([
      [2, null, true, false],
      [1, "tuzsuz", false, true],
    ]);
    expect(p.voided).toEqual([]);
  });

  it("does not confuse two weighed lines of the same product", () => {
    const p = plan(
      [row("light", { weightGrams: 300 }), row("heavy", { weightGrams: 700 })],
      [want({ weightGrams: 700 })],
    );
    expect(p.rows.map((r) => r.id)).toEqual(["heavy"]);
    expect(p.deletedIds).toEqual(["light"]);
  });

  it("leaves rows another device added alone, and refuses a stale edit", () => {
    const stored = [row("a"), row("new", { productId: "tea" })];
    const p = plan(stored, [want({ quantity: 2 })], {
      baseItems: [{ id: "a", quantity: 1 }],
    });
    expect(p.rows.map((r) => r.id)).toEqual(["a", "new"]);
    expect(p.additions.map((a) => a.quantity)).toEqual([1]);
    expect(() =>
      plan(stored, [want()], { baseItems: [{ id: "a", quantity: 2 }] }),
    ).toThrow(ConflictException);
  });

  describe("combos", () => {
    const child = (id: string, productId: string, subtotal: number) =>
      row(id, {
        productId,
        subtotal,
        unitPrice: subtotal,
        parentOrderItemId: "m",
      });
    const stored = [
      row("m", { productId: "menu", quantity: 2, unitPrice: 0, subtotal: 0 }),
      child("b1", "burger", 120),
      child("b2", "burger", 120),
      child("c1", "cola", 30),
      child("c2", "cola", 30),
    ];
    const menu = (quantity: number): RequestedLine => ({
      productId: "menu",
      quantity,
      comboSelections: [
        { groupId: "g1", componentProductId: "burger" },
        { groupId: "g2", componentProductId: "cola" },
      ],
    });

    it("drops one whole menu and keeps the paid one's components", () => {
      const p = plan(stored, [menu(1)], {
        lockedUnits: new Map([
          ["b2", 1],
          ["c2", 1],
        ]),
      });
      expect(p.rows[0].quantity).toBe(1);
      expect(p.rows[0].children.map((c) => c.source.id).sort()).toEqual([
        "b2",
        "c2",
      ]);
      expect([...p.deletedIds].sort()).toEqual(["b1", "c1"]);
    });

    it("refuses to drop a menu when both have a paid component", () => {
      expect(() =>
        plan(stored, [menu(1)], {
          lockedUnits: new Map([
            ["b1", 1],
            ["b2", 1],
          ]),
        }),
      ).toThrow(ConflictException);
    });

    it("treats a different selection as another menu", () => {
      const other: RequestedLine = {
        ...menu(2),
        comboSelections: [
          { groupId: "g1", componentProductId: "burger" },
          { groupId: "g2", componentProductId: "ayran" },
        ],
      };
      const p = plan(stored, [other]);
      expect(p.rows).toEqual([]);
      expect(p.additions.map((a) => a.quantity)).toEqual([2]);
    });
  });
});

describe("combo units", () => {
  const kids = ["b1", "b2", "c1", "c2"].map((id) => ({
    id,
    productId: id[0],
  }));

  it("counts components per single menu", () => {
    expect([...childrenPerCombo(2, kids)]).toEqual([
      ["b", 1],
      ["c", 1],
    ]);
    expect(isDivisibleCombo(2, kids)).toBe(true);
    expect(isDivisibleCombo(3, kids)).toBe(false);
  });

  it("counts a menu as touched as soon as one component is taken", () => {
    expect(combosTouched(2, kids, (id) => id === "b1")).toBe(1);
    expect(combosTouched(2, kids, (id) => id[0] === "b")).toBe(2);
  });

  it("picks whole free menus or nothing", () => {
    expect(
      pickCombos(2, kids, 1, (id) => id === "b1")?.map((k) => k.id),
    ).toEqual(["b2", "c1"]);
    expect(pickCombos(2, kids, 2, (id) => id === "b1")).toBeNull();
  });
});
