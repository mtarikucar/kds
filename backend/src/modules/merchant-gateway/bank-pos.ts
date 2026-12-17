import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";

/**
 * Bank virtual POS ("banka sanal POS") for QR self-pay.
 *
 * Many restaurants already have a physical POS from their bank and can get
 * a virtual POS from the same bank without a new PayTR/iyzico application.
 * Every platform here runs in its HOSTED-PAGE mode, so card data is typed on
 * the bank's own page and never touches HummyTummy (no PCI scope):
 *
 *  - Nestpay (EST / Asseco-Payten) "3D Pay Hosting": İş Bankası, Akbank
 *    (eski), Halkbank, Ziraat, TEB, QNB (eski), Şekerbank, ING, Anadolubank
 *  - Garanti BBVA "3D_OOS_PAY" (ortak ödeme sayfası)
 *  - Denizbank InterVPOS "3DHost"
 *  - QNB PayFor "3DHost"
 *  - Akbank Sanal POS (yeni) "3D_PAY_HOSTING"
 *  - VakıfBank PayFlex Ortak Ödeme (server registers, then status query)
 *
 * Form platforms: our start page auto-POSTs a signed form to the bank, the
 * diner pays on the bank's page, the bank POSTs the signed result back to
 * our callback, which trusts nothing it cannot verify with the store key.
 * PayFlex: we register the payment server-to-server, send the diner to the
 * bank's page, and on return ask the bank server-to-server what happened.
 *
 * Banks left out on purpose: Yapı Kredi / Albaraka (Posnet) and Kuveyt Türk
 * have no hosted page, so card numbers would pass through our server;
 * Vakıf Katılım's hosted form is unsigned and Ziraat Katılım's reply hash
 * is known not to verify.
 */

export type BankPlatform =
  | "nestpay"
  | "garanti"
  | "interpos"
  | "payfor"
  | "akbankpos"
  | "payflexcp";

export interface BankInfo {
  code: string;
  name: string;
  platform: BankPlatform;
  /** Production gate (form action, or API base for PayFlex). */
  gateUrl: string;
  /** Test gate. */
  testGateUrl: string;
}

const NESTPAY_TEST = "https://entegrasyon.asseco-see.com.tr/fim/est3Dgate";

function nestpay(code: string, name: string, gateUrl: string): BankInfo {
  return {
    code,
    name,
    platform: "nestpay",
    gateUrl,
    testGateUrl: NESTPAY_TEST,
  };
}

export const BANKS: BankInfo[] = [
  nestpay(
    "isbank",
    "Türkiye İş Bankası",
    "https://sanalpos.isbank.com.tr/fim/est3Dgate",
  ),
  {
    code: "akbankpos",
    name: "Akbank (yeni sanal POS)",
    platform: "akbankpos",
    gateUrl: "https://virtualpospaymentgateway.akbank.com/payhosting",
    testGateUrl: "https://virtualpospaymentgatewaypre.akbank.com/payhosting",
  },
  nestpay(
    "akbank",
    "Akbank (eski sanal POS, Nestpay)",
    "https://www.sanalakpos.com/fim/est3Dgate",
  ),
  {
    code: "garanti",
    name: "Garanti BBVA",
    platform: "garanti",
    gateUrl: "https://sanalposprov.garanti.com.tr/servlet/gt3dengine",
    testGateUrl:
      "https://sanalposprovtest.garantibbva.com.tr/servlet/gt3dengine",
  },
  nestpay(
    "ziraat",
    "Ziraat Bankası",
    "https://sanalpos2.ziraatbank.com.tr/fim/est3Dgate",
  ),
  nestpay(
    "halkbank",
    "Halkbank",
    "https://sanalpos.halkbank.com.tr/fim/est3dgate",
  ),
  {
    code: "vakifbank",
    name: "VakıfBank",
    platform: "payflexcp",
    gateUrl: "https://cpweb.vakifbank.com.tr/CommonPayment/api",
    testGateUrl: "https://cptest.vakifbank.com.tr/CommonPayment/api",
  },
  {
    code: "denizbank",
    name: "Denizbank",
    platform: "interpos",
    gateUrl: "https://inter-vpos.com.tr/mpi/3DHost.aspx",
    testGateUrl: "https://test.inter-vpos.com.tr/mpi/3DHost.aspx",
  },
  {
    code: "qnbpayfor",
    name: "QNB (PayFor)",
    platform: "payfor",
    gateUrl: "https://vpos.qnb.com.tr/Gateway/3DHost.aspx",
    testGateUrl: "https://vpostest.qnb.com.tr/Gateway/3DHost.aspx",
  },
  nestpay(
    "qnb",
    "QNB (eski sanal POS, Nestpay)",
    "https://www.fbwebpos.com/fim/est3dgate",
  ),
  nestpay("teb", "TEB", "https://sanalpos.teb.com.tr/fim/est3Dgate"),
  nestpay("ingbank", "ING", "https://sanalpos.ingbank.com.tr/fim/est3Dgate"),
  nestpay(
    "sekerbank",
    "Şekerbank",
    "https://sanalpos.sekerbank.com.tr/fim/est3Dgate",
  ),
  nestpay(
    "anadolubank",
    "Anadolubank",
    "https://anadolusanalpos.est.com.tr/fim/est3Dgate",
  ),
];

