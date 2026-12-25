import { Prisma } from "@prisma/client";
import { XMLParser } from "fast-xml-parser";

export interface ParsedInvoice {
  uuid: string;
  invoiceNumber: string;
  /** YYYY-MM-DD */
  issueDate: string;
  /** SATIS, IADE, TEVKIFAT, ... */
  type: string;
  currency: string;
  seller: {
    name: string;
    taxId: string;
    taxOffice?: string;
    address?: string;
    phone?: string;
    email?: string;
  };
  /** Goods value after discounts, without taxes. */
  subtotal: number;
  /** What the taxes add to the amount owed (withheld VAT already taken off). */
  taxAmount: number;
  /** What is owed for this invoice. */
  total: number;
  withheld: number;
  lines: Array<{
    name: string;
    quantity: number;
    unitCode: string;
    unitPrice: number;
    net: number;
    taxRate: number | null;
  }>;
}

type Node = Record<string, any>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  removeNSPrefix: true,
  // "007" is a code and "1.10" is money: numbers are read where they are used.
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (name) =>
    [
      "InvoiceLine",
      "PartyIdentification",
      "TaxTotal",
      "TaxSubtotal",
      "WithholdingTaxTotal",
    ].includes(name),
});

/** Text of an element, whether or not it carries attributes. */
const text = (v: unknown): string => {
  if (Array.isArray(v)) return text(v[0]);
  if (v && typeof v === "object") return text((v as Node)["#text"]);
  return v == null ? "" : String(v).trim();
};
const money = (v: unknown): Prisma.Decimal => {
  const s = text(v);
  return /^-?\d+(\.\d+)?$/.test(s) ? new Prisma.Decimal(s) : ZERO;
};
const ZERO = new Prisma.Decimal(0);

/** Reads a UBL-TR invoice received from a supplier. Throws if it isn't one. */
export function parseUblTrInvoice(xml: string): ParsedInvoice {
  // A GİB document never declares entities; refusing them closes off
  // entity-expansion tricks in a file somebody else wrote.
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error("Unexpected document type declaration in invoice XML");
  }
  const root: Node | undefined = parser.parse(xml)?.Invoice;
  if (!root || typeof root !== "object") {
    throw new Error("Not a UBL-TR invoice");
  }

  const party: Node = root.AccountingSupplierParty?.Party ?? {};
  const taxId =
    (party.PartyIdentification ?? [])
      .map((p: Node) => p.ID)
      .filter((id: unknown) =>
        ["VKN", "TCKN"].includes(String((id as Node)?.["@schemeID"])),
      )
      .map(text)[0] ?? "";
  const person = [party.Person?.FirstName, party.Person?.FamilyName]
    .map(text)
    .filter(Boolean)
    .join(" ");
  const addr: Node = party.PostalAddress ?? {};
  const street = [addr.StreetName, addr.BuildingName, addr.BuildingNumber]
    .map(text)
    .filter((p) => p && p !== "-")
    .join(" ");
  // Written the way splitAddress reads it back when a return is invoiced.
  const place = [addr.CitySubdivisionName, addr.CityName].map(text);
  const address = street
    ? [street, ...place].filter(Boolean).join(", ")
    : place.filter(Boolean).join("/");

  const totals: Node = root.LegalMonetaryTotal ?? {};
  const withheld = (root.WithholdingTaxTotal ?? []).reduce(
    (s: Prisma.Decimal, t: Node) => s.add(money(t.TaxAmount)),
    ZERO,
  );
  // PayableAmount is what the supplier wants for this invoice; money already
  // paid in advance is still part of the invoice.
  const total = money(totals.PayableAmount)
    .add(money(totals.PrepaidAmount))
    .toDecimalPlaces(2);
  const net = Prisma.Decimal.min(
    money(totals.TaxExclusiveAmount),
    total,
  ).toDecimalPlaces(2);

  const invoiceNumber = text(root.ID);
  const uuid = text(root.UUID).toLowerCase();
  const issueDate = text(root.IssueDate).slice(0, 10);
  if (!invoiceNumber || !uuid || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    throw new Error("Invoice XML has no number, UUID or date");
  }

  return {
    uuid,
    invoiceNumber,
    issueDate,
    type: text(root.InvoiceTypeCode),
    currency: text(root.DocumentCurrencyCode) || "TRY",
    seller: {
      name: text(party.PartyName?.Name) || person,
      taxId,
      taxOffice: text(party.PartyTaxScheme?.TaxScheme?.Name) || undefined,
      address: address || undefined,
      phone: text(party.Contact?.Telephone) || undefined,
      email: text(party.Contact?.ElectronicMail) || undefined,
    },
    subtotal: net.toNumber(),
    taxAmount: total.sub(net).toNumber(),
    total: total.toNumber(),
    withheld: withheld.toDecimalPlaces(2).toNumber(),
    lines: (root.InvoiceLine ?? []).map((l: Node) => {
      const vat = (l.TaxTotal ?? [])
        .flatMap((t: Node) => t.TaxSubtotal ?? [])
        .find(
          (s: Node) => text(s.TaxCategory?.TaxScheme?.TaxTypeCode) === "0015",
        );
      return {
        name: text(l.Item?.Name) || text(l.Item?.Description) || "-",
        quantity: money(l.InvoicedQuantity).toNumber(),
        unitCode: String(l.InvoicedQuantity?.["@unitCode"] ?? "C62"),
        unitPrice: money(l.Price?.PriceAmount).toNumber(),
        net: money(l.LineExtensionAmount).toNumber(),
        taxRate: vat ? money(vat.Percent).toNumber() : null,
      };
    }),
  };
}
