import { parseUblTrInvoice } from "./ubl-tr-invoice-parser";

const xml = (totals: string, extra = "") => `<Invoice>
  <ID>TDR2026000000042</ID><UUID>ABCD</UUID><IssueDate>2026-12-20</IssueDate>
  <InvoiceTypeCode>SATIS</InvoiceTypeCode>
  <AccountingSupplierParty><Party>
    <PartyIdentification><ID schemeID="MERSISNO">0123456789012345</ID></PartyIdentification>
    <PartyIdentification><ID schemeID="TCKN">01234567890</ID></PartyIdentification>
    <Person><FirstName>Ayşe</FirstName><FamilyName>Kaya</FamilyName></Person>
  </Party></AccountingSupplierParty>${extra}
  <LegalMonetaryTotal>${totals}</LegalMonetaryTotal>
</Invoice>`;

describe("parseUblTrInvoice", () => {
  it("reads a sole trader's name and tax number, keeping leading zeros", () => {
    expect(
      parseUblTrInvoice(
        xml(
          "<TaxExclusiveAmount>100</TaxExclusiveAmount><PayableAmount>120</PayableAmount>",
        ),
      ),
    ).toMatchObject({
      uuid: "abcd",
      currency: "TRY",
      seller: { name: "Ayşe Kaya", taxId: "01234567890" },
      subtotal: 100,
      taxAmount: 20,
      total: 120,
    });
  });

  it("counts an advance payment as part of the invoice", () => {
    expect(
      parseUblTrInvoice(
        xml(
          "<TaxExclusiveAmount>100</TaxExclusiveAmount><PrepaidAmount>50</PrepaidAmount><PayableAmount>70</PayableAmount>",
        ),
      ).total,
    ).toBe(120);
  });

  it("owes the supplier only the VAT that was not withheld", () => {
    expect(
      parseUblTrInvoice(
        xml(
          "<TaxExclusiveAmount>100</TaxExclusiveAmount><PayableAmount>110</PayableAmount>",
          "<WithholdingTaxTotal><TaxAmount>10</TaxAmount></WithholdingTaxTotal>",
        ),
      ),
    ).toMatchObject({ taxAmount: 10, total: 110, withheld: 10 });
  });

  it.each([
    ["entities", '<!DOCTYPE a [<!ENTITY x "y">]><Invoice/>'],
    ["another document", "<DespatchAdvice/>"],
    ["a missing number", "<Invoice><UUID>a</UUID></Invoice>"],
  ])("refuses %s", (_, bad) => {
    expect(() => parseUblTrInvoice(bad)).toThrow();
  });
});
