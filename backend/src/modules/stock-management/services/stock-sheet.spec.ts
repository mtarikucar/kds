import {
  SHEET_FIELDS,
  headerFor,
  readHeader,
  readNumber,
  readUnit,
  unitLabel,
} from "./stock-sheet";
import { StockUnit } from "../../../common/constants/stock-management.enum";

describe("stock sheet", () => {
  it.each(["tr", "en", "ru", "uz", "ar"])(
    "reads back its own headers and units in %s",
    (lang) => {
      const cols = readHeader(SHEET_FIELDS.map((f) => headerFor(f, lang)));
      expect(cols).toEqual(
        Object.fromEntries(SHEET_FIELDS.map((f, i) => [f, i])),
      );
      for (const u of Object.values(StockUnit))
        expect(readUnit(unitLabel(u, lang))).toBe(u);
    },
  );

  it("reads headers however they are typed, and no header out of a title line", () => {
    expect(
      readHeader(["MALZEME ADI *", "BİRİM", "Miktar (kg)", "Birim Fiyatı"]),
    ).toEqual({
      name: 0,
      unit: 1,
      currentStock: 2,
      costPerUnit: 3,
    });
    expect(readHeader(["Stok", "", ""])).toBeNull();
    expect(readHeader(["Malzeme"])).toBeNull();
  });

  it.each([
    ["1.250,50", false, 1250.5],
    ["1,250.50", false, 1250.5],
    ["1.250.000", false, 1250000],
    ["12,5 kg", false, 12.5],
    ["₺40", false, 40],
    ["1.125", false, 1.125],
    ["1.250", true, 1250],
    ["0.250", true, 0.25],
    ["-0,1", false, -0.1],
    ["", false, undefined],
    ["yok", false, null],
    ["12-15", false, null],
  ])("reads %p as a number", (raw, comma, expected) => {
    expect(readNumber(raw as string, comma as boolean)).toBe(expected);
  });
});
