import * as crypto from "crypto";
import { Prisma } from "@prisma/client";
import { AccountingInvoiceData } from "../adapters/accounting-adapter.interface";

/**
 * Shared UBL-TR 1.2 invoice XML builder used by every e-belge integrator
 * adapter (Foriba, Nilvera, NES …).
 *
 * The output follows the GİB UBL-TR 1.2.1 XSD (element order + mandatory
 * elements) and the main Schematron party/ID rules. NES's test system
 * rejected the previous version at the schema check (missing CopyIndicator,
 * UBLExtensions, LineCountNumeric, Signature, PartyIdentification,
 * PostalAddress city fields, TaxSubtotal …), so the structure below mirrors
 * GİB's own sample invoices element for element. The adapter spec validates
 * the shape; the full XSD was checked offline with xmllint.
 *
 * - Decimal-precise totals (kuruş-drift-free), only toFixed(2) at output.
 * - EFATURA → TICARIFATURA, otherwise EARSIVFATURA.
 * - Goods returned to a supplier (`returnOf`) → InvoiceTypeCode IADE with a
 *   BillingReference to the supplier's invoice; as e-Fatura under TEMELFATURA.
 * - KDV tevkifatı → InvoiceTypeCode TEVKIFAT + invoice- and line-level
 *   WithholdingTaxTotal.
 * - Parties: 10-digit id → VKN (+PartyName), 11-digit → TCKN (+Person).
 *   An anonymous final consumer gets the GİB convention TCKN 11111111111.
 * - e-Arşiv carries the GİB "gönderim şekli" reference
 *   (AdditionalDocumentReference ID=ELEKTRONIK, DocumentTypeCode=SEND_TYPE);
 *   NES rejects it otherwise ("GONDERIM TIPI GECERSIZ").
 * - Signing is left to the integrator (or the local signer). ExtensionContent carries
 *   the same placeholder element as GİB's own sample invoices); the cac:Signature reference block is emitted
 *   because the schema requires it.
 */
