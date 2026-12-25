import {
  buildParty,
  escapeXml,
  gibUnitCode,
  toGibInvoiceId,
} from "./ubl-tr-builder";

export interface DespatchAddress {
  street?: string;
  district: string;
  city: string;
  postalCode: string;
}

export interface TransferDespatchData {
  uuid: string;
  /** GİB format: series + year + 9 digits. */
  documentNumber: string;
  issueDate: string;
  issueTime: string;
  /** When the goods actually leave. */
  despatchDate: string;
  despatchTime: string;
  company: {
    name: string;
    taxId: string;
    taxOffice?: string;
    address?: string;
    phone?: string;
    email?: string;
  };
  deliverTo: DespatchAddress;
  plate: string;
  driver?: { firstName: string; lastName: string; nationalId: string };
  carrier?: { name: string; taxId: string };
  note?: string;
  /** What the goods are worth, for the document only. */
  goodsValue: string;
  lines: Array<{ name: string; quantity: string; unit: string }>;
}

/**
 * UBL-TR DespatchAdvice (e-İrsaliye) for goods moving between two branches of
 * one company. As GİB's e-İrsaliye guide asks for that case, the company is
 * both sender and receiver, and the receiving branch is the delivery address.
 * Element order follows UBL-DespatchAdvice-2.1.xsd.
 */
export function generateTransferDespatchXml(d: TransferDespatchData): string {
  const company = buildParty({
    id: d.company.taxId,
    name: d.company.name,
    taxOffice: d.company.taxOffice,
    address: d.company.address,
    phone: d.company.phone,
    email: d.company.email,
    fallbackId: "1111111111",
  });
  const carrier =
    d.carrier &&
    buildParty({
      id: d.carrier.taxId,
      name: d.carrier.name,
      fallbackId: "1111111111",
    });
  const party = (tag: string) => `
  <cac:${tag}>
    <cac:Party>${company.xml("      ")}
    </cac:Party>
  </cac:${tag}>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<DespatchAdvice xmlns="urn:oasis:names:specification:ubl:schema:xsd:DespatchAdvice-2"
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
  <cbc:ProfileID>TEMELIRSALIYE</cbc:ProfileID>
  <cbc:ID>${toGibInvoiceId(d.documentNumber, d.issueDate)}</cbc:ID>
  <cbc:CopyIndicator>false</cbc:CopyIndicator>
  <cbc:UUID>${d.uuid.toUpperCase()}</cbc:UUID>
  <cbc:IssueDate>${d.issueDate}</cbc:IssueDate>
  <cbc:IssueTime>${d.issueTime}</cbc:IssueTime>
  <cbc:DespatchAdviceTypeCode>SEVK</cbc:DespatchAdviceTypeCode>${
    d.note
      ? `
  <cbc:Note>${escapeXml(d.note)}</cbc:Note>`
      : ""
  }
  <cbc:LineCountNumeric>${d.lines.length}</cbc:LineCountNumeric>
  <cac:Signature>
    <cbc:ID schemeID="VKN_TCKN">${company.id}</cbc:ID>
    <cac:SignatoryParty>${company.xml("      ")}
    </cac:SignatoryParty>
    <cac:DigitalSignatureAttachment>
      <cac:ExternalReference>
        <cbc:URI>#Signature_${company.id}</cbc:URI>
      </cac:ExternalReference>
    </cac:DigitalSignatureAttachment>
  </cac:Signature>${party("DespatchSupplierParty")}${party("DeliveryCustomerParty")}
  <cac:Shipment>
    <cbc:ID>1</cbc:ID>
    <cac:GoodsItem>
      <cbc:ValueAmount currencyID="TRY">${d.goodsValue}</cbc:ValueAmount>
    </cac:GoodsItem>
    <cac:ShipmentStage>
      <cac:TransportMeans>
        <cac:RoadTransport>
          <cbc:LicensePlateID schemeID="PLAKA">${escapeXml(d.plate)}</cbc:LicensePlateID>
        </cac:RoadTransport>
      </cac:TransportMeans>${
        d.driver
          ? `
      <cac:DriverPerson>
        <cbc:FirstName>${escapeXml(d.driver.firstName)}</cbc:FirstName>
        <cbc:FamilyName>${escapeXml(d.driver.lastName)}</cbc:FamilyName>
        <cbc:Title>Şoför</cbc:Title>
        <cbc:NationalityID>${escapeXml(d.driver.nationalId)}</cbc:NationalityID>
      </cac:DriverPerson>`
          : ""
      }
    </cac:ShipmentStage>
    <cac:Delivery>
      <cac:DeliveryAddress>${
        d.deliverTo.street
          ? `
        <cbc:StreetName>${escapeXml(d.deliverTo.street)}</cbc:StreetName>`
          : ""
      }
        <cbc:CitySubdivisionName>${escapeXml(d.deliverTo.district)}</cbc:CitySubdivisionName>
        <cbc:CityName>${escapeXml(d.deliverTo.city)}</cbc:CityName>
        <cbc:PostalZone>${escapeXml(d.deliverTo.postalCode)}</cbc:PostalZone>
        <cac:Country>
          <cbc:IdentificationCode>TR</cbc:IdentificationCode>
          <cbc:Name>Türkiye</cbc:Name>
        </cac:Country>
      </cac:DeliveryAddress>${
        carrier
          ? `
      <cac:CarrierParty>${carrier.xml("        ")}
      </cac:CarrierParty>`
          : ""
      }
      <cac:Despatch>
        <cbc:ActualDespatchDate>${d.despatchDate}</cbc:ActualDespatchDate>
        <cbc:ActualDespatchTime>${d.despatchTime}</cbc:ActualDespatchTime>
      </cac:Despatch>
    </cac:Delivery>
  </cac:Shipment>${d.lines
    .map(
      (l, i) => `
  <cac:DespatchLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:DeliveredQuantity unitCode="${gibUnitCode(l.unit)}">${l.quantity}</cbc:DeliveredQuantity>
    <cac:OrderLineReference>
      <cbc:LineID>${i + 1}</cbc:LineID>
    </cac:OrderLineReference>
    <cac:Item>
      <cbc:Name>${escapeXml(l.name)}</cbc:Name>
    </cac:Item>
  </cac:DespatchLine>`,
    )
    .join("")}
</DespatchAdvice>`;
}
