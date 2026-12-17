import { createHash, timingSafeEqual } from "crypto";

/**
 * Bank virtual POS ("banka sanal POS") for QR self-pay.
 *
 * Many restaurants already have a physical POS from their bank and can get
 * a virtual POS from the same bank without a new PayTR/iyzico application.
 * We support the two bank platforms that cover most Turkish banks, both in
 * their HOSTED-PAGE mode, so card data is typed on the bank's own page and
 * never touches HummyTummy (no PCI scope):
 *
 *  - Nestpay (EST / Asseco-Payten) "3D Pay Hosting": İş Bankası, Akbank,
 *    Halkbank, Ziraat, TEB, QNB, Şekerbank.
 *  - Garanti BBVA "3D_OOS_PAY" (ortak ödeme sayfası).
 *
 * Flow: our start page auto-POSTs a signed form to the bank, the diner pays
 * on the bank's page, the bank POSTs the signed result back to our callback.
 * The callback trusts nothing it is not able to verify with the store key.
 */

export type BankPlatform = "nestpay" | "garanti";

export interface BankInfo {
  code: string;
  name: string;
  platform: BankPlatform;
  /** Production 3-D gate (form action). */
  gateUrl: string;
}

const NESTPAY_TEST_GATE = "https://entegrasyon.asseco-see.com.tr/fim/est3Dgate";
const GARANTI_TEST_GATE =
  "https://sanalposprovtest.garantibbva.com.tr/servlet/gt3dengine";

export const BANKS: BankInfo[] = [
  {
    code: "isbank",
    name: "Türkiye İş Bankası",
    platform: "nestpay",
    gateUrl: "https://sanalpos.isbank.com.tr/fim/est3Dgate",
  },
  {
    code: "akbank",
    name: "Akbank",
    platform: "nestpay",
    gateUrl: "https://www.sanalakpos.com/fim/est3Dgate",
  },
  {
    code: "halkbank",
    name: "Halkbank",
    platform: "nestpay",
    gateUrl: "https://sanalpos.halkbank.com.tr/fim/est3dgate",
  },
  {
    code: "ziraat",
    name: "Ziraat Bankası",
    platform: "nestpay",
    gateUrl: "https://sanalpos2.ziraatbank.com.tr/fim/est3Dgate",
  },
  {
    code: "teb",
    name: "TEB",
    platform: "nestpay",
    gateUrl: "https://sanalpos.teb.com.tr/fim/est3Dgate",
  },
  {
    code: "qnb",
    name: "QNB",
    platform: "nestpay",
    gateUrl: "https://www.fbwebpos.com/fim/est3dgate",
  },
  {
    code: "sekerbank",
    name: "Şekerbank",
    platform: "nestpay",
    gateUrl: "https://sanalpos.sekerbank.com.tr/fim/est3Dgate",
  },
  {
    code: "garanti",
    name: "Garanti BBVA",
    platform: "garanti",
    gateUrl: "https://sanalposprov.garanti.com.tr/servlet/gt3dengine",
  },
];

export const BANK_CODES = BANKS.map((b) => b.code);

export function findBank(code: string | undefined | null): BankInfo | null {
  return BANKS.find((b) => b.code === code) ?? null;
}

export interface BankPosCredentials {
  bank: string;
  /** Nestpay: Mağaza No (clientid). Garanti: Üye İşyeri No (terminalmerchantid). */
  merchantId: string;
  /** Garanti only: Terminal No. */
  terminalId?: string;
  /** Garanti only: PROVAUT kullanıcısının şifresi. */
  provisionPassword?: string;
  /** 3D Secure "store key" (Nestpay) / "3D Güvenlik Anahtarı" (Garanti). */
  storeKey: string;
  testMode: boolean;
}

export function gateUrlFor(cred: BankPosCredentials): string {
  const bank = findBank(cred.bank);
  if (!bank) throw new Error(`unknown bank ${cred.bank}`);
  if (cred.testMode) {
    return bank.platform === "garanti" ? GARANTI_TEST_GATE : NESTPAY_TEST_GATE;
  }
  return bank.gateUrl;
}

