import { XMLParser } from "fast-xml-parser";
import {
  generateTransferDespatchXml,
  TransferDespatchData,
} from "./ubl-tr-despatch-builder";

const base: TransferDespatchData = {
  uuid: "0f8fad5b-d9cb-469f-a165-70867728950e",
  documentNumber: "IRS2026000000001",
  issueDate: "2026-12-25",
  issueTime: "14:00:00",
  despatchDate: "2026-12-25",
  despatchTime: "14:30:00",
  company: { name: "Ali & Veli Ltd.", taxId: "1234567890" },
  deliverTo: { district: "Alanya", city: "Antalya", postalCode: "07400" },
  plate: "42ABC123",
  goodsValue: "250.00",
  lines: [{ name: "Un <000>", quantity: "5", unit: "KG" }],
};
const read = (d: TransferDespatchData) =>
  new XMLParser({ removeNSPrefix: true, parseTagValue: false }).parse(
    generateTransferDespatchXml(d),
  ).DespatchAdvice;

describe("generateTransferDespatchXml", () => {
  it("has the company on both sides and the branch as the destination", () => {
    const doc = read({
      ...base,
      driver: {
        firstName: "Ali",
        lastName: "Yılmaz",
        nationalId: "12345678901",
      },
    });
    for (const side of ["DespatchSupplierParty", "DeliveryCustomerParty"]) {
      expect(doc[side].Party.PartyIdentification.ID).toBe("1234567890");
    }
    expect(doc.DespatchLine.Item.Name).toBe("Un <000>");
    const { ShipmentStage, Delivery } = doc.Shipment;
    expect(ShipmentStage.DriverPerson.NationalityID).toBe("12345678901");
    expect(Delivery.DeliveryAddress.PostalZone).toBe("07400");
    expect(Delivery.Despatch.ActualDespatchTime).toBe("14:30:00");
    expect(Delivery.CarrierParty).toBeUndefined();
  });

  it("names the transport company instead of a driver", () => {
    const { ShipmentStage, Delivery } = read({
      ...base,
      carrier: { name: "Hızlı Nakliyat", taxId: "9876543210" },
    }).Shipment;
    expect(ShipmentStage.DriverPerson).toBeUndefined();
    expect(Delivery.CarrierParty.PartyIdentification.ID).toBe("9876543210");
  });

  it("keeps the top level in the XSD's order", () => {
    expect(Object.keys(read(base))).toEqual([
      "UBLExtensions",
      "UBLVersionID",
      "CustomizationID",
      "ProfileID",
      "ID",
      "CopyIndicator",
      "UUID",
      "IssueDate",
      "IssueTime",
      "DespatchAdviceTypeCode",
      "LineCountNumeric",
      "Signature",
      "DespatchSupplierParty",
      "DeliveryCustomerParty",
      "Shipment",
      "DespatchLine",
    ]);
  });
});
