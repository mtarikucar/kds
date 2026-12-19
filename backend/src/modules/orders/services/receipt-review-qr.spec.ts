import { ReceiptSnapshotBuilder } from "./receipt-snapshot.builder";
import { pickReviewUrl } from "./payment-finalizer.service";

describe("receipt 'Bizi değerlendirin' QR", () => {
  const order: any = {
    id: "o1",
    orderNumber: "ORD-1",
    type: "DINE_IN",
    totalAmount: 100,
    taxAmount: 9.09,
    discount: 0,
    finalAmount: 100,
    notes: null,
    createdAt: new Date(),
    table: null,
    orderItems: [],
  };
  const payment = { method: "CASH", transactionId: null, paidAt: new Date() };

  it("adds the review link when the business set one", () => {
    const snap = new ReceiptSnapshotBuilder().buildReceiptSnapshot({
      tenant: {
        id: "t",
        name: "Cafe",
        currency: "TRY",
        reviewUrl: "https://g.page/r/abc/review",
      },
      order,
      payment,
    });
    expect(snap.review).toEqual({
      url: "https://g.page/r/abc/review",
      label: "Bizi değerlendirin",
    });
  });

  it("leaves receipts unchanged without a link", () => {
    const snap = new ReceiptSnapshotBuilder().buildReceiptSnapshot({
      tenant: { id: "t", name: "Cafe", currency: "TRY" },
      order,
      payment,
    });
    expect(snap).not.toHaveProperty("review");
  });

  it("prefers the branch link over the tenant-wide one", () => {
    const rows = [
      { branchId: null, googleReviewUrl: "https://a" },
      { branchId: "b2", googleReviewUrl: "https://b" },
    ];
    expect(pickReviewUrl(rows, "b2")).toBe("https://b");
    expect(pickReviewUrl(rows, "b9")).toBe("https://a");
    expect(pickReviewUrl(undefined, "b2")).toBeNull();
  });
});
