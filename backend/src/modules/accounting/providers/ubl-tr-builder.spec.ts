import {
  generateUblTrXml,
  istanbulDateTime,
  issueTime,
  splitAddress,
  toGibInvoiceId,
} from "./ubl-tr-builder";
import { parseUblTrInvoice } from "./ubl-tr-invoice-parser";
import { AccountingInvoiceData } from "../adapters/accounting-adapter.interface";

const base: AccountingInvoiceData = {
  invoiceNumber: "FTR-000123",
  issueDate: "2026-12-22",
  currency: "TRY",
  sellerName: "Lezzet Lokantası",
  sellerTaxId: "1234567801",
  sellerTaxOffice: "Ereğli",
  sellerAddress: "Türbe Mah. 92236 Sk. No:14 Ereğli/Konya",
  items: [
    {
      description: "Çay",
      quantity: 2,
      unitPrice: 50,
      taxRate: 20,
      lineSubtotal: 100,
      lineTax: 20,
    },
    {
      description: "Kebap",
      quantity: 1,
      unitPrice: 200,
      taxRate: 10,
      lineSubtotal: 200,
      lineTax: 20,
    },
  ],
  totalAmount: 340,
};

/** Top-level child element names of <Invoice>, in document order. */
function topLevelOrder(xml: string): string[] {
  const body = xml.slice(xml.indexOf(">", xml.indexOf("<Invoice")) + 1);
  const names: string[] = [];
  let depth = 0;
  const re = /<(\/?)([a-zA-Z0-9:_-]+)[^>]*?(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const [, close, name, selfClose] = m;
    if (name === "Invoice") break;
    if (close) depth--;
    else {
      if (depth === 0) names.push(name);
      if (!selfClose) depth++;
    }
  }
  return names;
}

