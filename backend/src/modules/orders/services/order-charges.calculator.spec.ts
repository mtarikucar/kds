import {
  chargeLines,
  computeOrderCharges,
  includedTax,
} from "./order-charges.calculator";

describe("computeOrderCharges", () => {
  const settings = {
    coverChargePerGuest: "25.00",
    serviceChargePercent: "10",
    chargesTaxRate: 10,
  };

  it("leaves an order without charges exactly as before", () => {
    const r = computeOrderCharges({
      orderType: "DINE_IN",
      itemsTotal: 200,
      itemsTax: 18.18,
      discount: 20,
      settings: null,
    });
    expect(r).toEqual({
      coverCharge: 0,
      serviceCharge: 0,
      deliveryFee: 0,
      totalAmount: 200,
      discount: 20,
      finalAmount: 180,
      taxAmount: 16.36,
    });
  });

  it("adds cover per guest and service on the discounted items", () => {
    const r = computeOrderCharges({
      orderType: "DINE_IN",
      guestCount: 3,
      itemsTotal: 300,
      itemsTax: 27.27,
      discount: 50,
      settings,
    });
    expect(r.coverCharge).toBe(75);
    expect(r.serviceCharge).toBe(25);
    expect(r.totalAmount).toBe(400);
    expect(r.discount).toBe(50);
    expect(r.finalAmount).toBe(350);
    expect(r.taxAmount).toBeCloseTo(22.73 + 9.09, 2);
  });

  it("charges nothing on takeaway or delivery", () => {
    const r = computeOrderCharges({
      orderType: "TAKEAWAY",
      guestCount: 2,
      itemsTotal: 100,
      itemsTax: 0,
      discount: 0,
      settings,
    });
    expect(r.coverCharge + r.serviceCharge).toBe(0);
    expect(r.finalAmount).toBe(100);
  });

  it("caps the discount at the items total, never touching the charges", () => {
    const r = computeOrderCharges({
      orderType: "DINE_IN",
      guestCount: 2,
      itemsTotal: 40,
      itemsTax: 0,
      discount: 100,
      settings,
    });
    expect(r.discount).toBe(40);
    expect(r.serviceCharge).toBe(0);
    expect(r.finalAmount).toBe(50);
  });

  it("extracts KDV from an inclusive amount", () => {
    expect(includedTax(110, 10)).toBe(10);
    expect(includedTax(0, 10)).toBe(0);
  });
});

describe("chargeLines", () => {
  it("emits per-guest cover lines and one service line", () => {
    expect(
      chargeLines({ coverCharge: 75, serviceCharge: 25, guestCount: 3 }),
    ).toEqual([
      {
        productId: "KUVER",
        productName: "Kuver",
        quantity: 3,
        unitPrice: 25,
        modifierTotal: 0,
        taxRate: 10,
      },
      {
        productId: "SERVIS",
        productName: "Servis ücreti",
        quantity: 1,
        unitPrice: 25,
        modifierTotal: 0,
        taxRate: 10,
      },
    ]);
  });

  it("emits nothing for an order without charges", () => {
    expect(chargeLines({ coverCharge: "0", serviceCharge: "0" })).toEqual([]);
  });
});

describe("fiscal lines with charges", () => {
  it("still add up to finalAmount", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { buildFiscalLines } = require("./fiscal-line-builder");
    const settings = {
      coverChargePerGuest: 20,
      serviceChargePercent: 10,
      chargesTaxRate: 10,
    };
    const r = computeOrderCharges({
      orderType: "DINE_IN",
      guestCount: 2,
      itemsTotal: 230,
      itemsTax: 0,
      discount: 30,
      settings,
    });
    const items = [
      {
        productId: "p1",
        quantity: 2,
        unitPrice: 100,
        modifierTotal: 0,
        taxRate: 10,
      },
      {
        productId: "p2",
        quantity: 1,
        unitPrice: 30,
        modifierTotal: 0,
        taxRate: 10,
      },
      ...chargeLines({ ...r, guestCount: 2 }),
    ];
    const { netCents } = buildFiscalLines(items, r.discount);
    expect(netCents).toBe(Math.round(r.finalAmount * 100));
  });
});

describe("delivery fee", () => {
  it("folds a flat delivery fee into the totals and its KDV", () => {
    const r = computeOrderCharges({
      orderType: "DELIVERY",
      itemsTotal: 200,
      itemsTax: 18.18,
      discount: 0,
      settings: { chargesTaxRate: 10 },
      deliveryFee: 30,
    });
    expect(r.deliveryFee).toBe(30);
    expect(r.totalAmount).toBe(230);
    expect(r.finalAmount).toBe(230);
    expect(r.taxAmount).toBeCloseTo(18.18 + 2.73, 2);
  });

  it("keeps the fee out of the discount base", () => {
    const r = computeOrderCharges({
      orderType: "DELIVERY",
      itemsTotal: 100,
      itemsTax: 9.09,
      discount: 500,
      settings: null,
      deliveryFee: 25,
    });
    expect(r.discount).toBe(100);
    expect(r.finalAmount).toBe(25);
  });

  it("prints a Teslimat ücreti line", () => {
    const lines = chargeLines({ deliveryFee: 40 });
    expect(lines).toEqual([
      expect.objectContaining({
        productId: "TESLIMAT",
        productName: "Teslimat ücreti",
        unitPrice: 40,
        quantity: 1,
      }),
    ]);
  });
});