export function generateUblTrXml(invoice: AccountingInvoiceData): string {
  const uuid = (invoice.uuid ?? crypto.randomUUID()).toUpperCase();
  const cur = invoice.currency || "TRY";
  // GİB takes an IADE e-Fatura only under the basic profile.
  const profileId =
    invoice.eDocumentType !== "EFATURA"
      ? "EARSIVFATURA"
      : invoice.returnOf
        ? "TEMELFATURA"
        : "TICARIFATURA";

  const lineTotals = invoice.items.map((i) => {
    const qty = new Prisma.Decimal(i.quantity);
    const unit = new Prisma.Decimal(i.unitPrice);
    const rate = new Prisma.Decimal(i.taxRate);
    // Prefer the STORED net line subtotal/tax (already reconciled with the
    // order total) over unitPrice×qty, which reintroduces kuruş drift.
    const lineExt =
      i.lineSubtotal != null
        ? new Prisma.Decimal(i.lineSubtotal)
        : unit.mul(qty);
    const lineTax =
      i.lineTax != null
        ? new Prisma.Decimal(i.lineTax)
        : lineExt.mul(rate).div(100);
    return { lineExt, lineTax, rate, unit, qty, item: i };
  });

  const zero = new Prisma.Decimal(0);
  const totalExcTax = lineTotals.reduce((s, l) => s.add(l.lineExt), zero);
  const totalTax = lineTotals.reduce((s, l) => s.add(l.lineTax), zero);

  // Header TaxTotal needs one TaxSubtotal per KDV rate.
  const byRate = new Map<
    string,
    { rate: Prisma.Decimal; base: Prisma.Decimal; tax: Prisma.Decimal }
  >();
  for (const l of lineTotals) {
    const key = l.rate.toString();
    const acc = byRate.get(key) ?? { rate: l.rate, base: zero, tax: zero };
    acc.base = acc.base.add(l.lineExt);
    acc.tax = acc.tax.add(l.lineTax);
    byRate.set(key, acc);
  }

  // KDV tevkifatı — buyer withholds part of the VAT.
  const withheld =
    invoice.withholdingTaxAmount != null
      ? new Prisma.Decimal(invoice.withholdingTaxAmount)
      : zero;
  const hasWithholding = withheld.gt(0) && totalTax.gt(0);
  const withholdingPercent = hasWithholding
    ? withheld.div(totalTax).mul(100).toDecimalPlaces(0)
    : zero;
  const withholdingCode = escapeXml(invoice.withholdingCode || "");
  // Spread the withheld amount over the lines by their KDV share; the last
  // line takes the remainder so the lines add up exactly.
  const lineWithheld: Prisma.Decimal[] = [];
  if (hasWithholding) {
    let left = withheld;
    lineTotals.forEach((l, idx) => {
      const share =
        idx === lineTotals.length - 1
          ? left
          : withheld.mul(l.lineTax).div(totalTax).toDecimalPlaces(2);
      lineWithheld.push(share);
      left = left.sub(share);
    });
  }
  const payable = new Prisma.Decimal(invoice.totalAmount).sub(
    hasWithholding ? withheld : zero,
  );

  const withholdingBlock = (
    indent: string,
    taxable: Prisma.Decimal,
    amount: Prisma.Decimal,
  ) => `
${indent}<cac:WithholdingTaxTotal>
${indent}  <cbc:TaxAmount currencyID="${cur}">${amount.toFixed(2)}</cbc:TaxAmount>
${indent}  <cac:TaxSubtotal>
${indent}    <cbc:TaxableAmount currencyID="${cur}">${taxable.toFixed(2)}</cbc:TaxableAmount>
${indent}    <cbc:TaxAmount currencyID="${cur}">${amount.toFixed(2)}</cbc:TaxAmount>
${indent}    <cbc:Percent>${withholdingPercent.toString()}</cbc:Percent>
${indent}    <cac:TaxCategory>
${indent}      <cac:TaxScheme>
${indent}        <cbc:Name>KDV Tevkifati</cbc:Name>
${indent}        <cbc:TaxTypeCode>${withholdingCode}</cbc:TaxTypeCode>
${indent}      </cac:TaxScheme>
${indent}    </cac:TaxCategory>
${indent}  </cac:TaxSubtotal>
${indent}</cac:WithholdingTaxTotal>`;

  const kdvSubtotal = (
    indent: string,
    base: Prisma.Decimal,
    tax: Prisma.Decimal,
    rate: Prisma.Decimal,
  ) => `
${indent}<cac:TaxSubtotal>
${indent}  <cbc:TaxableAmount currencyID="${cur}">${base.toFixed(2)}</cbc:TaxableAmount>
${indent}  <cbc:TaxAmount currencyID="${cur}">${tax.toFixed(2)}</cbc:TaxAmount>
${indent}  <cbc:Percent>${rate.toString()}</cbc:Percent>
${indent}  <cac:TaxCategory>
${indent}    <cac:TaxScheme>
${indent}      <cbc:Name>KDV</cbc:Name>
${indent}      <cbc:TaxTypeCode>0015</cbc:TaxTypeCode>
${indent}    </cac:TaxScheme>
${indent}  </cac:TaxCategory>
${indent}</cac:TaxSubtotal>`;

  const lineItems = lineTotals
    .map(
      ({ lineExt, lineTax, rate, unit, qty, item }, index) => `
  <cac:InvoiceLine>
    <cbc:ID>${index + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="${item.unitCode ?? "C62"}">${qty.toString()}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="${cur}">${lineExt.toFixed(2)}</cbc:LineExtensionAmount>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="${cur}">${lineTax.toFixed(2)}</cbc:TaxAmount>${kdvSubtotal("      ", lineExt, lineTax, rate)}
    </cac:TaxTotal>${
      hasWithholding
        ? withholdingBlock("    ", lineTax, lineWithheld[index])
        : ""
    }
    <cac:Item>
      <cbc:Name>${escapeXml(item.description || "Urun")}</cbc:Name>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="${cur}">${unit.toFixed(Math.max(2, Math.min(8, unit.decimalPlaces())))}</cbc:PriceAmount>
    </cac:Price>
  </cac:InvoiceLine>`,
    )
    .join("");

  const seller = buildParty({
    id: invoice.sellerTaxId,
    name: invoice.sellerName || "Satici",
    taxOffice: invoice.sellerTaxOffice,
    address: invoice.sellerAddress,
    phone: invoice.sellerPhone,
    email: invoice.sellerEmail,
    fallbackId: "1111111111",
  });
  const buyer = buildParty({
    id: invoice.customerTaxId,
    name: invoice.customerName || "Nihai Tuketici",
    taxOffice: invoice.customerTaxOffice,
    // A guest's address isn't captured; GİB requires city fields, so a
    // walk-in sale is addressed to the seller's district/city.
    address: invoice.customerAddress || invoice.sellerAddress,
    fallbackId: "11111111111",
  });

  const note = invoice.notes?.trim()
    ? `
  <cbc:Note>${escapeXml(invoice.notes.trim())}</cbc:Note>`
    : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
         xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
  <ext:UBLExtensions>
    <ext:UBLExtension>
      <ext:ExtensionContent>
        <n4:auto-generated_for_wildcard xmlns:n4="http://www.altova.com/samplexml/other-namespace"/>
      </ext:ExtensionContent>
    </ext:UBLExtension>
  </ext:UBLExtensions>
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>TR1.2</cbc:CustomizationID>
  <cbc:ProfileID>${profileId}</cbc:ProfileID>
  <cbc:ID>${toGibInvoiceId(invoice.invoiceNumber, invoice.issueDate)}</cbc:ID>
  <cbc:CopyIndicator>false</cbc:CopyIndicator>
  <cbc:UUID>${uuid}</cbc:UUID>
  <cbc:IssueDate>${invoice.issueDate}</cbc:IssueDate>
  <cbc:IssueTime>${issueTime(invoice.issueTime)}</cbc:IssueTime>
  <cbc:InvoiceTypeCode>${invoice.returnOf ? "IADE" : hasWithholding ? "TEVKIFAT" : "SATIS"}</cbc:InvoiceTypeCode>${note}
  <cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>
  <cbc:LineCountNumeric>${lineTotals.length}</cbc:LineCountNumeric>${
    invoice.returnOf
      ? `
  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>${escapeXml(invoice.returnOf.invoiceNumber)}</cbc:ID>
      <cbc:IssueDate>${invoice.returnOf.issueDate}</cbc:IssueDate>
      <cbc:DocumentTypeCode>IADE</cbc:DocumentTypeCode>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>`
      : ""
  }${
    profileId === "EARSIVFATURA"
      ? `
  <cac:AdditionalDocumentReference>
    <cbc:ID>ELEKTRONIK</cbc:ID>
    <cbc:IssueDate>${invoice.issueDate}</cbc:IssueDate>
    <cbc:DocumentTypeCode>SEND_TYPE</cbc:DocumentTypeCode>
  </cac:AdditionalDocumentReference>`
      : ""
  }
  <cac:Signature>
    <cbc:ID schemeID="VKN_TCKN">${seller.id}</cbc:ID>
    <cac:SignatoryParty>${seller.xml("      ")}
    </cac:SignatoryParty>
    <cac:DigitalSignatureAttachment>
      <cac:ExternalReference>
        <cbc:URI>#Signature_${escapeXml(seller.id)}</cbc:URI>
      </cac:ExternalReference>
    </cac:DigitalSignatureAttachment>
  </cac:Signature>
  <cac:AccountingSupplierParty>
    <cac:Party>${seller.xml("      ")}
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>${buyer.xml("      ")}
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${cur}">${totalTax.toFixed(2)}</cbc:TaxAmount>${[
      ...byRate.values(),
    ]
      .map((r) => kdvSubtotal("    ", r.base, r.tax, r.rate))
      .join("")}
  </cac:TaxTotal>${hasWithholding ? withholdingBlock("  ", totalTax, withheld) : ""}
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${cur}">${totalExcTax.toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${cur}">${totalExcTax.toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${cur}">${new Prisma.Decimal(invoice.totalAmount).toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${cur}">${payable.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${lineItems}
</Invoice>`;
}

/**
 * cbc:IssueTime (HH:mm:ss). Optional in the XSD but required by GİB for
 * e-Arşiv ("GECERSIZ BELGE ZAMANI DEGERI" on NES). Uses the caller's time
 * when valid, else the current Istanbul wall-clock time.
 */
export function issueTime(given?: string, now: Date = new Date()): string {
  if (given && /^\d{2}:\d{2}:\d{2}$/.test(given)) return given;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

/**
 * A timestamp as GİB date + time on the Istanbul clock. Callers must not use
 * toISOString() (UTC): between 21:00 and 24:00 UTC that gives the wrong day.
 */
export function istanbulDateTime(d: Date): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}:${get("second")}`,
  };
}