describe("generateUblTrXml (UBL-TR 1.2)", () => {
  it("emits the header elements in the GİB XSD order (NES rejected CopyIndicator/UUID order)", () => {
    const order = topLevelOrder(generateUblTrXml(base));
    expect(order.slice(0, 15)).toEqual([
      "ext:UBLExtensions",
      "cbc:UBLVersionID",
      "cbc:CustomizationID",
      "cbc:ProfileID",
      "cbc:ID",
      "cbc:CopyIndicator",
      "cbc:UUID",
      "cbc:IssueDate",
      "cbc:IssueTime",
      "cbc:InvoiceTypeCode",
      "cbc:DocumentCurrencyCode",
      "cbc:LineCountNumeric",
      "cac:AdditionalDocumentReference",
      "cac:Signature",
      "cac:AccountingSupplierParty",
    ]);
    expect(order.slice(15)).toEqual([
      "cac:AccountingCustomerParty",
      "cac:TaxTotal",
      "cac:LegalMonetaryTotal",
      "cac:InvoiceLine",
      "cac:InvoiceLine",
    ]);
  });

  it("uses a GİB-format ID, an upper-case UUID and the line count", () => {
    const xml = generateUblTrXml(base);
    expect(xml).toContain("<cbc:ID>FTR2026000000123</cbc:ID>");
    expect(xml).toMatch(
      /<cbc:UUID>[A-F0-9]{8}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{12}<\/cbc:UUID>/,
    );
    expect(xml).toContain("<cbc:LineCountNumeric>2</cbc:LineCountNumeric>");
  });

  it("identifies the seller by VKN with name, tax office and parsed city", () => {
    const xml = generateUblTrXml(base);
    expect(xml).toContain('<cbc:ID schemeID="VKN_TCKN">1234567801</cbc:ID>');
    expect(xml).toContain('<cbc:ID schemeID="VKN">1234567801</cbc:ID>');
    expect(xml).toContain(
      "<cbc:CitySubdivisionName>Ereğli</cbc:CitySubdivisionName>",
    );
    expect(xml).toContain("<cbc:CityName>Konya</cbc:CityName>");
    expect(xml).toContain("<cbc:Name>Ereğli</cbc:Name>"); // tax office
  });

  it("addresses an anonymous e-Arşiv buyer as TCKN 11111111111 with a Person", () => {
    const xml = generateUblTrXml(base);
    expect(xml).toContain("<cbc:ProfileID>EARSIVFATURA</cbc:ProfileID>");
    expect(xml).toContain(
      "<cbc:DocumentTypeCode>SEND_TYPE</cbc:DocumentTypeCode>",
    );
    expect(xml).toContain('<cbc:ID schemeID="TCKN">11111111111</cbc:ID>');
    expect(xml).toContain("<cbc:FirstName>Nihai</cbc:FirstName>");
    expect(xml).toContain("<cbc:FamilyName>Tuketici</cbc:FamilyName>");
  });

  it("splits a named TCKN buyer into first and family name", () => {
    const xml = generateUblTrXml({
      ...base,
      customerName: "Ali Veli Yılmaz",
      customerTaxId: "12345678901",
    });
    expect(xml).toContain("<cbc:FirstName>Ali Veli</cbc:FirstName>");
    expect(xml).toContain("<cbc:FamilyName>Yılmaz</cbc:FamilyName>");
  });

  it("groups the header KDV by rate", () => {
    const xml = generateUblTrXml(base);
    const header = xml.slice(
      xml.indexOf("<cac:TaxTotal>"),
      xml.indexOf("<cac:LegalMonetaryTotal>"),
    );
    expect(header).toContain(
      '<cbc:TaxAmount currencyID="TRY">40.00</cbc:TaxAmount>',
    );
    expect(header.match(/<cac:TaxSubtotal>/g)).toHaveLength(2);
    expect(header).toContain("<cbc:Percent>20</cbc:Percent>");
    expect(header).toContain("<cbc:Percent>10</cbc:Percent>");
  });

  it("marks tevkifat invoices TEVKIFAT and splits the withheld amount over the lines", () => {
    const xml = generateUblTrXml({
      ...base,
      eDocumentType: "EFATURA",
      customerName: "Alıcı Ltd.",
      customerTaxId: "1234567802",
      withholdingTaxAmount: 20,
      withholdingCode: "601",
    });
    expect(xml).toContain("<cbc:ProfileID>TICARIFATURA</cbc:ProfileID>");
    expect(xml).toContain(
      "<cbc:InvoiceTypeCode>TEVKIFAT</cbc:InvoiceTypeCode>",
    );
    expect(xml).toContain(
      '<cbc:PayableAmount currencyID="TRY">320.00</cbc:PayableAmount>',
    );
    // invoice level + one per line
    expect(xml.match(/<cac:WithholdingTaxTotal>/g)).toHaveLength(3);
    expect(xml).toContain("<cbc:Percent>50</cbc:Percent>");
    expect(xml).toContain("<cbc:TaxTypeCode>601</cbc:TaxTypeCode>");
  });
});

describe("toGibInvoiceId", () => {
  it("keeps an ID that is already in GİB format", () => {
    expect(toGibInvoiceId("HTA2026000000001", "2026-12-22")).toBe(
      "HTA2026000000001",
    );
  });
  it("maps internal numbers onto series + year + 9 digits", () => {
    expect(toGibInvoiceId("FTR-000123", "2026-12-22")).toBe("FTR2026000000123");
    expect(toGibInvoiceId("ŞB-7", "2027-01-02")).toBe("SBX2027000000007");
  });
});

