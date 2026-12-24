import { sortTablesByNumber, summarizeOpenBill } from "./table-listing";

const order = (over: object = {}) => ({
  status: "PREPARING",
  finalAmount: "100.00",
  guestCount: null,
  createdAt: new Date("2026-12-24T10:00:00Z"),
  payments: [],
  ...over,
});

describe("sortTablesByNumber", () => {
  it("reads table numbers as numbers", () => {
    const sorted = sortTablesByNumber(
      ["10", "2", "Bahçe 11", "1", "Bahçe 2"].map((number) => ({ number })),
    );
    expect(sorted.map((t) => t.number)).toEqual([
      "1",
      "2",
      "10",
      "Bahçe 2",
      "Bahçe 11",
    ]);
  });
});

describe("summarizeOpenBill", () => {
  it("adds up what is still owed on every open bill", () => {
    expect(
      summarizeOpenBill([
        order({
          guestCount: 2,
          payments: [{ amount: "30.50" }],
          createdAt: new Date("2026-12-24T10:20:00Z"),
        }),
        order({ finalAmount: "50.00", guestCount: 1 }),
      ]),
    ).toEqual({
      amount: "119.50",
      openedAt: new Date("2026-12-24T10:00:00Z"),
      guestCount: 3,
      orderCount: 2,
    });
  });

  it("leaves out a guest order waiting for approval", () => {
    expect(
      summarizeOpenBill([order({ status: "PENDING_APPROVAL" })]),
    ).toBeNull();
    expect(summarizeOpenBill([])).toBeNull();
  });
});
