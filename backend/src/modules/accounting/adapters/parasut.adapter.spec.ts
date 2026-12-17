import { ParasutAdapter } from "./parasut.adapter";

describe("ParasutAdapter.cancelInvoice", () => {
  it("calls the sales_invoices cancel endpoint", async () => {
    const adapter = new ParasutAdapter();
    const del = jest.fn().mockResolvedValue({ status: 200, data: {} });
    (adapter as any).httpClient.delete = del;
    await expect(adapter.cancelInvoice("tok", "123", "987")).resolves.toEqual({
      success: true,
    });
    expect(del).toHaveBeenCalledWith(
      "/v4/123/sales_invoices/987/cancel",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer tok" }),
      }),
    );
  });

  it("reports a refusal instead of claiming the invoice was voided", async () => {
    const adapter = new ParasutAdapter();
    (adapter as any).httpClient.delete = jest.fn().mockRejectedValue({
      response: { status: 422, data: { errors: [{ detail: "Fatura arşivlenmiş" }] } },
    });
    const res = await adapter.cancelInvoice("tok", "123", "987");
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/422.*Fatura arşivlenmiş.*manually/);
  });
});
