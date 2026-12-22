/**
 * NES Bilgi uçtan uca duman testi — gerçek NesAdapter'ı NES test sistemine
 * (apitest.nes.com.tr) karşı çalıştırır. Canlı NES'e dokunmaz (URL apitest
 * değilse durur).
 *
 * Kullanım (backend klasöründe):
 *   NES_TEST_API_KEY=<test kurumunun 64 hane anahtarı> \
 *   [NES_TEST_VKN=1234567801] [NES_TEST_RECEIVER_VKN=1234567802] \
 *   [NES_SMOKE_SEND=1]   # 1 değilse belge göndermez, sadece okuma testleri
 *   npx ts-node scripts/nes-smoke.ts
 *
 * Anahtar ekrana yazılmaz. NES'in ortak test hesapları NES'in
 * "e-Dönüşüm API ve Test Ortamı" PDF'inde yazar.
 */
import {
  NesAdapter,
  NES_TEST_API_URL,
} from "../src/modules/accounting/adapters/nes.adapter";
import { AccountingInvoiceData } from "../src/modules/accounting/adapters/accounting-adapter.interface";

const apiKey = process.env.NES_TEST_API_KEY || "";
const apiUrl = process.env.NES_TEST_API_URL || NES_TEST_API_URL;
const sellerVkn = process.env.NES_TEST_VKN || "1234567801";
const receiverVkn = process.env.NES_TEST_RECEIVER_VKN || "1234567802";
const send = process.env.NES_SMOKE_SEND === "1";

type Row = { step: string; ok: boolean; detail: string };
const rows: Row[] = [];
const record = (step: string, ok: boolean, detail: string) => {
  rows.push({ step, ok, detail });
  console.log(`${ok ? "OK  " : "FAIL"} ${step}: ${detail}`);
};
const errText = (e: any) =>
  e?.response
    ? `HTTP ${e.response.status} ${JSON.stringify(e.response.data).slice(0, 400)}`
    : String(e?.message ?? e);

function invoiceNo(prefix: string) {
  const year = new Date().getFullYear();
  const n = String(Date.now() % 1_000_000_000).padStart(9, "0");
  return `${prefix}${year}${n}`;
}

function sampleInvoice(
  type: "EFATURA" | "EARSIVFATURA",
  buyer: { name: string; taxId: string; taxOffice?: string },
): AccountingInvoiceData {
  return {
    invoiceNumber: invoiceNo(type === "EFATURA" ? "HTF" : "HTA"),
    issueDate: new Date().toISOString().slice(0, 10),
    eDocumentType: type,
    customerName: buyer.name,
    customerTaxId: buyer.taxId,
    customerTaxOffice: buyer.taxOffice,
    sellerName: "TEST KURUM 01",
    sellerTaxId: sellerVkn,
    sellerTaxOffice: "Beykoz",
    sellerAddress: "Test Adresi, İstanbul",
    sellerPhone: "+90 216 000 00 00",
    sellerEmail: "test01@nes.com.tr",
    currency: "TRY",
    items: [
      {
        description: "HummyTummy NES duman testi",
        quantity: 1,
        unitPrice: 100,
        taxRate: 20,
        lineSubtotal: 100,
        lineTax: 20,
      },
    ],
    paymentMethod: "CASH",
    totalAmount: 120,
    notes: "Test belgesidir.",
  };
}

async function main() {
  if (!apiKey) {
    console.error("NES_TEST_API_KEY gerekli.");
    process.exit(2);
  }
  if (!/apitest\.nes\.com\.tr/.test(apiUrl)) {
    console.error(`Güvenlik: yalnız test sistemi. URL=${apiUrl}`);
    process.exit(2);
  }
  const adapter = new NesAdapter().setApiBase(apiUrl);
  const creds = { apiKey, apiUrl };

  record("testConnection", await adapter.testConnection(creds), apiUrl);

  const credits = await adapter.getRemainingCredits(apiKey, apiUrl);
  record("getRemainingCredits", credits !== null, JSON.stringify(credits));

  const regReceiver = await adapter.isRegisteredEFaturaUser(
    apiKey,
    apiUrl,
    receiverVkn,
  );
  record(
    `isRegisteredEFaturaUser(${receiverVkn})`,
    regReceiver === true,
    String(regReceiver),
  );

  const regSeller = await adapter.isRegisteredEFaturaUser(
    apiKey,
    apiUrl,
    sellerVkn,
  );
  record(
    `isRegisteredEFaturaUser(${sellerVkn})`,
    regSeller === true,
    String(regSeller),
  );

  if (!send) {
    console.log("NES_SMOKE_SEND=1 verilmediği için belge gönderimi atlandı.");
  } else {
    const { accessToken } = await adapter.authenticate(creds);
    try {
      const r = await adapter.pushInvoice(
        accessToken,
        "",
        sampleInvoice("EFATURA", {
          name: "TEST KURUM 02",
          taxId: receiverVkn,
          taxOffice: "Beykoz",
        }),
      );
      record("pushInvoice e-Fatura", true, r.externalId);
    } catch (e) {
      record("pushInvoice e-Fatura", false, errText(e));
    }

    let arsivId: string | null = null;
    try {
      const r = await adapter.pushInvoice(
        accessToken,
        "",
        sampleInvoice("EARSIVFATURA", {
          name: "Nihai Tüketici",
          taxId: "11111111111",
        }),
      );
      arsivId = r.externalId;
      record("pushInvoice e-Arşiv", true, r.externalId);
    } catch (e) {
      record("pushInvoice e-Arşiv", false, errText(e));
    }

    if (arsivId) {
      const c = await adapter.cancelInvoice(accessToken, "", arsivId);
      record("cancelInvoice e-Arşiv", c.success, c.error ?? "iptal edildi");
    }
  }

  const failed = rows.filter((r) => !r.ok).length;
  console.log(`\nSONUÇ: ${rows.length - failed}/${rows.length} adım başarılı.`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error("Beklenmeyen hata:", errText(e));
  process.exit(1);
});