/** Field shape checks done when the restaurant saves the account. */
export function checkBankCredentials(cred: BankPosCredentials): {
  ok: boolean;
  message?: string;
} {
  const bank = findBank(cred.bank);
  if (!bank) return { ok: false, message: "Banka seçilmedi." };
  if (!/^\d{4,20}$/.test(cred.merchantId)) {
    return {
      ok: false,
      message:
        bank.platform === "garanti"
          ? "Üye İşyeri No yalnızca rakam olmalı."
          : "Mağaza No (Client ID) yalnızca rakam olmalı.",
    };
  }
  if (!cred.storeKey || cred.storeKey.length < 4) {
    return { ok: false, message: "3D Güvenlik Anahtarı (Store Key) gerekli." };
  }
  if (bank.platform === "garanti") {
    if (!cred.terminalId || !/^\d{1,9}$/.test(cred.terminalId)) {
      return { ok: false, message: "Terminal No yalnızca rakam olmalı." };
    }
    if (!cred.provisionPassword) {
      return { ok: false, message: "PROVAUT şifresi gerekli." };
    }
  }
  return { ok: true };
}

function sha512(text: string, encoding: "base64" | "hex") {
  return createHash("sha512").update(text, "utf8").digest(encoding);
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

/** Garanti signs its reply over the fields it names in `hashparams`. */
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

// ── form building + result parsing ───────────────────────────────────

export interface BankFormArgs {
  orderId: string;
  /** TRY amount, e.g. "125.50". */
  amount: string;
  okUrl: string;
  failUrl: string;
  customerIp: string;
  /** Random 20+ char string, Nestpay replay guard. */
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
  const kurus = `${whole}${(frac + "00").slice(0, 2)}`.replace(/^0+(?=\d)/, "");
  return kurus;
}

export function buildBankForm(
  cred: BankPosCredentials,
  args: BankFormArgs,
): BankForm {
  const bank = findBank(cred.bank);
  if (!bank) throw new Error(`unknown bank ${cred.bank}`);
  const action = gateUrlFor(cred);

  if (bank.platform === "nestpay") {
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

export interface BankResult {
  /** The bank's signature checked out with the restaurant's store key. */
  signatureOk: boolean;
  status: "success" | "failed";
  orderId: string;
  /** Amount the bank reports, normalised to "125.50"; null if absent. */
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

/** Read and verify what the bank posted back to the callback. */
export function parseBankResult(
  cred: BankPosCredentials,
  body: Record<string, unknown>,
): BankResult {
  const bank = findBank(cred.bank);
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(body ?? {})) {
    if (typeof v === "string") fields[k] = v;
  }

  if (bank?.platform === "garanti") {
    const expected = garantiResponseHash(fields, cred.storeKey);
    const given = String(fields.hash ?? "").toUpperCase();
    const signatureOk = Boolean(
      expected && given && safeEqual(expected, given),
    );
    const ok = fields.procreturncode === "00";
    return {
      signatureOk,
      status: ok ? "success" : "failed",
      orderId: fields.orderid ?? fields.oid ?? "",
      amount: normAmount(fields.txnamount, true),
      errorMessage: ok
        ? null
        : fields.errmsg || fields.mderrormessage || fields.response || null,
    };
  }

  const given = fields.HASH ?? fields.hash ?? "";
  const expected = nestpayHash(fields, cred.storeKey);
  const signatureOk = Boolean(given) && safeEqual(expected, given);
  const ok = fields.ProcReturnCode === "00" && fields.Response === "Approved";
  return {
    signatureOk,
    status: ok ? "success" : "failed",
    orderId: fields.oid ?? fields.ReturnOid ?? "",
    amount: normAmount(fields.amount, false),
    errorMessage: ok
      ? null
      : fields.ErrMsg || fields.mdErrorMsg || fields.Response || null,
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