export const BANK_CODES = BANKS.map((b) => b.code);

export function findBank(code: string | undefined | null): BankInfo | null {
  return BANKS.find((b) => b.code === code) ?? null;
}

/** Which credential fields each platform needs (drives save + panel). */
export const PLATFORM_FIELDS: Record<
  BankPlatform,
  {
    terminalId: boolean;
    userCode: boolean;
    password: boolean;
    storeKey: boolean;
  }
> = {
  nestpay: {
    terminalId: false,
    userCode: false,
    password: false,
    storeKey: true,
  },
  garanti: {
    terminalId: true,
    userCode: false,
    password: true,
    storeKey: true,
  },
  interpos: {
    terminalId: false,
    userCode: false,
    password: false,
    storeKey: true,
  },
  payfor: {
    terminalId: false,
    userCode: true,
    password: false,
    storeKey: true,
  },
  akbankpos: {
    terminalId: true,
    userCode: false,
    password: false,
    storeKey: true,
  },
  payflexcp: {
    terminalId: true,
    userCode: false,
    password: true,
    storeKey: false,
  },
};

export interface BankPosCredentials {
  bank: string;
  /**
   * Nestpay: Mağaza No (clientid). Garanti: Üye İşyeri No. Denizbank:
   * ShopCode. QNB PayFor: MerchantID. Akbank: merchantSafeId. VakıfBank:
   * HostMerchantId.
   */
  merchantId: string;
  /** Garanti: Terminal No. Akbank: terminalSafeId. VakıfBank: HostTerminalId. */
  terminalId?: string;
  /** QNB PayFor: UserCode. */
  userCode?: string;
  /** Garanti: PROVAUT şifresi. VakıfBank: üye işyeri şifresi. */
  provisionPassword?: string;
  /**
   * 3D store key (Nestpay/Garanti), merchant pass (Denizbank, PayFor),
   * secret key (Akbank). Unused by VakıfBank.
   */
  storeKey: string;
  testMode: boolean;
}

export function gateUrlFor(cred: BankPosCredentials): string {
  const bank = findBank(cred.bank);
  if (!bank) throw new Error(`unknown bank ${cred.bank}`);
  return cred.testMode ? bank.testGateUrl : bank.gateUrl;
}

/** Field shape checks done when the restaurant saves the account. */
export function checkBankCredentials(cred: BankPosCredentials): {
  ok: boolean;
  message?: string;
} {
  const bank = findBank(cred.bank);
  if (!bank) return { ok: false, message: "Banka seçilmedi." };
  const need = PLATFORM_FIELDS[bank.platform];
  if (!/^[A-Za-z0-9]{3,40}$/.test(cred.merchantId ?? "")) {
    return {
      ok: false,
      message: "Üye işyeri / mağaza numarası yalnızca harf ve rakam olmalı.",
    };
  }
  if (need.storeKey && (!cred.storeKey || cred.storeKey.length < 4)) {
    return { ok: false, message: "3D Güvenlik Anahtarı gerekli." };
  }
  if (need.terminalId && !/^[A-Za-z0-9]{1,40}$/.test(cred.terminalId ?? "")) {
    return { ok: false, message: "Terminal No yalnızca harf ve rakam olmalı." };
  }
  if (need.password && !cred.provisionPassword) {
    return { ok: false, message: "Sanal POS şifresi gerekli." };
  }
  if (need.userCode && !cred.userCode) {
    return { ok: false, message: "Kullanıcı kodu gerekli." };
  }
  return { ok: true };
}

