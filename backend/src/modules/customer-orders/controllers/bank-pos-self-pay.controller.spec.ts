import { Prisma } from "@prisma/client";
import { BankPosSelfPayController } from "./bank-pos-self-pay.controller";
import { nestpayHash } from "../../merchant-gateway/bank-pos";

const TENANT = "11111111-2222-4333-8444-555555555555";
const OID = "SPabc123";
const CFG = {
  provider: "bank",
  bank: "isbank",
  merchantId: "700100000",
  storeKey: "STORE",
  testMode: false,
};

function signed(fields: Record<string, string>, key = "STORE") {
  return { ...fields, HASH: nestpayHash(fields, key) };
}

describe("BankPosSelfPayController", () => {
  let intent: any;
  let selfPay: {
    handleWebhookSuccess: jest.Mock;
    handleWebhookFailure: jest.Mock;
  };
  let ctrl: BankPosSelfPayController;
  let res: any;

  beforeEach(() => {
    intent = {
      merchantOid: OID,
      tenantId: TENANT,
      gateway: "bank",
      status: "PENDING",
      amount: new Prisma.Decimal("125.50"),
      paytrToken: "tok",
      expiresAt: new Date(Date.now() + 60_000),
      returnUrl: "https://r.example/payment-result?oid=SPabc123",
    };
    selfPay = {
      handleWebhookSuccess: jest.fn(),
      handleWebhookFailure: jest.fn(),
    };
    ctrl = new BankPosSelfPayController(
      {
        pendingSelfPayment: { findUnique: jest.fn(async () => intent) },
      } as any,
      {
        load: jest.fn(async () => CFG),
        bankCallbackUrl: () => `https://api.example/cb?oid=${OID}`,
      } as any,
      selfPay as any,
      { get: () => "https://hummytummy.com" } as any,
    );
    res = {
      redirect: jest.fn(),
      setHeader: jest.fn(),
      status: jest.fn(() => res),
      send: jest.fn(),
    };
  });

  const approved = {
    oid: OID,
    amount: "125.50",
    ProcReturnCode: "00",
    Response: "Approved",
    mdStatus: "1",
  };

  it("settles a signed approval for the right order and amount", async () => {
    await ctrl.callback(TENANT, OID, { body: signed(approved) } as any, res);
    expect(selfPay.handleWebhookSuccess).toHaveBeenCalledWith(OID, "card");
    expect(res.redirect).toHaveBeenCalledWith(303, intent.returnUrl);
  });

  it("ignores a reply not signed with the restaurant's store key", async () => {
    await ctrl.callback(
      TENANT,
      OID,
      { body: signed(approved, "WRONG") } as any,
      res,
    );
    expect(selfPay.handleWebhookSuccess).not.toHaveBeenCalled();
    expect(selfPay.handleWebhookFailure).not.toHaveBeenCalled();
    expect(res.redirect.mock.calls[0][1]).toContain("status=failed");
  });

  it("never settles a signed approval for a different amount", async () => {
    await ctrl.callback(
      TENANT,
      OID,
      { body: signed({ ...approved, amount: "1.00" }) } as any,
      res,
    );
    expect(selfPay.handleWebhookSuccess).not.toHaveBeenCalled();
    expect(selfPay.handleWebhookFailure).toHaveBeenCalledWith(
      OID,
      "bank_amount_mismatch",
    );
  });

  it("records a declined card as failed", async () => {
    await ctrl.callback(
      TENANT,
      OID,
      {
        body: signed({
          ...approved,
          ProcReturnCode: "51",
          Response: "Declined",
          ErrMsg: "Yetersiz bakiye",
        }),
      } as any,
      res,
    );
    expect(selfPay.handleWebhookFailure).toHaveBeenCalledWith(
      OID,
      "Yetersiz bakiye",
    );
  });

  it("start page posts a signed form to the bank, only with the right token", async () => {
    await ctrl.start(TENANT, OID, "bad", { ip: "1.2.3.4" } as any, res);
    expect(res.send).not.toHaveBeenCalled();

    await ctrl.start(TENANT, OID, "tok", { ip: "1.2.3.4" } as any, res);
    const html = res.send.mock.calls[0][0] as string;
    expect(html).toContain(
      'action="https://sanalpos.isbank.com.tr/fim/est3Dgate"',
    );
    expect(html).toContain('name="amount" value="125.50"');
    expect(html).toContain('name="oid" value="SPabc123"');
  });

  describe("VakıfBank (PayFlex)", () => {
    const VAKIF = {
      provider: "bank",
      bank: "vakifbank",
      merchantId: "000000000111111",
      terminalId: "VP000095",
      provisionPassword: "PW",
      storeKey: "",
      testMode: true,
    };
    let fetchSpy: jest.SpyInstance;
    const reply = (xml: string) =>
      ({ text: async () => xml }) as unknown as Response;

    beforeEach(() => {
      (ctrl as any).gateway.load = jest.fn(async () => VAKIF);
      fetchSpy = jest.spyOn(global, "fetch");
    });
    afterEach(() => fetchSpy.mockRestore());

    it("registers the payment and redirects to the bank's page", async () => {
      fetchSpy.mockResolvedValueOnce(
        reply(
          "<R><PaymentToken>pt1</PaymentToken><CommonPaymentUrl>https://cptest.vakifbank.com.tr/CommonPayment/SecurePayment</CommonPaymentUrl></R>",
        ),
      );
      await ctrl.start(TENANT, OID, "tok", { ip: "1.2.3.4" } as any, res);
      expect(res.redirect).toHaveBeenCalledWith(
        303,
        "https://cptest.vakifbank.com.tr/CommonPayment/SecurePayment?Ptkn=pt1",
      );
      const sent = String(fetchSpy.mock.calls[0][1].body);
      expect(sent).toContain("Amount=125.50");
      expect(sent).toContain(`OrderID=${OID}`);
    });

    it("settles only what the bank's API confirms", async () => {
      fetchSpy.mockResolvedValueOnce(
        reply(
          `<R><Rc>0000</Rc><OrderID>${OID}</OrderID><Amount>125.50</Amount></R>`,
        ),
      );
      await ctrl.callback(
        TENANT,
        OID,
        {
          query: { oid: OID },
          body: { TransactionId: "t1", PaymentToken: "pt1" },
        } as any,
        res,
      );
      expect(selfPay.handleWebhookSuccess).toHaveBeenCalledWith(OID, "card");
    });

    it("does not settle another order's confirmed payment", async () => {
      fetchSpy.mockResolvedValueOnce(
        reply(
          "<R><Rc>0000</Rc><OrderID>SPother</OrderID><Amount>125.50</Amount></R>",
        ),
      );
      await ctrl.callback(
        TENANT,
        OID,
        { body: { TransactionId: "t1", PaymentToken: "pt1" } } as any,
        res,
      );
      expect(selfPay.handleWebhookSuccess).not.toHaveBeenCalled();
      expect(res.redirect.mock.calls[0][1]).toContain("status=failed");
    });
  });
});
