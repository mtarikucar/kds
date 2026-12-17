import {
  buildBankForm,
  garantiRequestHash,
  nestpayHash,
  parseBankResult,
  renderAutoPostPage,
  toKurus,
} from "./bank-pos";

/**
 * Known-answer vectors from the open-source mewebstudio/pos library's own
 * unit tests (Nestpay/Asseco ver3 and Garanti BBVA v512), so our hashes
 * match what the banks compute.
 */

// Nestpay vector: store key "123456".
const NESTPAY_RESPONSE: Record<string, string> = {
  ReturnOid: "202210308C0F",
  TRANID: "",
  hashAlgorithm: "ver3",
  PAResSyntaxOK: "true",
  firmaadi: "John Doe",
  islemtipi: "Auth",
  lang: "tr",
  merchantID: "190200000",
  maskedCreditCard: "4355 08** **** 4358",
  amount: "1.01",
  sID: "1",
  ACQBIN: "454672",
  Ecom_Payment_Card_ExpDate_Year: "26",
  EXTRA_CARDBRAND: "VISA",
  Email: "mail@customer.com",
  MaskedPan: "435508***4358",
  acqStan: "184784",
  merchantName: "Ziraat 3D_Pay",
  clientIp: "89.244.149.137",
  EXTRA_KAZANILANPUAN: "000000010.00",
  okUrl: "http://localhost/akbank/3d-pay/response.php",
  md: "435508:51104213993AC8DFE8839C7F7E391B461115D09A1D88948C8ACE421D7D7EAA5A:3545:##190200000",
  ProcReturnCode: "00",
  payResults_dsId: "1",
  taksit: "",
  TransId: "22303RqiC11252",
  EXTRA_TRXDATE: "20221030 17:42:33",
  Ecom_Payment_Card_ExpDate_Month: "12",
  storetype: "3d_pay",
  Response: "Approved",
  SettleId: "2383",
  mdErrorMsg:
    "Y-status/Challenge authentication via ACS: https://3ds-acs.test.modirum.com/mdpayacs/creq?token=214711321.1667140951.Ud_jQl3B2l1",
  ErrMsg: "",
  PAResVerified: "true",
  cavv: "ABABBCgghAAAAABllJMDdZdTdic=",
  digest: "digest",
  HostRefNum: "230317184784",
  callbackCall: "true",
  AuthCode: "216981",
  failUrl: "http://localhost/akbank/3d-pay/response.php",
  xid: "N1An1iS5iN4u/1VWS6CgzSGRtN0=",
  encoding: "ISO-8859-9",
  currency: "949",
  oid: "202210308C0F",
  mdStatus: "1",
  dsId: "1",
  eci: "05",
  version: "2.0",
  EXTRA_CARDISSUER: "AKBANK T.A.S.",
  clientid: "190200000",
  txstatus: "Y",
  HASH: "jVgcwtx4vxxAcX8+ajsrrzp77k9uaGu1pjDQfCpoUG95y2MwwGipc6cF3kESiTphjV8/1ESSc6zg9KyTSxUnzA==",
  rnd: "J/jGATA5LLVaMfpU+Yyu",
};

