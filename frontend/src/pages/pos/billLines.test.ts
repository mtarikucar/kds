import { describe, it, expect } from "vitest";
import type { CartItem } from "./posTypes";
import { countUnits, nextBillAction, splitBill } from "./billLines";
import {
  setLineComplimentary,
  setLineHold,
  setLineNote,
  getCartLineId,
} from "./posCart";

const item = (id: string, quantity: number, extra: Partial<CartItem> = {}) =>
  ({ id, name: id, price: 10, quantity, ...extra }) as CartItem;
const short = (rows: { line: CartItem; quantity: number }[]) =>
  rows.map((r) => `${r.quantity}x${r.line.id}`);

describe("splitBill", () => {
  it("calls everything new while nothing is saved", () => {
    const s = splitBill(null, [item("a", 2), item("b", 1)]);
    expect(short(s.fresh)).toEqual(["2xa", "1xb"]);
    expect(s.sent).toEqual([]);
    expect(countUnits(s.fresh)).toBe(3);
  });

  it("shows only the extra units of a saved line as new", () => {
    const s = splitBill([item("a", 2)], [item("a", 3), item("b", 1)]);
    expect(short(s.sent)).toEqual(["2xa"]);
    expect(short(s.fresh)).toEqual(["1xa", "1xb"]);
  });

  it("keeps a saved line saved when it is made free, held or noted", () => {
    const base = [item("a", 2)];
    const id = getCartLineId(base[0]);
    for (const cart of [
      setLineComplimentary(base, id, true),
      setLineNote(base, id, "az pişmiş"),
    ]) {
      const s = splitBill(base, cart);
      expect(short(s.sent)).toEqual(["2xa"]);
      expect(s.fresh).toEqual([]);
      expect(s.removed).toEqual([]);
    }
    expect(short(splitBill(base, setLineHold(base, id, true, 2)).held)).toEqual(
      ["2xa"],
    );
  });

  it("prefers the unchanged line when the same product is there twice", () => {
    const base = [item("a", 1)];
    const free = item("a", 1, { complimentary: true, lineId: "a::comp" });
    const s = splitBill(base, [free, item("a", 1)]);
    expect(s.sent[0].line.complimentary).toBeUndefined();
    expect(s.fresh[0].line.complimentary).toBe(true);
  });

  it("lists saved units that were taken off", () => {
    const s = splitBill([item("a", 3), item("b", 1)], [item("a", 1)]);
    expect(short(s.sent)).toEqual(["1xa"]);
    expect(short(s.removed)).toEqual(["2xa", "1xb"]);
  });

  it("never mixes different options or weights", () => {
    const withCheese = item("a", 1, {
      modifiers: [
        { modifierId: "m1", name: "Peynir", priceAdjustment: 5, quantity: 1 },
      ],
    });
    const s = splitBill(
      [item("a", 1), item("k", 1, { weightGrams: 500 })],
      [withCheese, item("k", 1, { weightGrams: 250 })],
    );
    expect(short(s.fresh)).toEqual(["1xa", "1xk"]);
    expect(short(s.removed)).toEqual(["1xa", "1xk"]);
  });
});

describe("nextBillAction", () => {
  const at = (over: Partial<Parameters<typeof nextBillAction>[0]>) =>
    nextBillAction({
      itemCount: 2,
      toKitchen: 0,
      isSaved: true,
      isDirty: false,
      isTwoStep: true,
      ...over,
    });

  it("sends new items, saves other changes, then takes the payment", () => {
    expect(at({ isSaved: false, toKitchen: 2 })).toBe("send");
    expect(at({ isDirty: true, toKitchen: 1 })).toBe("send");
    expect(at({ isDirty: true })).toBe("save");
    expect(at({ isSaved: false })).toBe("save"); // everything on hold
    expect(at({})).toBe("pay");
  });

  it("goes straight to payment where orders are paid on the spot", () => {
    expect(at({ isTwoStep: false, isSaved: false, toKitchen: 2 })).toBe("pay");
  });

  it("offers nothing on an empty bill", () => {
    expect(at({ itemCount: 0, isDirty: true })).toBe("none");
  });
});