function sha512(text: string, encoding: "base64" | "hex") {
  return createHash("sha512").update(text, "utf8").digest(encoding);
}

function sha1b64(text: string) {
  return createHash("sha1").update(text, "utf8").digest("base64");
}

function hmac512b64(text: string, key: string) {
  return createHmac("sha512", key).update(text, "utf8").digest("base64");
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

// ── Nestpay (hash version 3) ─────────────────────────────────────────

const NESTPAY_HASH_EXCLUDED = new Set(["hash", "encoding", "nationalidno"]);

/**
 * Nestpay "ver3" hash: every field except hash/encoding, ordered by name
 * case-insensitively, values with `\` and `|` escaped, joined with `|`,
 * the store key appended, SHA-512, base64.
 */
export function nestpayHash(
  fields: Record<string, string>,
  storeKey: string,
): string {
  const keys = Object.keys(fields)
    .filter((k) => !NESTPAY_HASH_EXCLUDED.has(k.toLowerCase()))
    .sort((a, b) => {
      const x = a.toLowerCase();
      const y = b.toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    });
  const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
  const plain = [
    ...keys.map((k) => esc(String(fields[k] ?? ""))),
    esc(storeKey),
  ].join("|");
  return sha512(plain, "base64");
}

// ── Garanti BBVA (apiversion 512) ────────────────────────────────────

function garantiHashedPassword(password: string, terminalId: string) {
  return createHash("sha1")
    .update(password + terminalId.padStart(9, "0"), "utf8")
    .digest("hex")
    .toUpperCase();
}

export function garantiRequestHash(
  f: {
    terminalid: string;
    orderid: string;
    txnamount: string;
    txncurrencycode: string;
    successurl: string;
    errorurl: string;
    txntype: string;
    txninstallmentcount: string;
  },
  storeKey: string,
  provisionPassword: string,
): string {
  return sha512(
    f.terminalid +
      f.orderid +
      f.txnamount +
      f.txncurrencycode +
      f.successurl +
      f.errorurl +
      f.txntype +
      f.txninstallmentcount +
      storeKey +
      garantiHashedPassword(provisionPassword, f.terminalid),
    "hex",
  ).toUpperCase();
}

/**
 * Banks that sign their reply over a field list they name themselves
 * (Garanti `hashparams` ":", Denizbank `HASHPARAMS` ":", Akbank
 * `hashParams` "+"). Returns the names that were signed, or null when the
 * signature does not check out.
 */
function verifyNamedParams(
  body: Record<string, string>,
  listField: string,
  sep: string,
  given: string,
  hash: (plain: string) => string,
  appendKey: string | null,
): Set<string> | null {
  const list = String(body[listField] ?? "");
  if (!list || !given) return null;
  const names = list.split(sep).filter(Boolean);
  const plain =
    names.map((k) => String(body[k] ?? "")).join("") + (appendKey ?? "");
  const expected = hash(plain);
  return safeEqual(expected, given) ? new Set(names) : null;
}

export function garantiResponseHash(
  body: Record<string, string>,
  storeKey: string,
): string | null {
  const params = String(body.hashparams ?? "");
  if (!params) return null;
  const plain =
    params
      .split(":")
      .filter(Boolean)
      .map((k) => String(body[k] ?? ""))
      .join("") + storeKey;
  return sha512(plain, "hex").toUpperCase();
}

// ── Denizbank InterVPOS / QNB PayFor ─────────────────────────────────

export function interposRequestHash(
  f: Record<string, string>,
  merchantPass: string,
): string {
  return sha1b64(
    (f.ShopCode ?? "") +
      f.OrderId +
      f.PurchAmount +
      f.OkUrl +
      f.FailUrl +
      f.TxnType +
      f.InstallmentCount +
      f.Rnd +
      merchantPass,
  );
}

export function payforRequestHash(
  f: Record<string, string>,
  merchantPass: string,
): string {
  return sha1b64(
    f.MbrId +
      f.OrderId +
      f.PurchAmount +
      f.OkUrl +
      f.FailUrl +
      f.TxnType +
      f.InstallmentCount +
      f.Rnd +
      merchantPass,
  );
}

export function payforResponseHash(
  body: Record<string, string>,
  cred: Pick<BankPosCredentials, "merchantId" | "storeKey" | "userCode">,
): string {
  return sha1b64(
    cred.merchantId +
      cred.storeKey +
      (body.OrderId ?? "") +
      (body.AuthCode ?? "") +
      (body.ProcReturnCode ?? "") +
      (body["3DStatus"] ?? "") +
      (body.ResponseRnd ?? "") +
      (cred.userCode ?? ""),
  );
}

// ── Akbank Sanal POS (new) ───────────────────────────────────────────

const AKBANK_HASH_ORDER = [
  "paymentModel",
  "txnCode",
  "merchantSafeId",
  "terminalSafeId",
  "orderId",
  "lang",
  "amount",
  "ccbRewardAmount",
  "pcbRewardAmount",
  "xcbRewardAmount",
  "currencyCode",
  "installCount",
  "okUrl",
  "failUrl",
  "emailAddress",
  "subMerchantId",
  "creditCard",
  "expiredDate",
  "cvv",
  "randomNumber",
  "requestDateTime",
  "b2bIdentityNumber",
];

export function akbankRequestHash(
  f: Record<string, string | null | undefined>,
  secretKey: string,
): string {
  return hmac512b64(
    AKBANK_HASH_ORDER.map((k) => f[k] ?? "").join(""),
    secretKey,
  );
}

// ── VakıfBank PayFlex Common Payment ─────────────────────────────────

export function payflexRegisterHash(f: {
  HostMerchantId: string;
  AmountCode: string;
  Amount: string;
  MerchantPassword: string;
}): string {
  return sha1b64(
    f.HostMerchantId +
      f.AmountCode +
      f.Amount +
      f.MerchantPassword +
      "" +
      "VBank3DPay2014",
  );
}

/** Pull `<Tag>value</Tag>` pairs out of a flat bank XML reply. */
export function parseFlatXml(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /<([A-Za-z_][\w.-]*)>([^<]*)<\/\1>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (!(m[1] in out)) {
      out[m[1]] = m[2]
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&");
    }
  }
  return out;
}

