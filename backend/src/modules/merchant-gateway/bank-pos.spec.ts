import {
  akbankRequestHash,
  BANKS,
  buildBankForm,
  checkBankCredentials,
  FormPoster,
  garantiRequestHash,
  interposRequestHash,
  nestpayHash,
  parseBankResult,
  payflexQueryResult,
  payflexRegister,
  payflexRegisterHash,
  payforRequestHash,
  payforResponseHash,
  PLATFORM_FIELDS,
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

const FORM_ARGS = {
  orderId: "SPabc",
  amount: "125.50",
  okUrl: "https://x/cb",
  failUrl: "https://x/cb",
  customerIp: "1.2.3.4",
  rnd: "r1",
  now: new Date("2026-12-18T10:00:00.000Z"),
};

describe("bank-pos (Denizbank InterVPOS)", () => {
  const cred = {
    bank: "denizbank",
    merchantId: "3123",
    storeKey: "gDg1N",
    testMode: true,
  };

  it("signs a request like InterVPOS", () => {
    expect(
      interposRequestHash(
        {
          ShopCode: "3123",
          OrderId: "order222",
          PurchAmount: "100.25",
          TxnType: "Auth",
          InstallmentCount: "",
          OkUrl: "https://domain.com/success",
          FailUrl: "https://domain.com/fail_url",
          Rnd: "rand",
        },
        "gDg1N",
      ),
    ).toBe("vEbwP8wnsGrBR9oCjfxP9wlho1g=");
  });

  const REPLY: Record<string, string> = {
    Version: "",
    PurchAmount: "320",
    Exponent: "",
    Currency: "949",
    OkUrl: "https://localhost/pos/examples/interpos/3d/success.php",
    FailUrl: "https://localhost/pos/examples/interpos/3d/fail.php",
    MD: "",
    OrderId: "20220327140D",
    ProcReturnCode: "81",
    Response: "",
    mdStatus: "0",
    HASH: "9DZVckklZFjuoA7sl4MN0l7VDMo=",
    HASHPARAMS:
      "Version:PurchAmount:Exponent:Currency:OkUrl:FailUrl:MD:OrderId:ProcReturnCode:Response:mdStatus:",
  };

  it("verifies the bank's signed reply", () => {
    const r = parseBankResult(cred, REPLY);
    expect(r.signatureOk).toBe(true);
    expect(r.status).toBe("failed");
    expect(r.orderId).toBe("20220327140D");
    expect(r.amount).toBe("320.00");
    expect(
      parseBankResult(cred, { ...REPLY, ProcReturnCode: "00" }).signatureOk,
    ).toBe(false);
  });

  it("rejects a reply whose signed list leaves out the result code", () => {
    const r = parseBankResult(cred, {
      ...REPLY,
      HASHPARAMS: "Version:",
      HASH: "x",
    });
    expect(r.signatureOk).toBe(false);
  });

  it("builds a 3DHost form", () => {
    const form = buildBankForm(cred, FORM_ARGS);
    expect(form.action).toContain("test.inter-vpos.com.tr");
    expect(form.fields.SecureType).toBe("3DHost");
    expect(form.fields.Hash).toBe(interposRequestHash(form.fields, "gDg1N"));
  });
});

describe("bank-pos (QNB PayFor)", () => {
  const cred = {
    bank: "qnbpayfor",
    merchantId: "085300000009704",
    userCode: "QNB_API_KULLANICI_3DPAY",
    storeKey: "12345678",
    testMode: false,
  };

  it("signs a request like PayFor", () => {
    expect(
      payforRequestHash(
        {
          MbrId: "5",
          OrderId: "2020110828BC",
          PurchAmount: "100.01",
          TxnType: "Auth",
          InstallmentCount: "0",
          OkUrl: "http://localhost/finansbank-payfor/3d/response.php",
          FailUrl: "http://localhost/finansbank-payfor/3d/response.php",
          Rnd: "0.43625700 1604831630",
        },
        "12345678",
      ),
    ).toBe("zmSUxYPhmCj7QOzqpk/28LuE1Oc=");
  });

  const REPLY: Record<string, string> = {
    OrderId: "2022103121CA",
    AuthCode: "S28031",
    ProcReturnCode: "00",
    "3DStatus": "1",
    ResponseRnd: "PF638028543970517651",
    ResponseHash: "R3sOuVFWDP8nvu9mtVtvLxwlqow=",
  };

  it("matches the bank's reply hash", () => {
    expect(payforResponseHash(REPLY, cred)).toBe(REPLY.ResponseHash);
    const r = parseBankResult(cred, REPLY);
    expect(r).toMatchObject({
      signatureOk: true,
      status: "success",
      orderId: "2022103121CA",
      amount: null,
    });
  });

  it("rejects a changed result code", () => {
    expect(
      parseBankResult(cred, { ...REPLY, ProcReturnCode: "05" }).signatureOk,
    ).toBe(false);
  });

  it("builds a 3DHost form on QNB's gate", () => {
    const form = buildBankForm(cred, FORM_ARGS);
    expect(form.action).toBe("https://vpos.qnb.com.tr/Gateway/3DHost.aspx");
    expect(form.fields.UserCode).toBe(cred.userCode);
    expect(form.fields.Hash).toBe(payforRequestHash(form.fields, "12345678"));
  });
});

describe("bank-pos (Akbank new virtual POS)", () => {
  const secret =
    "3230323330393034313735303032363031353172675f357637355f3273387373745f7233725f73323333383737335f323272383774767276327672323531355f";
  const cred = {
    bank: "akbankpos",
    merchantId: "2023090417500272654BD9A49CF07574",
    terminalId: "2023090417500284633D137A249DBBEB",
    storeKey: secret,
    testMode: true,
  };

  it("signs a request like Akbank", () => {
    expect(
      akbankRequestHash(
        {
          paymentModel: "MODEL_3D_HOST",
          txnCode: "3000",
          merchantSafeId: "2023090417500272654BD9A49CF07574",
          terminalSafeId: "2023090417500284633D137A249DBBEB",
          orderId: "20240404A4B0",
          lang: "TR",
          amount: "1.01",
          ccbRewardAmount: "1.00",
          pcbRewardAmount: "1.00",
          xcbRewardAmount: "1.00",
          currencyCode: "949",
          installCount: "1",
          okUrl: "http://localhost/akbankpos/3d/response.php",
          failUrl: "http://localhost/akbankpos/3d/response.php",
          emailAddress: "test@test.com",
          randomNumber:
            "AEDDD8688E11A3DC588DAB2ED59B2F64D45E798761CEFF17F4DB47581072697890180C4195986250F89C2C67A04A3B96F0AC66AE99B49BB7BEE618FBD621C4CD",
          requestDateTime: "2024-04-04T21:11:41.000",
        },
        secret,
      ),
    ).toBe(
      "36uUlZFNi+Fs928RPt9CUfKfq+2hTWKK6idWFXjwnO47Qz4pVk6bliSUY+4RGw8Fzcqz+MUWQQ2Grz2zk4l9og==",
    );
  });

  const REPLY: Record<string, string> = {
    txnCode: "3001",
    responseCode: "VPS-0000",
    responseMessage: "BAŞARILI",
    txnDateTime: "2024-04-18T20:15:35.000",
    merchantSafeId: "2023090417500272654BD9A49CF07574",
    terminalSafeId: "2023090417500284633D137A249DBBEB",
    orderId: "20240418BA6C",
    secureEcomInd: "02",
    secureId: "VG8yV2tCRHpTSlpNN2VqcDJRS1k=",
    secureData: "kBM8+wZGAAAAAAAAAAAAAAAAAAAA",
    secureMd:
      "08A86B192287C69B2C443E7A42B29B5F46436C41DF8E159B4A232BB3D961940F",
    hashParams:
      "txnCode+responseCode+responseMessage+txnDateTime+merchantSafeId+terminalSafeId+orderId+secureId+secureEcomInd+secureData+secureMd",
    hash: "bFYReNscRIyo3EQQm18qB9iZEW5eqtx1UBAjwRAoVJuigugPKr4Rjcf4PgBHtrjg1IYFYAz8k3TCFcKWS0b4Xg==",
  };

  it("verifies the bank's signed reply", () => {
    expect(parseBankResult(cred, REPLY)).toMatchObject({
      signatureOk: true,
      status: "success",
      orderId: "20240418BA6C",
      amount: null,
    });
    expect(
      parseBankResult(cred, { ...REPLY, responseCode: "" }).signatureOk,
    ).toBe(false);
  });

  it("builds a 3D_PAY_HOSTING form with Turkey time", () => {
    const form = buildBankForm(cred, FORM_ARGS);
    expect(form.action).toContain("virtualpospaymentgatewaypre.akbank.com");
    expect(form.fields.paymentModel).toBe("3D_PAY_HOSTING");
    expect(form.fields.requestDateTime).toBe("2026-12-18T13:00:00.000");
    expect(form.fields.hash).toBe(akbankRequestHash(form.fields, secret));
  });
});

describe("bank-pos (VakıfBank PayFlex)", () => {
  const cred = {
    bank: "vakifbank",
    merchantId: "000000000111111",
    terminalId: "VP000095",
    provisionPassword: "3XTgER89as",
    storeKey: "",
    testMode: true,
  };

  it("signs the registration like PayFlex", () => {
    expect(
      payflexRegisterHash({
        HostMerchantId: "000000000111111",
        AmountCode: "949",
        Amount: "10.10",
        MerchantPassword: "3XTgER89as",
      }),
    ).toBe("/MfLewtkUjpN5e/RY2iuIoT72hk=");
  });

  it("registers server-side and sends the diner to the bank page", async () => {
    const calls: Array<{ url: string; form: Record<string, string> }> = [];
    const post: FormPoster = async (url, form) => {
      calls.push({ url, form });
      return "<Response><PaymentToken>tok1</PaymentToken><CommonPaymentUrl>https://cptest.vakifbank.com.tr/CommonPayment/SecurePayment</CommonPaymentUrl><ErrorCode></ErrorCode></Response>";
    };
    const r = await payflexRegister(
      cred,
      {
        orderId: "SPabc",
        amount: "10.10",
        okUrl: "https://x/cb",
        failUrl: "https://x/cb",
      },
      post,
    );
    expect(r.redirectUrl).toBe(
      "https://cptest.vakifbank.com.tr/CommonPayment/SecurePayment?Ptkn=tok1",
    );
    expect(calls[0].url).toMatch(/RegisterTransaction$/);
    expect(calls[0].form.HashedData).toBe("/MfLewtkUjpN5e/RY2iuIoT72hk=");
  });

  it("throws when the bank refuses the registration", async () => {
    const post: FormPoster = async () =>
      "<Response><ErrorCode>1001</ErrorCode><ResponseMessage>Hatalı</ResponseMessage></Response>";
    await expect(
      payflexRegister(
        cred,
        {
          orderId: "SPabc",
          amount: "1.00",
          okUrl: "https://x",
          failUrl: "https://x",
        },
        post,
      ),
    ).rejects.toThrow("1001");
  });

  it("asks the bank for the result instead of trusting the browser", async () => {
    const calls: Array<Record<string, string>> = [];
    const post: FormPoster = async (_url, form) => {
      calls.push(form);
      return "<VposTransactionResponse><Rc>0000</Rc><OrderID>SPabc</OrderID><Amount>10.10</Amount></VposTransactionResponse>";
    };
    const r = await payflexQueryResult(
      cred,
      { TransactionId: "t1", PaymentToken: "tok1", Rc: "0000" },
      post,
    );
    expect(r).toMatchObject({
      signatureOk: true,
      status: "success",
      orderId: "SPabc",
      amount: "10.10",
    });
    expect(calls[0]).toMatchObject({
      HostMerchantId: "000000000111111",
      Password: "3XTgER89as",
      TransactionId: "t1",
    });
  });

  it("fails without calling the bank when no transaction came back", async () => {
    const post = jest.fn();
    const r = await payflexQueryResult(cred, { Message: "iptal" }, post);
    expect(r.status).toBe("failed");
    expect(post).not.toHaveBeenCalled();
  });
});

describe("bank-pos bank list", () => {
  it("has unique codes on https gates", () => {
    expect(new Set(BANKS.map((b) => b.code)).size).toBe(BANKS.length);
    for (const b of BANKS) {
      expect(b.gateUrl).toMatch(/^https:\/\//);
      expect(b.testGateUrl).toMatch(/^https:\/\//);
      expect(PLATFORM_FIELDS[b.platform]).toBeDefined();
    }
  });

  it("asks each platform for the fields it needs", () => {
    expect(
      checkBankCredentials({
        bank: "qnbpayfor",
        merchantId: "085300000009704",
        storeKey: "12345678",
        testMode: false,
      }).ok,
    ).toBe(false);
    expect(
      checkBankCredentials({
        bank: "vakifbank",
        merchantId: "000000000111111",
        terminalId: "VP000095",
        provisionPassword: "pw",
        storeKey: "",
        testMode: false,
      }).ok,
    ).toBe(true);
  });
});
