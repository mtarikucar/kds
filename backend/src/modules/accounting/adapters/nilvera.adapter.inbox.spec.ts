import { NilveraAdapter } from "./nilvera.adapter";

describe("NilveraAdapter inbox and e-İrsaliye", () => {
  const http = { get: jest.fn(), post: jest.fn(), defaults: {} };
  const adapter = new NilveraAdapter();
  (adapter as any).httpClient = http;
  adapter.setApiBase("https://api.nilvera.com");

  it("maps the received invoices", async () => {
    http.get.mockResolvedValue({
      data: {
        TotalCount: 1,
        Content: [
          {
            UUID: "ABC-1",
            InvoiceNumber: "TDR2026000000042",
            IssueDate: "2026-12-20T00:00:00",
            InvoiceType: "SATIS",
            SenderName: "Toptancı",
            SenderTaxNumber: "9876543210",
            PayableAmount: 1010,
            CurrencyCode: "TRY",
          },
        ],
      },
    });
    const out = await adapter.listIncomingInvoices("k", {
      from: "2026-12-01",
      to: "2026-12-25",
    });
    expect(out).toEqual({
      truncated: false,
      invoices: [
        {
          uuid: "abc-1",
          invoiceNumber: "TDR2026000000042",
          issueDate: "2026-12-20",
          type: "SATIS",
          senderName: "Toptancı",
          senderTaxId: "9876543210",
          total: 1010,
          currency: "TRY",
        },
      ],
    });
  });

  it("sends the despatch note's own XML", async () => {
    http.post.mockResolvedValue({ data: [{ UUID: "d-1" }] });
    const out = await adapter.pushDespatch("k", {
      xml: "<DespatchAdvice/>",
      documentNumber: "IRS2026000000001",
      taxId: "1234567890",
    });
    expect(out.externalId).toBe("d-1");
    expect(http.post.mock.calls[0][0]).toBe(
      "https://api.nilvera.com/edespatch/Send/Xml",
    );
  });
});