/** Minimal HTTP seam so PayFlex calls can be faked in tests. */
export type FormPoster = (
  url: string,
  form: Record<string, string>,
) => Promise<string>;

export const defaultFormPoster: FormPoster = async (url, form) => {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "text/xml",
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  return res.text();
};

/**
 * Register a VakıfBank common-payment transaction. Returns the bank page
 * the diner should open.
 */
export async function payflexRegister(
  cred: BankPosCredentials,
  args: { orderId: string; amount: string; okUrl: string; failUrl: string },
  post: FormPoster = defaultFormPoster,
): Promise<{ redirectUrl: string; paymentToken: string }> {
  const form: Record<string, string> = {
    HostMerchantId: cred.merchantId,
    MerchantPassword: cred.provisionPassword ?? "",
    HostTerminalId: cred.terminalId ?? "",
    TransactionType: "Sale",
    AmountCode: "949",
    Amount: args.amount,
    OrderID: args.orderId,
    IsSecure: "true",
    AllowNotEnrolledCard: "false",
    SuccessUrl: args.okUrl,
    FailUrl: args.failUrl,
    RequestLanguage: "tr-TR",
    Extract: "",
    CustomItems: "",
  };
  form.HashedData = payflexRegisterHash({
    HostMerchantId: form.HostMerchantId,
    AmountCode: form.AmountCode,
    Amount: form.Amount,
    MerchantPassword: form.MerchantPassword,
  });
  const reply = parseFlatXml(
    await post(`${gateUrlFor(cred)}/RegisterTransaction`, form),
  );
  if (!reply.PaymentToken || !reply.CommonPaymentUrl) {
    throw new Error(
      `VakıfBank ödeme kaydı reddedildi: ${reply.ErrorCode ?? ""} ${reply.ResponseMessage ?? ""}`.trim(),
    );
  }
  const url = new URL(reply.CommonPaymentUrl);
  if (url.protocol !== "https:")
    throw new Error("VakıfBank adresi https değil");
  url.searchParams.set("Ptkn", reply.PaymentToken);
  return { redirectUrl: url.toString(), paymentToken: reply.PaymentToken };
}