/** 3-char series + year + 9-digit sequence, as on every e-document. */
export function isGibInvoiceId(id: string): boolean {
  return /^[A-Z0-9]{3}20\d{2}\d{9}$/.test(id);
}

/**
 * GİB requires a 16-char invoice ID: 3-char series + 4-digit year + 9-digit
 * sequence (e.g. HTA2026000000001). Internal numbers like "FTR-000123" are
 * mapped onto that format; an ID already in GİB format is kept.
 */
export function toGibInvoiceId(
  invoiceNumber: string,
  issueDate: string,
): string {
  const raw = (invoiceNumber || "").trim().toUpperCase();
  if (isGibInvoiceId(raw)) return raw;
  const ascii = raw
    .replace(/Ç/g, "C")
    .replace(/Ğ/g, "G")
    .replace(/İ/g, "I")
    .replace(/Ö/g, "O")
    .replace(/Ş/g, "S")
    .replace(/Ü/g, "U");
  const series = (ascii.match(/[A-Z]/g)?.join("") ?? "")
    .slice(0, 3)
    .padEnd(3, "X");
  const yearMatch = /^(20\d{2})/.exec(issueDate || "");
  const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
  const digits = (ascii.match(/\d/g)?.join("") ?? "")
    .slice(-9)
    .padStart(9, "0");
  return `${series}${year}${digits}`;
}

