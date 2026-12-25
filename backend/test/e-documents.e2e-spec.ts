import { createServer, IncomingMessage, Server } from "node:http";
import { AddressInfo } from "node:net";
import { INestApplication } from "@nestjs/common";
import { ThrottlerStorage } from "@nestjs/throttler";
import { encryptString } from "../src/common/helpers/encryption.helper";
import { PrismaService } from "../src/prisma/prisma.service";
import { AdisyonFixture } from "./helpers/adisyon-fixture";
import { bootHttpApp, resetDb } from "./helpers/e2e-db";

const UUID = "11111111-2222-4333-8444-555555555555";
const SELLER = "9876543210";
const COMPANY = "1234567890";

const billXml = (
  o: { type?: string; total?: string } = {},
) => `<?xml version="1.0"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>TDR2026000000042</cbc:ID><cbc:UUID>${UUID.toUpperCase()}</cbc:UUID>
  <cbc:IssueDate>2026-12-20</cbc:IssueDate>
  <cbc:InvoiceTypeCode>${o.type ?? "SATIS"}</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>TRY</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyIdentification><cbc:ID schemeID="VKN">${SELLER}</cbc:ID></cac:PartyIdentification>
    <cac:PartyName><cbc:Name>Toptancı A.Ş.</cbc:Name></cac:PartyName>
    <cac:PostalAddress><cbc:StreetName>Hal Yolu</cbc:StreetName>
      <cbc:CitySubdivisionName>Meram</cbc:CitySubdivisionName><cbc:CityName>Konya</cbc:CityName></cac:PostalAddress>
    <cac:PartyTaxScheme><cac:TaxScheme><cbc:Name>Meram</cbc:Name></cac:TaxScheme></cac:PartyTaxScheme>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:LegalMonetaryTotal>
    <cbc:TaxExclusiveAmount currencyID="TRY">1000</cbc:TaxExclusiveAmount>
    <cbc:PayableAmount currencyID="TRY">${o.total ?? "1010.00"}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="KGM">20</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="TRY">1000</cbc:LineExtensionAmount>
    <cac:TaxTotal><cac:TaxSubtotal><cbc:Percent>1</cbc:Percent><cac:TaxCategory><cac:TaxScheme>
      <cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
    <cac:Item><cbc:Name>Domates</cbc:Name></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="TRY">50</cbc:PriceAmount></cac:Price></cac:InvoiceLine>
</Invoice>`;

/**
 * e-Fatura inbox, supplier returns and e-İrsaliye over HTTP on a real
 * database, against a stand-in for the integrator that records what it gets.
 */