// ── form building ────────────────────────────────────────────────────

export interface BankFormArgs {
  orderId: string;
  /** TRY amount, e.g. "125.50". */
  amount: string;
  okUrl: string;
  failUrl: string;
  customerIp: string;
  /** Random string, replay guard. */
  rnd: string;
  now?: Date;
}

export interface BankForm {
  action: string;
  fields: Record<string, string>;
}

/** amount "125.50" → "12550" (kuruş), exact, without float maths. */
export function toKurus(amount: string): string {
  const [whole, frac = ""] = amount.split(".");
  return `${whole}${(frac + "00").slice(0, 2)}`.replace(/^0+(?=\d)/, "");
}

/** "2026-12-18T13:00:00.000" in Turkey time (UTC+3, no DST). */
function turkeyTimestamp(now: Date): string {
  return new Date(now.getTime() + 3 * 3600_000)
    .toISOString()
    .replace(/Z$/, "")
    .replace(/\.\d{3}$/, ".000");
}

export function buildBankForm(
  cred: BankPosCredentials,
  args: BankFormArgs,
): BankForm {
  const bank = findBank(cred.bank);
  if (!bank) throw new Error(`unknown bank ${cred.bank}`);
  const action = gateUrlFor(cred);

  switch (bank.platform) {
    case "nestpay": {
      const fields: Record<string, string> = {
        clientid: cred.merchantId,
        storetype: "3d_pay_hosting",
        TranType: "Auth",
        amount: args.amount,
        currency: "949",
        oid: args.orderId,
        okUrl: args.okUrl,
        failUrl: args.failUrl,
        lang: "tr",
        rnd: args.rnd,
        taksit: "",
        hashAlgorithm: "ver3",
      };
      fields.hash = nestpayHash(fields, cred.storeKey);
      return { action, fields };
    }
    case "garanti": {
      const fields: Record<string, string> = {
        mode: cred.testMode ? "TEST" : "PROD",
        apiversion: "512",
        secure3dsecuritylevel: "3D_OOS_PAY",
        terminalprovuserid: "PROVAUT",
        terminaluserid: "PROVAUT",
        terminalmerchantid: cred.merchantId,
        terminalid: cred.terminalId ?? "",
        orderid: args.orderId,
        successurl: args.okUrl,
        errorurl: args.failUrl,
        customeremailaddress: `${args.orderId.toLowerCase()}@noreply.invalid`,
        customeripaddress: args.customerIp,
        companyname: "HummyTummy",
        lang: "tr",
        txntimestamp: (args.now ?? new Date())
          .toISOString()
          .replace(/\.\d{3}Z$/, "Z"),
        refreshtime: "1",
        txnamount: toKurus(args.amount),
        txntype: "sales",
        txncurrencycode: "949",
        txninstallmentcount: "",
      };
      fields.secure3dhash = garantiRequestHash(
        fields as any,
        cred.storeKey,
        cred.provisionPassword ?? "",
      );
      return { action, fields };
    }
    case "interpos": {
      const fields: Record<string, string> = {
        ShopCode: cred.merchantId,
        TxnType: "Auth",
        SecureType: "3DHost",
        PurchAmount: args.amount,
        OrderId: args.orderId,
        OkUrl: args.okUrl,
        FailUrl: args.failUrl,
        Rnd: args.rnd,
        Lang: "tr",
        Currency: "949",
        InstallmentCount: "",
      };
      fields.Hash = interposRequestHash(fields, cred.storeKey);
      return { action, fields };
    }
    case "payfor": {
      const fields: Record<string, string> = {
        MbrId: "5",
        MerchantID: cred.merchantId,
        UserCode: cred.userCode ?? "",
        OrderId: args.orderId,
        Lang: "TR",
        SecureType: "3DHost",
        TxnType: "Auth",
        PurchAmount: args.amount,
        InstallmentCount: "0",
        Currency: "949",
        OkUrl: args.okUrl,
        FailUrl: args.failUrl,
        Rnd: args.rnd,
      };
      fields.Hash = payforRequestHash(fields, cred.storeKey);
      return { action, fields };
    }
    case "akbankpos": {
      const fields: Record<string, string> = {
        paymentModel: "3D_PAY_HOSTING",
        txnCode: "3000",
        merchantSafeId: cred.merchantId,
        terminalSafeId: cred.terminalId ?? "",
        orderId: args.orderId,
        lang: "TR",
        amount: args.amount,
        currencyCode: "949",
        installCount: "1",
        okUrl: args.okUrl,
        failUrl: args.failUrl,
        randomNumber: randomBytes(64).toString("hex").toUpperCase(),
        requestDateTime: turkeyTimestamp(args.now ?? new Date()),
      };
      fields.hash = akbankRequestHash(fields, cred.storeKey);
      return { action, fields };
    }
    case "payflexcp":
      throw new Error("VakıfBank uses payflexRegister, not a form");
  }
}