// Garanti vector: terminal 30691298, PROVAUT password "123qweASD/", store key "12345678".
const GARANTI_RESPONSE: Record<string, string> = {
  xid: "f3ec4783-f48c-475c-a59c-ab25f3170ec5",
  mdstatus: "1",
  mderrormessage:
    "Y-status/Challenge authentication via ACS: https://gbemv3dsecure.garanti.com.tr/web/creq",
  txnstatus: "",
  eci: "02",
  cavv: "xgRlQDz4AAAAAAAAAAAAAAAAAAA=",
  paressyntaxok: "",
  paresverified: "",
  version: "",
  ireqcode: "",
  ireqdetail: "",
  vendorcode: "",
  cavvalgorithm: "",
  md: "aW5kZXg6MDJ6LjAI5iAcKf/ilXjYIOnTh4t+deHrtwO8ze7tPTL1YCDcBe8KEpuq6HDLYbqQSluL7p3kGcpFzX9s9XcegNhHMsDszxqGd33+p+p5sULGrDF3J2GGfiJDwan4ku7+eiTyS8x2xS9pUy7PTgMGc6jw94aLfXLHskhvY7FYWrymzQ==",
  terminalid: "30691298",
  oid: "2023100354BB",
  authcode: "",
  response: "",
  errmsg: "",
  hostmsg: "",
  procreturncode: "",
  transid: "2023100354BB",
  hostrefnum: "",
  rnd: "kW094tPzNEhqORzzCsLB",
  hash: "416B6253425E73184F118CC02E3BAA393622059BF6B0865D83F501E55A61339B9EC659CBCF7297EDECC1B17BF6281D90CC0AD8EDF3E1EFE94432ACCEAF79B26E",
  hashparams:
    "clientid:oid:authcode:procreturncode:response:mdstatus:cavv:eci:md:rnd:",
  hashparamsval:
    "306912982023100354BB1xgRlQDz4AAAAAAAAAAAAAAAAAAA=02aW5kZXg6MDJ6LjAI5iAcKf/ilXjYIOnTh4t+deHrtwO8ze7tPTL1YCDcBe8KEpuq6HDLYbqQSluL7p3kGcpFzX9s9XcegNhHMsDszxqGd33+p+p5sULGrDF3J2GGfiJDwan4ku7+eiTyS8x2xS9pUy7PTgMGc6jw94aLfXLHskhvY7FYWrymzQ==kW094tPzNEhqORzzCsLB",
  clientid: "30691298",
  MaskedPan: "54066975****1173",
  apiversion: "512",
  orderid: "2023100354BB",
  txninstallmentcount: "",
  terminaluserid: "PROVAUT",
  secure3dhash:
    "B0EE6F6405ABB6EF014D802880EF3DC72CEA1EFD16E7E346A4CD6F6EE6ED2148FA8DCFD703EAEA9C154C7C200CF42D00A874832D6D3F22F9447EDF241D540286",
  secure3dsecuritylevel: "3D",
  txncurrencycode: "949",
  customeremailaddress: "mail@customer.com",
  errorurl: "http://localhost/garanti/3d/response.php",
  terminalmerchantid: "7000679",
  mode: "TEST",
  terminalprovuserid: "PROVAUT",
  txnamount: "101",
  successurl: "http://localhost/garanti/3d/response.php",
  txntype: "sales",
  customeripaddress: "172.26.0.1",
};

describe("bank-pos (Nestpay)", () => {
  it("signs a request exactly like Nestpay ver3", () => {
    const hash = nestpayHash(
      {
        clientid: "190100000",
        storetype: "3d",
        amount: "100.25",
        oid: "order222",
        okUrl: "https://domain.com/success",
        failUrl: "https://domain.com/fail_url",
        rnd: "12345",
        hashAlgorithm: "ver3",
        lang: "tr",
        currency: "949",
        islemtipi: "Auth",
        taksit: "",
      },
      "123456",
    );
    expect(hash).toBe(
      "4aUsG5hqlIFLc9s8PKc5rWb2OLhmxDDewNgKa2XrwoYCIxlyVq8Fjl4IVaZzoqL983CfTseicmnTA0PjZr74xg==",
    );
  });

  const cred = {
    bank: "ziraat",
    merchantId: "190200000",
    storeKey: "123456",
    testMode: false,
  };

  it("accepts the bank's signed approval", () => {
    const r = parseBankResult(cred, NESTPAY_RESPONSE);
    expect(r.signatureOk).toBe(true);
    expect(r.status).toBe("success");
    expect(r.orderId).toBe("202210308C0F");
    expect(r.amount).toBe("1.01");
  });

  it("rejects a tampered reply", () => {
    const r = parseBankResult(cred, { ...NESTPAY_RESPONSE, amount: "0.01" });
    expect(r.signatureOk).toBe(false);
  });

  it("rejects the right reply checked with a wrong store key", () => {
    const r = parseBankResult(
      { ...cred, storeKey: "999999" },
      NESTPAY_RESPONSE,
    );
    expect(r.signatureOk).toBe(false);
  });

  it("builds a 3D Pay Hosting form for the bank's own gate", () => {
    const form = buildBankForm(
      { ...cred, bank: "isbank" },
      {
        orderId: "SPabc",
        amount: "125.50",
        okUrl: "https://x/cb",
        failUrl: "https://x/cb",
        customerIp: "1.2.3.4",
        rnd: "r1",
      },
    );
    expect(form.action).toBe("https://sanalpos.isbank.com.tr/fim/est3Dgate");
    expect(form.fields.storetype).toBe("3d_pay_hosting");
    expect(form.fields.amount).toBe("125.50");
    expect(form.fields.hash).toBe(nestpayHash(form.fields, "123456"));
    // no card fields: the card is typed on the bank's page
    expect(Object.keys(form.fields).some((k) => /pan|cv2/i.test(k))).toBe(
      false,
    );
  });

  it("uses the shared test gate in test mode", () => {
    const form = buildBankForm(
      { ...cred, testMode: true },
      {
        orderId: "SPabc",
        amount: "1.00",
        okUrl: "https://x/cb",
        failUrl: "https://x/cb",
        customerIp: "1.2.3.4",
        rnd: "r1",
      },
    );
    expect(form.action).toContain("entegrasyon.asseco-see.com.tr");
  });
});

