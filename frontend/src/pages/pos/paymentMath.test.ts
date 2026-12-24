import { describe, expect, it } from "vitest";
import type { PayableItem } from "../../types";
import {
  cashSuggestions,
  nextShareKurus,
  parseKurus,
  pickedKurus,
} from "./paymentMath";

const tea = {
  orderItemId: "tea",
  quantity: 3,
  paidQuantity: 1,
  remainingQuantity: 2,
  unitTotal: "3.33",
  remainingTotal: "6.67",
} as PayableItem;

describe("paymentMath", () => {
  it("reads amounts with a comma or a dot, and nothing else", () => {
    expect(parseKurus("60,50")).toBe(6050);
    expect(parseKurus("60.5")).toBe(6050);
    expect(parseKurus("60.")).toBe(6000);
    for (const bad of ["", "abc", "1,234", "-5", "1.2.3"])
      expect(parseKurus(bad)).toBeNaN();
  });

  it("charges the exact rest for the last units and drops units paid elsewhere", () => {
    expect(pickedKurus([tea], { tea: 1 })).toBe(333);
    expect(pickedKurus([tea], { tea: 2 })).toBe(667);
    expect(pickedKurus([tea], { tea: 9 })).toBe(667);
  });

  it("splits by people without losing a kuruş", () => {
    let due = 10001;
    const shares = [3, 2, 1].map((left) => {
      const share = nextShareKurus(due, left);
      due -= share;
      return share;
    });
    expect(shares).toEqual([3333, 3334, 3334]);
    expect(due).toBe(0);
  });

  it("suggests only notes above the amount", () => {
    expect(cashSuggestions(36500)).toEqual([400, 500]);
    expect(cashSuggestions(20000)).toEqual([500]);
    expect(cashSuggestions(120000)).toEqual([1500]);
    expect(cashSuggestions(0)).toEqual([]);
  });
});