// ── result parsing ───────────────────────────────────────────────────

export interface BankResult {
  /** The reply checked out with the restaurant's keys. */
  signatureOk: boolean;
  status: "success" | "failed";
  orderId: string;
  /**
   * Amount the bank reports, normalised to "125.50", ONLY when the bank
   * signed it. null when unsigned: then the amount is still locked by our
   * own signed request.
   */
  amount: string | null;
  errorMessage: string | null;
}

function normAmount(v: string | undefined, kurus: boolean): string | null {
  if (v === undefined || v === null || v === "") return null;
  const s = String(v).replace(",", ".");
  if (kurus) {
    if (!/^\d+$/.test(s)) return null;
    const padded = s.padStart(3, "0");
    return `${padded.slice(0, -2).replace(/^0+(?=\d)/, "")}.${padded.slice(-2)}`;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n.toFixed(2) : null;
}

function stringFields(body: Record<string, unknown>): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(body ?? {})) {
    if (typeof v === "string") fields[k] = v;
  }
  return fields;
}

const FAILED_SIG: BankResult = {
  signatureOk: false,
  status: "failed",
  orderId: "",
  amount: null,
  errorMessage: null,
};

/** Read and verify what the bank posted back (form platforms). */
export function parseBankResult(
  cred: BankPosCredentials,
  body: Record<string, unknown>,
): BankResult {
  const bank = findBank(cred.bank);
  const f = stringFields(body);

  switch (bank?.platform) {
    case "garanti": {
      const signed = verifyNamedParams(
        f,
        "hashparams",
        ":",
        String(f.hash ?? "").toUpperCase(),
        (p) => sha512(p, "hex").toUpperCase(),
        cred.storeKey,
      );
      // Only signed values may decide anything.
      const oidKey = signed?.has("oid") ? "oid" : "orderid";
      if (!signed || !signed.has("procreturncode") || !signed.has(oidKey)) {
        return FAILED_SIG;
      }
      const ok = f.procreturncode === "00";
      return {
        signatureOk: true,
        status: ok ? "success" : "failed",
        orderId: f[oidKey] ?? "",
        amount: signed.has("txnamount") ? normAmount(f.txnamount, true) : null,
        errorMessage: ok
          ? null
          : f.errmsg || f.mderrormessage || f.response || null,
      };
    }
    case "interpos": {
      const signed = verifyNamedParams(
        f,
        "HASHPARAMS",
        ":",
        String(f.HASH ?? ""),
        sha1b64,
        cred.storeKey,
      );
      if (!signed || !signed.has("ProcReturnCode") || !signed.has("OrderId")) {
        return FAILED_SIG;
      }
      const ok = f.ProcReturnCode === "00";
      return {
        signatureOk: true,
        status: ok ? "success" : "failed",
        orderId: f.OrderId ?? "",
        amount: signed.has("PurchAmount")
          ? normAmount(f.PurchAmount, false)
          : null,
        errorMessage: ok ? null : f.ErrorMessage || f.ErrMsg || null,
      };
    }
    case "akbankpos": {
      const signed = verifyNamedParams(
        f,
        "hashParams",
        "+",
        String(f.hash ?? ""),
        (p) => hmac512b64(p, cred.storeKey),
        null,
      );
      if (!signed || !signed.has("responseCode") || !signed.has("orderId")) {
        return FAILED_SIG;
      }
      const ok = f.responseCode === "VPS-0000";
      return {
        signatureOk: true,
        status: ok ? "success" : "failed",
        orderId: f.orderId ?? "",
        amount: signed.has("amount") ? normAmount(f.amount, false) : null,
        errorMessage: ok ? null : f.responseMessage || f.hostMessage || null,
      };
    }
    case "payfor": {
      const given = f.ResponseHash ?? "";
      const signatureOk =
        Boolean(given) && safeEqual(payforResponseHash(f, cred), given);
      if (!signatureOk) return FAILED_SIG;
      const ok = f.ProcReturnCode === "00";
      return {
        signatureOk: true,
        status: ok ? "success" : "failed",
        orderId: f.OrderId ?? "",
        amount: null,
        errorMessage: ok ? null : f.ErrMsg || f.ErrorMessage || null,
      };
    }
    case "nestpay": {
      const given = f.HASH ?? f.hash ?? "";
      const signatureOk =
        Boolean(given) && safeEqual(nestpayHash(f, cred.storeKey), given);
      if (!signatureOk) return FAILED_SIG;
      const ok = f.ProcReturnCode === "00" && f.Response === "Approved";
      return {
        signatureOk: true,
        status: ok ? "success" : "failed",
        orderId: f.oid ?? f.ReturnOid ?? "",
        amount: normAmount(f.amount, false),
        errorMessage: ok
          ? null
          : f.ErrMsg || f.mdErrorMsg || f.Response || null,
      };
    }
    default:
      return FAILED_SIG;
  }
}

