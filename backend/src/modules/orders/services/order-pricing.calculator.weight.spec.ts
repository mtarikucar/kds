import { BadRequestException } from "@nestjs/common";
import {
  formatWeight,
  OrderPricingCalculator,
  weightNote,
} from "./order-pricing.calculator";

describe("OrderPricingCalculator — tartılı satış", () => {
  const calc = new OrderPricingCalculator();
  const products = new Map<string, any>([
    ["cheese", { price: 400, taxRate: 1, soldByWeight: true }],
    ["tea", { price: 20, taxRate: 10 }],
  ]);

  it("charges price per kg x weighed kg and keeps qty x unit", () => {
    const r = calc.priceItems(
      [{ productId: "cheese", quantity: 2, weightGrams: 450, notes: "dilimli" }],
      products,
      new Map(),
    );
    expect(r.orderItems[0]).toMatchObject({
      unitPrice: 180,
      subtotal: 360,
      weightGrams: 450,
      notes: "0,450 kg · dilimli",
    });
    expect(r.totalAmount).toBe(360);
  });

  it("refuses a weighed product without a weight", () => {
    expect(() =>
      calc.priceItems([{ productId: "cheese", quantity: 1 }], products, new Map()),
    ).toThrow(BadRequestException);
  });

  it("ignores weightGrams on ordinary products", () => {
    const r = calc.priceItems(
      [{ productId: "tea", quantity: 3, weightGrams: 999 }],
      products,
      new Map(),
    );
    expect(r.orderItems[0].unitPrice).toBe(20);
    expect(r.orderItems[0]).not.toHaveProperty("weightGrams");
  });

  it("applies the per-kg campaign price before weighing", () => {
    const camp = new Map<string, any>([
      ["cheese", { price: 400, campaignPrice: 300, soldByWeight: true }],
    ]);
    const r = calc.priceItems(
      [{ productId: "cheese", quantity: 1, weightGrams: 500 }],
      camp,
      new Map(),
    );
    expect(r.orderItems[0]).toMatchObject({ unitPrice: 150, listUnitPrice: 200 });
  });
});

describe("weightNote", () => {
  it("formats and does not stack the weight twice", () => {
    expect(formatWeight(1250)).toBe("1,250 kg");
    expect(weightNote(300, "0,450 kg · az pişmiş")).toBe("0,300 kg · az pişmiş");
    expect(weightNote(300, "0,450 kg")).toBe("0,300 kg");
  });
});