/**
 * Split a free-text address into street / district / city. Recognises the
 * Turkish "District/City" ending ("… No:14 Ereğli/Konya") and a trailing
 * comma-separated city ("…, Kadıköy, İstanbul"). Falls back to "-" so the
 * mandatory GİB fields are never empty.
 */
export function splitAddress(address?: string): {
  street?: string;
  district: string;
  city: string;
} {
  const a = (address || "").trim();
  if (!a) return { district: "-", city: "-" };
  const slash = /([^\s,/]+)\s*\/\s*([^\s,/]+)\s*$/.exec(a);
  if (slash) {
    const street = a.slice(0, slash.index).replace(/[\s,]+$/, "");
    return { street: street || undefined, district: slash[1], city: slash[2] };
  }
  const parts = a
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 3) {
    return {
      street: parts.slice(0, -2).join(", "),
      district: parts[parts.length - 2],
      city: parts[parts.length - 1],
    };
  }
  if (parts.length === 2) {
    return { street: parts[0], district: parts[1], city: parts[1] };
  }
  return { street: a, district: "-", city: "-" };
}

export function buildParty(p: {
  id?: string;
  name: string;
  taxOffice?: string;
  address?: string;
  phone?: string;
  email?: string;
  fallbackId: string;
}): { id: string; xml: (indent: string) => string } {
  const cleaned = (p.id || "").replace(/\D/g, "");
  const id =
    cleaned.length === 10 || cleaned.length === 11 ? cleaned : p.fallbackId;
  const scheme = id.length === 11 ? "TCKN" : "VKN";
  const name = p.name.trim();
  const addr = splitAddress(p.address);
  const taxOffice = p.taxOffice?.trim();
  const phone = p.phone?.trim();
  const email = p.email?.trim();

  // TCKN parties need a Person with first + family name.
  const words = name.split(/\s+/).filter(Boolean);
  const family = words.length > 1 ? words[words.length - 1] : name || "-";
  const first = words.length > 1 ? words.slice(0, -1).join(" ") : name || "-";

  const xml = (i: string) => {
    const out: string[] = [
      `${i}<cac:PartyIdentification>`,
      `${i}  <cbc:ID schemeID="${scheme}">${id}</cbc:ID>`,
      `${i}</cac:PartyIdentification>`,
      `${i}<cac:PartyName>`,
      `${i}  <cbc:Name>${escapeXml(name || "-")}</cbc:Name>`,
      `${i}</cac:PartyName>`,
      `${i}<cac:PostalAddress>`,
    ];
    if (addr.street)
      out.push(
        `${i}  <cbc:StreetName>${escapeXml(addr.street)}</cbc:StreetName>`,
      );
    out.push(
      `${i}  <cbc:CitySubdivisionName>${escapeXml(addr.district)}</cbc:CitySubdivisionName>`,
      `${i}  <cbc:CityName>${escapeXml(addr.city)}</cbc:CityName>`,
      `${i}  <cac:Country>`,
      `${i}    <cbc:IdentificationCode>TR</cbc:IdentificationCode>`,
      `${i}    <cbc:Name>Türkiye</cbc:Name>`,
      `${i}  </cac:Country>`,
      `${i}</cac:PostalAddress>`,
    );
    if (taxOffice)
      out.push(
        `${i}<cac:PartyTaxScheme>`,
        `${i}  <cac:TaxScheme>`,
        `${i}    <cbc:Name>${escapeXml(taxOffice)}</cbc:Name>`,
        `${i}  </cac:TaxScheme>`,
        `${i}</cac:PartyTaxScheme>`,
      );
    if (phone || email) {
      out.push(`${i}<cac:Contact>`);
      if (phone)
        out.push(`${i}  <cbc:Telephone>${escapeXml(phone)}</cbc:Telephone>`);
      if (email)
        out.push(
          `${i}  <cbc:ElectronicMail>${escapeXml(email)}</cbc:ElectronicMail>`,
        );
      out.push(`${i}</cac:Contact>`);
    }
    if (scheme === "TCKN")
      out.push(
        `${i}<cac:Person>`,
        `${i}  <cbc:FirstName>${escapeXml(first)}</cbc:FirstName>`,
        `${i}  <cbc:FamilyName>${escapeXml(family)}</cbc:FamilyName>`,
        `${i}</cac:Person>`,
      );
    return "\n" + out.join("\n");
  };
  return { id, xml };
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Stock units → the UN/ECE codes GİB accepts; anything else counts pieces. */
const GIB_UNIT_CODES: Record<string, string> = {
  KG: "KGM",
  G: "GRM",
  L: "LTR",
  ML: "MLT",
  BOX: "BX",
};

export function gibUnitCode(unit: string): string {
  return GIB_UNIT_CODES[unit] ?? "C62";
}