/**
 * VakıfBank: the browser return proves nothing, so ask the bank
 * server-to-server with the restaurant's own password.
 */
export async function payflexQueryResult(
  cred: BankPosCredentials,
  input: Record<string, unknown>,
  post: FormPoster = defaultFormPoster,
): Promise<BankResult> {
  const f = stringFields(input);
  if (!f.TransactionId || !f.PaymentToken) {
    return {
      signatureOk: true,
      status: "failed",
      orderId: "",
      amount: null,
      errorMessage: f.Message || f.ErrorMessage || "vakifbank_no_transaction",
    };
  }
  const reply = parseFlatXml(
    await post(`${gateUrlFor(cred)}/VposTransaction`, {
      HostMerchantId: cred.merchantId,
      Password: cred.provisionPassword ?? "",
      TransactionId: f.TransactionId,
      PaymentToken: f.PaymentToken,
    }),
  );
  const rc = reply.Rc ?? reply.ResultCode ?? "";
  const ok = rc === "0000";
  return {
    // A reply that came from the bank's own API is authentic by transport.
    signatureOk: true,
    status: ok ? "success" : "failed",
    orderId: reply.OrderID ?? reply.OrderId ?? "",
    amount: normAmount(reply.Amount, false),
    errorMessage: ok ? null : reply.Message || reply.ResponseMessage || rc,
  };
}

function escapeHtml(v: string) {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** A page that posts the signed form to the bank at once. */
export function renderAutoPostPage(form: BankForm, nonce: string): string {
  const inputs = Object.entries(form.fields)
    .map(
      ([k, v]) =>
        `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`,
    )
    .join("\n");
  return `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Bankanın ödeme sayfasına yönlendiriliyorsunuz</title>
<style>body{font-family:system-ui,sans-serif;display:flex;min-height:90vh;align-items:center;justify-content:center;color:#334155}button{margin-top:16px;padding:12px 20px;border:0;border-radius:10px;background:#4f46e5;color:#fff;font-size:16px}</style>
</head><body>
<form id="f" method="POST" action="${escapeHtml(form.action)}" style="text-align:center">
<p>Bankanın güvenli ödeme sayfasına yönlendiriliyorsunuz…</p>
${inputs}
<button type="submit">Devam et</button>
</form>
<script nonce="${nonce}">document.getElementById("f").submit();</script>
</body></html>`;
}