describe("bank-pos (Garanti BBVA)", () => {
  const cred = {
    bank: "garanti",
    merchantId: "7000679",
    terminalId: "30691298",
    provisionPassword: "123qweASD/",
    storeKey: "12345678",
    testMode: true,
  };

  it("signs a request exactly like Garanti v512", () => {
    const hash = garantiRequestHash(
      {
        terminalid: "30691298",
        orderid: "order222",
        txnamount: "10025",
        txncurrencycode: "949",
        successurl: "https://domain.com/success",
        errorurl: "https://domain.com/fail_url",
        txntype: "sales",
        txninstallmentcount: "",
      },
      "12345678",
      "123qweASD/",
    );
    expect(hash).toBe(
      "372D6CB20B2B699D0A6667DFF46E3AA8CF3F9D8C2BB69A7C411895151FFCFAAB5277CCFE3B3A06035FEEFBFBFD40C79DBE51DBF867D0A24B37335A28F0CEFDE2",
    );
  });

  it("verifies the bank's reply signature", () => {
    const r = parseBankResult(cred, GARANTI_RESPONSE);
    expect(r.signatureOk).toBe(true);
    // this vector is a 3-D auth step with no sale, so it is not a success
    expect(r.status).toBe("failed");
    expect(
      parseBankResult(cred, { ...GARANTI_RESPONSE, mdstatus: "0" }).signatureOk,
    ).toBe(false);
  });

  it("builds a 3D_OOS_PAY form with the amount in kuruş", () => {
    const form = buildBankForm(cred, {
      orderId: "SPabc",
      amount: "125.50",
      okUrl: "https://x/cb",
      failUrl: "https://x/cb",
      customerIp: "1.2.3.4",
      rnd: "r1",
      now: new Date("2026-12-18T10:00:00.123Z"),
    });
    expect(form.action).toContain("sanalposprovtest.garantibbva.com.tr");
    expect(form.fields.secure3dsecuritylevel).toBe("3D_OOS_PAY");
    expect(form.fields.txnamount).toBe("12550");
    expect(form.fields.mode).toBe("TEST");
    expect(form.fields.txntimestamp).toBe("2026-12-18T10:00:00Z");
  });
});

describe("bank-pos helpers", () => {
  it("converts TL to kuruş without float errors", () => {
    expect(toKurus("0.29")).toBe("29");
    expect(toKurus("1.1")).toBe("110");
    expect(toKurus("1234.56")).toBe("123456");
    expect(toKurus("10")).toBe("1000");
  });

  it("escapes values in the auto-post page", () => {
    const html = renderAutoPostPage(
      { action: "https://bank/gate", fields: { a: '"><script>x</script>' } },
      "n1",
    );
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain('nonce="n1"');
  });
});