describe("splitAddress", () => {
  it("reads the District/City ending", () => {
    expect(splitAddress("Türbe Mah. No:14 Ereğli/Konya")).toEqual({
      street: "Türbe Mah. No:14",
      district: "Ereğli",
      city: "Konya",
    });
  });
  it("reads a comma-separated district and city", () => {
    expect(splitAddress("Bağdat Cad. No:1, Kadıköy, İstanbul")).toEqual({
      street: "Bağdat Cad. No:1",
      district: "Kadıköy",
      city: "İstanbul",
    });
  });
  it("never leaves the mandatory city fields empty", () => {
    expect(splitAddress(undefined)).toEqual({ district: "-", city: "-" });
    expect(splitAddress("Bağdat Cad. No:1")).toEqual({
      street: "Bağdat Cad. No:1",
      district: "-",
      city: "-",
    });
  });
});

describe("issue date/time on the Istanbul clock", () => {
  it("uses the given HH:mm:ss or falls back to the Istanbul time", () => {
    expect(issueTime("09:05:00")).toBe("09:05:00");
    expect(issueTime(undefined, new Date("2026-12-22T08:00:00Z"))).toBe(
      "11:00:00",
    );
  });
  it("rolls the date over at Istanbul midnight, not UTC midnight", () => {
    expect(istanbulDateTime(new Date("2026-12-22T22:30:00Z"))).toEqual({
      date: "2026-12-23",
      time: "01:30:00",
    });
  });
  it("emits the caller's IssueTime", () => {
    expect(generateUblTrXml({ ...base, issueTime: "14:15:16" })).toContain(
      "<cbc:IssueTime>14:15:16</cbc:IssueTime>",
    );
  });
});

describe("generateUblTrXml for goods returned to a supplier", () => {
  const ret: AccountingInvoiceData = {
    ...base,
    uuid: "0f8fad5b-d9cb-469f-a165-70867728950e",
    returnOf: { invoiceNumber: "TDR2026000000042", issueDate: "2026-12-20" },
    customerName: "Toptancı A.Ş.",
    customerTaxId: "9876543210",
    customerAddress: "Hal Yolu, Meram, Konya",
    items: [
      {
        description: "Domates",
        quantity: 4,
        unitCode: "KGM",
        unitPrice: 12.3456,
        taxRate: 1,
        lineSubtotal: 49.38,
        lineTax: 0.49,
      },
    ],
    totalAmount: 49.87,
  };

  it("is an IADE document that names the supplier's invoice", () => {
    const xml = generateUblTrXml({ ...ret, eDocumentType: "EFATURA" });
    expect(xml).toContain("<cbc:ProfileID>TEMELFATURA</cbc:ProfileID>");
    expect(xml).toContain("<cbc:InvoiceTypeCode>IADE</cbc:InvoiceTypeCode>");
    expect(xml).toContain(
      "<cbc:UUID>0F8FAD5B-D9CB-469F-A165-70867728950E</cbc:UUID>",
    );
    expect(xml).toMatch(
      /<cac:InvoiceDocumentReference>\s*<cbc:ID>TDR2026000000042<\/cbc:ID>\s*<cbc:IssueDate>2026-12-20</,
    );
    expect(xml).toContain('unitCode="KGM">4<');
    expect(xml).toContain(">12.3456</cbc:PriceAmount>");
    const order = topLevelOrder(xml);
    expect(order.indexOf("cac:BillingReference")).toBe(
      order.indexOf("cbc:LineCountNumeric") + 1,
    );
  });

  it("goes out as e-Arşiv when the supplier is not registered", () => {
    expect(
      generateUblTrXml({ ...ret, eDocumentType: "EARSIVFATURA" }),
    ).toContain("<cbc:ProfileID>EARSIVFATURA</cbc:ProfileID>");
  });

  it("is read back by our own parser", () => {
    expect(
      parseUblTrInvoice(generateUblTrXml({ ...ret, eDocumentType: "EFATURA" })),
    ).toMatchObject({
      uuid: ret.uuid,
      type: "IADE",
      subtotal: 49.38,
      taxAmount: 0.49,
      total: 49.87,
      seller: { name: "Lezzet Lokantası", taxId: "1234567801" },
      lines: [{ name: "Domates", quantity: 4, unitCode: "KGM", taxRate: 1 }],
    });
  });
});
