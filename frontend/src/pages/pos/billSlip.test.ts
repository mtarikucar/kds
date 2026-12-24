import { describe, expect, it } from "vitest";
import type { Order } from "../../types";
import { encodeReceipt } from "../../lib/escposEncoder";
import { renderReceiptHtml } from "../../lib/browserPrint";
import { buildBillSlip } from "./billSlip";

const order = (over: object = {}) =>
  ({
    id: "o-1",
    orderNumber: "ORD-1-7",
    type: "DINE_IN",
    totalAmount: 270,
    discount: 20,
    finalAmount: 250,
    guestCount: 2,
    coverCharge: "30.00",
    serviceCharge: 0,
    payments: [],
    orderItems: [
      {
        id: "a",
        quantity: 2,
        subtotal: "90.00",
        product: { name: "Çorba" },
        notes: "az tuzlu",
        modifiers: [{ quantity: 2, modifier: { name: "Ekmek" } }],
      },
      {
        id: "m",
        quantity: 1,
        subtotal: "0",
        product: { name: "Menü" },
        modifiers: [],
      },
      {
        id: "m1",
        parentOrderItemId: "m",
        quantity: 1,
        subtotal: "100",
        product: { name: "Burger" },
      },
      {
        id: "m2",
        parentOrderItemId: "m",
        quantity: 1,
        subtotal: "50",
        product: { name: "Kola" },
      },
      {
        id: "c",
        quantity: 1,
        subtotal: "0",
        isComplimentary: true,
        product: { name: "Çay" },
      },
    ],
    ...over,
  }) as unknown as Order;
const slip = (over?: object) =>
  buildBillSlip(order(over), {
    restaurant: "Köşe",
    currency: "TRY",
    tableNumber: "3",
  });
const ascii = (b: Uint8Array) =>
  Array.from(b, (c) =>
    c >= 32 && c < 127 ? String.fromCharCode(c) : ".",
  ).join("");

describe("buildBillSlip", () => {
  it("lists what the guests pay for: options, one combo line, ikram and kuver", () => {
    const { items } = slip();
    expect(items.map((i) => [i.quantity, i.name, i.totalPrice])).toEqual([
      [2, "Çorba", "90.00"],
      [1, "Menü", "150.00"],
      [1, "Çay (İkram)", "0.00"],
      [2, "Kuver", "30.00"],
    ]);
    expect(items[0].modifiers).toEqual(["Ekmek x2"]);
    expect(items[1].modifiers).toEqual(["Burger", "Kola"]);
    // The lines add up to the subtotal the server holds.
    expect(items.reduce((sum, i) => sum + Number(i.totalPrice), 0)).toBe(270);
  });

  it("prints as an unpaid bill, never as a receipt", () => {
    const html = renderReceiptHtml(slip());
    expect(html).toContain("HESAP");
    expect(html).toContain("250,00 ₺");
    expect(html).toContain("mali değeri yoktur");
    expect(html).not.toContain("Ödeme:");
    expect(html).not.toContain("KALAN");
    expect(ascii(encodeReceipt(slip()))).not.toContain("Nakit");
    expect(ascii(encodeReceipt(slip()))).toContain("HESAP");
  });

  it("shows what is left once part of it is paid", () => {
    const paid = slip({ payments: [{ status: "COMPLETED", amount: "100" }] });
    expect(paid.bill).toEqual({ paid: "100.00", due: "150.00" });
    expect(renderReceiptHtml(paid)).toMatch(/KALAN.*150,00 ₺/);
    expect(ascii(encodeReceipt(paid))).toMatch(/KALAN +150,00 TL/);
  });
});
