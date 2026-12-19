import { computeOnlineDeliveryFee } from "./online-delivery.util";

describe("computeOnlineDeliveryFee", () => {
  it("charges the flat fee below the free threshold", () => {
    expect(computeOnlineDeliveryFee(150, "30.00", "300")).toBe(30);
  });
  it("waives the fee at or above the threshold", () => {
    expect(computeOnlineDeliveryFee(300, 30, 300)).toBe(0);
    expect(computeOnlineDeliveryFee(450, 30, 300)).toBe(0);
  });
  it("never waives when the threshold is 0", () => {
    expect(computeOnlineDeliveryFee(10000, 25, 0)).toBe(25);
  });
  it("is free when no fee is set", () => {
    expect(computeOnlineDeliveryFee(50, 0, 0)).toBe(0);
    expect(computeOnlineDeliveryFee(50, null, null)).toBe(0);
  });
});