describe("E-documents of purchasing and stock (HTTP, real DB)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let f: AdisyonFixture;
  let nes: Server;
  let uploads: { path: string; body: string }[];
  let refuse: string | null;
  let xml: string;

  beforeAll(async () => {
    const read = async (req: IncomingMessage) => {
      const parts: Buffer[] = [];
      for await (const part of req) parts.push(part as Buffer);
      return Buffer.concat(parts).toString("utf8");
    };
    nes = createServer(async (req, res) => {
      const body = await read(req);
      const path = req.url!.split("?")[0];
      const json = (data: unknown, status = 200) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (path.endsWith("/xml")) {
        res.writeHead(200, { "content-type": "application/xml" });
        return res.end(xml);
      }
      if (path === "/einvoice/v1/incoming/invoices") {
        return json({
          totalCount: 1,
          data: [
            {
              id: UUID.toUpperCase(),
              documentNumber: "TDR2026000000042",
              issueDate: "2026-12-20T00:00:00",
              invoiceTypeCode: "SATIS",
              documentCurrencyCode: "TRY",
              payableAmount: 1010,
              accountingSupplierParty: {
                partyName: "Toptancı A.Ş.",
                partyIdentification: SELLER,
              },
            },
          ],
        });
      }
      if (path.includes("/users/")) {
        return json([
          {
            aliases: [
              { alias: "urn:mail:defaultgb@nes.com.tr", type: "GB" },
              { alias: "urn:mail:defaultpk@nes.com.tr", type: "PK" },
            ],
          },
        ]);
      }
      if (path.endsWith("/uploads/document")) {
        if (refuse) {
          return json({ message: "Hata", errors: [{ detail: refuse }] }, 422);
        }
        uploads.push({ path, body });
        return json({ uuid: `sent-${uploads.length}` });
      }
      return json({}, 404);
    });
    await new Promise<void>((done) => nes.listen(0, "127.0.0.1", done));
    ({ app, prisma } = await bootHttpApp((b) =>
      b.overrideProvider(ThrottlerStorage).useValue({
        increment: async () => ({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      }),
    ));
  });
  afterAll(async () => {
    await app.close();
    nes.closeAllConnections();
    await new Promise((done) => nes.close(done));
  });
  beforeEach(async () => {
    uploads = [];
    refuse = null;
    xml = billXml();
    await resetDb(prisma);
    f = await new AdisyonFixture(app, prisma).seed();
    for (const key of ["feature.inventoryTracking", "integration.fiscal"]) {
      await prisma.featureEntitlement.create({
        data: {
          tenantId: f.tenantId,
          key,
          value: key.startsWith("integration.") ? ["efatura"] : true,
          scope: "tenant",
          source: "trial:pro",
        } as never,
      });
    }
    await prisma.accountingSettings.create({
      data: {
        tenantId: f.tenantId,
        provider: "NES",
        nesApiKey: encryptString("test-key"),
        nesApiUrl: `http://127.0.0.1:${(nes.address() as AddressInfo).port}`,
        companyName: "Deneme Lokantası Ltd.",
        companyTaxId: COMPANY,
        companyTaxOffice: "Ereğli",
        companyAddress: "Çarşı Cad. 1, Ereğli, Konya",
      },
    });
  });

  const SM = "/stock-management";
  const post = (path: string, body: object = {}) =>
    f.call("post", `${SM}${path}`, { reason: "test" }).send(body);
  const get = async (path: string) =>
    (await f.call("get", `${SM}${path}`).expect(200)).body;
  const importBill = () => post(`/incoming-invoices/${UUID}/import`);
  const bill = (id: string) =>
    prisma.purchaseInvoice.findUniqueOrThrow({ where: { id } });
  async function tomatoes(stock = 20, branchId = f.branchId) {
    const item = await prisma.stockItem.create({
      data: {
        name: "Domates",
        unit: "KG",
        currentStock: stock,
        costPerUnit: 50,
        tenantId: f.tenantId,
        branchId,
      },
    });
    await prisma.stockBatch.create({
      data: {
        stockItemId: item.id,
        quantity: stock,
        costPerUnit: 50,
        tenantId: f.tenantId,
        branchId,
      },
    });
    return item.id;
  }
  const onHand = async (id: string) => {
    const [item, layers] = await Promise.all([
      prisma.stockItem.findUniqueOrThrow({ where: { id } }),
      prisma.stockBatch.aggregate({
        where: { stockItemId: id },
        _sum: { quantity: true },
      }),
    ]);
    return [Number(item.currentStock), Number(layers._sum.quantity)];
  };

  it("takes a received e-Fatura in as a bill, once", async () => {
    const before = await get("/incoming-invoices");
    expect(before.invoices).toEqual([
      expect.objectContaining({
        uuid: UUID,
        imported: false,
        blockedBy: null,
        total: 1010,
      }),
    ]);
    const seen = await get(`/incoming-invoices/${UUID}`);
    expect(seen.lines[0]).toMatchObject({ name: "Domates", quantity: 20 });

    const results = await Promise.all([importBill(), importBill()]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    const again = await importBill();
    expect(new Set([...results, again].map((r) => r.body.id)).size).toBe(1);

    const [row] = await prisma.purchaseInvoice.findMany();
    expect(await prisma.purchaseInvoice.count()).toBe(1);
    expect(row).toMatchObject({
      invoiceNumber: "TDR2026000000042",
      status: "RECEIVED",
      externalUuid: UUID,
      externalProvider: "NES",
    });
    expect([row.subtotal, row.taxAmount, row.total].map(Number)).toEqual([
      1000, 10, 1010,
    ]);
    const suppliers = await prisma.supplier.findMany();
    expect(suppliers).toHaveLength(1);
    expect(suppliers[0]).toMatchObject({
      name: "Toptancı A.Ş.",
      taxId: SELLER,
      taxOffice: "Meram",
    });
    expect((await get("/incoming-invoices")).invoices[0].imported).toBe(true);
  });

  it("links the bill already typed in and completes its supplier", async () => {
    const supplier = await prisma.supplier.create({
      data: { name: "toptancı a.ş.", tenantId: f.tenantId },
    });
    const typed = await prisma.purchaseInvoice.create({
      data: {
        tenantId: f.tenantId,
        branchId: f.branchId,
        supplierId: supplier.id,
        invoiceNumber: "TDR2026000000042",
        invoiceDate: new Date("2026-12-20"),
        subtotal: 900,
        taxAmount: 0,
        total: 900,
        createdById: "x",
      },
    });
    const clash = await importBill();
    expect(clash.status).toBe(409);
    expect(clash.body.errorCode ?? clash.body.code).toBe(
      "BILL_ALREADY_ENTERED",
    );
    await prisma.purchaseInvoice.update({
      where: { id: typed.id },
      data: { total: 1010 },
    });
    expect((await importBill()).body.id).toBe(typed.id);
    expect(
      await prisma.supplier.findUniqueOrThrow({ where: { id: supplier.id } }),
    ).toMatchObject({ taxId: SELLER, taxOffice: "Meram" });
  });

  it("refuses a customer's return and an unreadable file", async () => {
    xml = billXml({ type: "IADE" });
    expect((await importBill()).status).toBe(400);
    xml = "<html>bakım</html>";
    expect((await importBill()).status).toBe(502);
    expect(await prisma.purchaseInvoice.count()).toBe(0);
  });

  it("returns goods: stock, debt, IADE document, retry after a refusal", async () => {
    const item = await tomatoes();
    const { id } = (await importBill()).body;
    await f
      .call("patch", `${SM}/purchase-invoices/${id}/approve`)
      .send({})
      .expect(200);

    const give = (quantity: number, key?: string) =>
      post(`/purchase-invoices/${id}/returns`, {
        items: [{ stockItemId: item, quantity, unitPrice: 50, taxRate: 1 }],
        reason: "Çürük",
        idempotencyKey: key,
      });
    expect((await give(20.01)).status).toBe(400);
    const twins = await Promise.all([give(4, "k1"), give(4, "k1")]);
    expect(twins.map((r) => r.status)).toEqual([201, 201]);
    expect(twins[0].body.id).toBe(twins[1].body.id);
    const ret = twins[0].body.id;
    expect(await onHand(item)).toEqual([16, 16]);
    expect(Number((await bill(id)).returnedAmount)).toBe(202);
    expect((await get("/purchase-invoices/ap-aging")).total).toBe(808);

    const url = `/purchase-invoices/${id}/returns/${ret}`;
    refuse = "GONDERICI ETIKETI HATALI";
    const failed = await post(`${url}/send`);
    expect(failed.body).toMatchObject({
      externalStatus: "FAILED",
      syncError: "Hata: GONDERICI ETIKETI HATALI",
    });
    refuse = null;
    const sent = await post(`${url}/send`);
    expect(sent.body).toMatchObject({
      externalStatus: "SYNCED",
      externalId: "sent-1",
      eDocumentType: "EFATURA",
      documentNumber: failed.body.documentNumber,
    });
    expect(uploads).toHaveLength(1);
    expect(uploads[0].path).toBe("/einvoice/v1/uploads/document");
    for (const part of [
      "<cbc:InvoiceTypeCode>IADE<",
      "TDR2026000000042",
      "<cbc:IssueDate>2026-12-20<",
      ret.toUpperCase(),
      SELLER,
    ]) {
      expect(uploads[0].body).toContain(part);
    }
    // A sent document can't be undone, nor sent twice.
    expect(
      (await f.call("delete", `${SM}${url}`, { reason: "test" }).send({}))
        .status,
    ).toBe(409);
    await post(`${url}/send`).expect(201);
    expect(uploads).toHaveLength(1);

    // Paid what was left, then sent the rest back: the supplier owes us.
    await post(`/purchase-invoices/${id}/payments`, {
      amount: 808.01,
      method: "BANK_TRANSFER",
    }).expect(400);
    await post(`/purchase-invoices/${id}/payments`, {
      amount: 808,
      method: "BANK_TRANSFER",
    }).expect(201);
    expect((await bill(id)).status).toBe("PAID");
    const second = await give(6);
    expect(second.status).toBe(201);
    let aging = await get("/purchase-invoices/ap-aging");
    expect([aging.total, aging.credit]).toEqual([0, 303]);

    await f
      .call(
        "delete",
        `${SM}/purchase-invoices/${id}/returns/${second.body.id}`,
        { reason: "test" },
      )
      .send({})
      .expect(200);
    expect(await onHand(item)).toEqual([16, 16]);
    expect((await bill(id)).status).toBe("PAID");
    aging = await get("/purchase-invoices/ap-aging");
    expect([aging.total, aging.credit]).toEqual([0, 0]);
  });

  it("does not return more than the shelf holds", async () => {
    const item = await tomatoes(2);
    const { id } = (await importBill()).body;
    const res = await post(`/purchase-invoices/${id}/returns`, {
      items: [{ stockItemId: item, quantity: 3, unitPrice: 50, taxRate: 1 }],
    });
    expect(res.status).toBe(409);
    expect(Number((await bill(id)).returnedAmount)).toBe(0);
    expect(await prisma.supplierReturn.count()).toBe(0);
  });

  it("sends a transfer's e-İrsaliye once, with the branch's address", async () => {
    const other = await prisma.branch.create({
      data: { name: "Sahil", tenantId: f.tenantId },
    });
    const from = await tomatoes();
    const to = await tomatoes(0, other.id);
    const made = await post("/transfers", {
      toBranchId: other.id,
      items: [{ sourceStockItemId: from, destStockItemId: to, quantity: 5 }],
    });
    expect(made.status).toBe(201);
    const url = `/transfers/${made.body.id}/despatch-note`;
    const driver = {
      plate: "42 abc 123",
      driverFirstName: "Ali",
      driverLastName: "Yılmaz",
      driverNationalId: "12345678901",
    };
    await post(url, { plate: "42 abc 123" }).expect(400);
    const missing = await post(url, driver);
    expect(missing.status).toBe(400);
    expect(missing.body.errorCode ?? missing.body.code).toBe(
      "BRANCH_ADDRESS_MISSING",
    );
    await prisma.branch.update({
      where: { id: other.id },
      data: {
        address: {
          line1: "Sahil Yolu 5",
          district: "Alanya",
          city: "Antalya",
          postalCode: "07400",
        },
      },
    });
    const results = await Promise.all([post(url, driver), post(url, driver)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    await post(url, driver).expect(409);
    expect(uploads).toHaveLength(1);
    expect(uploads[0].path).toBe("/edespatch/v1/uploads/document");
    for (const part of ["42ABC123", "07400", "Alanya", "12345678901", "KGM"]) {
      expect(uploads[0].body).toContain(part);
    }
    const note = await prisma.despatchNote.findFirstOrThrow();
    expect(JSON.stringify(note)).not.toContain("12345678901");
    const [row] = await get("/transfers");
    expect(row.despatchNote).toMatchObject({
      documentNumber: note.documentNumber,
      externalStatus: "SYNCED",
    });
    expect(note.documentNumber).toMatch(/^IRS20\d{2}000000001$/);
  });
});
