import { inLocalTime, page, tidy, toText } from "./shape";

describe("what an assistant gets to see", () => {
  it("drops contact details and plumbing at any depth", () => {
    expect(
      tidy({
        id: "1",
        tenantId: "t",
        note: null,
        customer: { name: "Ayşe", phone: "+90", customerEmail: "a@b" },
        rows: [{ deliveryAddress: "x", total: 0 }],
        none: [],
      }),
    ).toEqual({
      id: "1",
      customer: { name: "Ayşe" },
      rows: [{ total: 0 }],
      none: [],
    });
  });

  it("shows times on the restaurant's clock and leaves days alone", () => {
    expect(
      inLocalTime(
        { at: "2026-12-29T21:30:00.000Z", day: "2026-12-29T00:00:00.000Z" },
        "Europe/Istanbul",
      ),
    ).toEqual({ at: "2026-12-30 00:30", day: "2026-12-29" });
  });

  it("does not call a cut list complete", () => {
    const row = (r: any) => r;
    expect(page([{ a: 1 }, { a: 2 }], row, 2)).toMatchObject({
      moreOnNextPage: true,
    });
    expect(page([{ a: 1 }], row, 2)).toMatchObject({ total: 1 });
    expect(page({ data: [{ a: 1 }], meta: { total: 9 } }, row)).toMatchObject({
      total: 9,
      shown: 1,
    });
  });

  it("shortens an endless answer and says so", () => {
    const text = toText({
      items: Array.from({ length: 5000 }, (_, i) => ({
        i,
        name: "x".repeat(40),
      })),
    });
    expect(text.length).toBeLessThanOrEqual(60_000);
    expect(JSON.parse(text).truncated).toBeTruthy();
  });
});
