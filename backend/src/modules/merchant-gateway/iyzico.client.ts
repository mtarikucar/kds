import { Injectable, Logger } from "@nestjs/common";
import axios from "axios";
import { createHmac, randomBytes } from "crypto";
import type { IyzicoMerchantConfig } from "./merchant-gateway.constants";

export const IYZICO_LIVE_BASE_URL = "https://api.iyzipay.com";
export const IYZICO_SANDBOX_BASE_URL = "https://sandbox-api.iyzipay.com";

export const IYZICO_CF_INITIALIZE_PATH =
  "/payment/iyzipos/checkoutform/initialize/auth/ecom";
export const IYZICO_CF_RETRIEVE_PATH =
  "/payment/iyzipos/checkoutform/auth/ecom/detail";
export const IYZICO_BIN_CHECK_PATH = "/payment/bin/check";

/**
 * IYZWSv2 (HMAC-SHA256) authorization header, per iyzico's docs:
 * signature = hex(HMAC_SHA256(secretKey, randomKey + uriPath + body)),
 * header   = "IYZWSv2 " + base64("apiKey:..&randomKey:..&signature:..").
 */
export function buildIyzicoAuthHeaders(
  creds: Pick<IyzicoMerchantConfig, "apiKey" | "secretKey">,
  uriPath: string,
  body: string,
  randomKey: string = `${Date.now()}${randomBytes(4).toString("hex")}`,
): Record<string, string> {
  const signature = createHmac("sha256", creds.secretKey)
    .update(randomKey + uriPath + body)
    .digest("hex");
  const auth = `apiKey:${creds.apiKey}&randomKey:${randomKey}&signature:${signature}`;
  return {
    Authorization: `IYZWSv2 ${Buffer.from(auth, "utf8").toString("base64")}`,
    "x-iyzi-rnd": randomKey,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

export interface IyzicoCheckoutInput {
  conversationId: string;
  basketId: string;
  /** "12.34" — must equal the sum of basket item prices. */
  price: string;
  callbackUrl: string;
  buyerIp: string;
  items: Array<{ id: string; name: string; price: string }>;
}

export interface IyzicoCheckoutResult {
  token: string;
  paymentPageUrl: string;
}

export interface IyzicoRetrieveResult {
  status: "success" | "failed" | "pending" | "unknown";
  basketId?: string;
  paidPrice?: string;
  paymentId?: string;
  errorMessage?: string;
  raw: unknown;
}

/** Trim to at most `max` chars and never empty (iyzico rejects ""). */
function safe(value: string, max: number, fallback: string): string {
  const v = (value ?? "").trim().slice(0, max);
  return v || fallback;
}

@Injectable()
export class IyzicoClient {
  private readonly logger = new Logger(IyzicoClient.name);

  baseUrl(cfg: Pick<IyzicoMerchantConfig, "sandbox">): string {
    return cfg.sandbox ? IYZICO_SANDBOX_BASE_URL : IYZICO_LIVE_BASE_URL;
  }

  private async post(
    cfg: IyzicoMerchantConfig,
    path: string,
    payload: Record<string, unknown>,
  ): Promise<any> {
    const body = JSON.stringify(payload);
    const response = await axios.post(`${this.baseUrl(cfg)}${path}`, body, {
      headers: buildIyzicoAuthHeaders(cfg, path, body),
      timeout: 15_000,
      // iyzico answers business errors with 4xx + a JSON body; read it.
      validateStatus: () => true,
    });
    return response.data ?? {};
  }

  /**
   * Start a hosted Checkout Form payment. The diner is redirected to
   * `paymentPageUrl`; iyzico later POSTs `token` to `callbackUrl`.
   * The diner is anonymous, so buyer fields carry neutral placeholders —
   * no personal data of the diner leaves HummyTummy.
   */
  async initializeCheckout(
    cfg: IyzicoMerchantConfig,
    input: IyzicoCheckoutInput,
  ): Promise<IyzicoCheckoutResult> {
    const address = {
      contactName: "Restoran Misafiri",
      city: "Istanbul",
      country: "Turkey",
      address: "Masada odeme",
    };
    const payload = {
      locale: "tr",
      conversationId: input.conversationId,
      price: input.price,
      paidPrice: input.price,
      currency: "TRY",
      basketId: input.basketId,
      paymentGroup: "PRODUCT",
      callbackUrl: input.callbackUrl,
      enabledInstallments: [1],
      buyer: {
        id: input.conversationId,
        name: "Restoran",
        surname: "Misafiri",
        gsmNumber: "+905000000000",
        email: `${input.conversationId.toLowerCase()}@noreply.hummytummy.com`,
        identityNumber: "11111111111",
        registrationAddress: address.address,
        ip: input.buyerIp,
        city: address.city,
        country: address.country,
      },
      shippingAddress: address,
      billingAddress: address,
      basketItems: input.items.map((it, i) => ({
        id: safe(it.id, 60, `item${i + 1}`),
        name: safe(it.name, 100, "Urun"),
        category1: "Yiyecek ve Icecek",
        itemType: "PHYSICAL",
        price: it.price,
      })),
    };
    const body = await this.post(cfg, IYZICO_CF_INITIALIZE_PATH, payload);
    if (body?.status !== "success" || !body?.token || !body?.paymentPageUrl) {
      this.logger.warn(
        `iyzico checkout initialize rejected: ${body?.errorCode ?? ""} ${body?.errorMessage ?? ""}`,
      );
      throw new Error(
        body?.errorMessage || "iyzico ödeme sayfası oluşturulamadı",
      );
    }
    return { token: body.token, paymentPageUrl: body.paymentPageUrl };
  }

  /** Authoritative result of a Checkout Form payment, by its token. */
  async retrieveCheckout(
    cfg: IyzicoMerchantConfig,
    token: string,
    conversationId?: string,
  ): Promise<IyzicoRetrieveResult> {
    let body: any;
    try {
      body = await this.post(cfg, IYZICO_CF_RETRIEVE_PATH, {
        locale: "tr",
        ...(conversationId ? { conversationId } : {}),
        token,
      });
    } catch (err: any) {
      this.logger.warn(`iyzico retrieve HTTP failure: ${err?.message}`);
      return { status: "unknown", raw: err?.message };
    }
    if (body?.status !== "success") {
      return {
        status: "unknown",
        errorMessage: body?.errorMessage,
        raw: body,
      };
    }
    const paymentStatus = String(body.paymentStatus ?? "").toUpperCase();
    // fraudStatus: 1 approved, 0 under review, -1 rejected.
    const fraud = Number(body.fraudStatus ?? 1);
    let status: IyzicoRetrieveResult["status"];
    if (paymentStatus === "SUCCESS" && fraud === 1) status = "success";
    else if (paymentStatus === "SUCCESS" && fraud === 0) status = "pending";
    else if (paymentStatus === "FAILURE" || fraud === -1) status = "failed";
    else if (
      paymentStatus === "INIT_THREEDS" ||
      paymentStatus === "CALLBACK_THREEDS"
    )
      status = "pending";
    else status = "unknown";
    return {
      status,
      basketId: body.basketId,
      paidPrice: body.paidPrice != null ? String(body.paidPrice) : undefined,
      paymentId: body.paymentId,
      errorMessage: body.errorMessage,
      raw: body,
    };
  }

  /** Validate keys with a harmless authenticated call (BIN lookup). */
  async verify(
    cfg: IyzicoMerchantConfig,
  ): Promise<{ ok: boolean; message?: string }> {
    try {
      const body = await this.post(cfg, IYZICO_BIN_CHECK_PATH, {
        locale: "tr",
        binNumber: "554960",
      });
      if (body?.status === "success") return { ok: true };
      return {
        ok: false,
        message: body?.errorMessage || "iyzico anahtarları doğrulanamadı.",
      };
    } catch (err: any) {
      return { ok: false, message: "iyzico'ya şu anda ulaşılamıyor." };
    }
  }
}
