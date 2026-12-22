import { scannableQrColor } from "./qr-colors.util";

describe("scannableQrColor", () => {
  it("keeps a brand colour a camera can read", () => {
    expect(scannableQrColor("#14532D")).toBe("#14532D");
    expect(scannableQrColor("#7c3aed")).toBe("#7c3aed");
  });

  it("falls back to black for pale, missing or broken colours", () => {
    for (const c of ["#FFD400", "#fde047", "#fff", "#F97316", "", null, undefined, "red"])
      expect(scannableQrColor(c)).toBe("#000000");
  });
});
