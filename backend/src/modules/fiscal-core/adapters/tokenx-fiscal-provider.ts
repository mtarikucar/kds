import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { FiscalProviderRegistry } from "../fiscal-provider.registry";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  FiscalCapability,
  FiscalDeviceStatus,
  FiscalPaymentLine,
  FiscalProvider,
  FiscalReceiptRequest,
  FiscalReceiptResult,
  ZReport,
} from "../fiscal-provider.interface";

/**
 * Token ÖKC via **TokenX Connect Cloud** (Token Finansal Teknolojiler).
 *
 * Unlike the GMP-3 adapters this needs no local bridge or cable: the POS
 * pushes the bill as an "instant basket" to Token's cloud, the ÖKC pops it
 * on screen, the cashier confirms and the device prints the fiş. Token then
 * calls our callback (`/v1/fiscal/tokenx/callback`) with BASKET_COMPLETED,
 * which flips the queued FiscalReceipt to issued (fiş no / Z no) or failed.
 *
 * Wire format (TokenX Postman collection "TokenX Documentation"):
 *  - POST {AUTH}/v1/auth/token, HTTP Basic client-id:client-secret
 *    → { result: { accessToken, expiresIn (s), tokenType: "Bearer" } }
 *  - POST {BASKET}/v1/instant-basket, header terminal-id
 *    body { basketID (uuid), checkNumber, items[{ name, price (kuruş per
 *    unit), sectionNo, taxPercent (rate × 100), quantity (units × 1000) }],
 *    paymentItems[{ amount (kuruş), type, description }], adjust? }
 *  - DELETE {BASKET}/v1/basket/:basketID (open basket only)
 *  - GET {BASKET}/v1/terminal/:terminalId
 *  - POST {CLIENT_SETTINGS}/v1/client-settings { callbackUrl, callbackAuthHeader }
 *
 * Credentials are the integrator's (HummyTummy's), issued by Token:
 * TOKENX_CLIENT_ID / TOKENX_CLIENT_SECRET plus the three base URLs. The
 * restaurant only registers its terminal id (the AV…/AT… id in the ÖKC's
 * QR code, "merchantId_branchId_terminalId"). Without credentials the
 * provider fails closed: every issue returns `failed` with a clear reason.
 */
export const TOKENX_PROVIDER_ID = "fiscal_tokenx";

/** TokenX payment type codes (documentType 0 sale). */
const PAYMENT_TYPE: Record<FiscalPaymentLine["method"], number> = {
  cash: 1,
  card: 3,
  ticket: 7, // meal card
  voucher: 7,
  qr: 13, // mobile payment
};

interface TokenxConfig {
  authUrl?: string;
  basketUrl?: string;
  clientSettingsUrl?: string;
  clientId?: string;
  clientSecret?: string;
  callbackSecret?: string;
  backendUrl?: string;
}

interface TokenxResponse<T = unknown> {
  status: number;
  description?: string;
  result?: T;
}

@Injectable()
export class TokenxFiscalProvider implements FiscalProvider, OnModuleInit {
  readonly id = TOKENX_PROVIDER_ID;
  readonly capabilities: FiscalCapability[] = ["receipt", "cancel"];
  private readonly logger = new Logger(TokenxFiscalProvider.name);
  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly registry: FiscalProviderRegistry,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
    // Tell Token where to send results. Idempotent; best-effort at boot.
    if (this.configured()) {
      void this.ensureClientSettings().catch((e) =>
        this.logger.warn(`TokenX client settings not set: ${e?.message ?? e}`),
      );
    }
  }

  private cfg(): TokenxConfig {
    const g = (k: string) => this.config.get<string>(k) || undefined;
    return {
      authUrl: g("TOKENX_AUTH_URL"),
      basketUrl: g("TOKENX_BASKET_URL"),
      clientSettingsUrl: g("TOKENX_CLIENT_SETTINGS_URL"),
      clientId: g("TOKENX_CLIENT_ID"),
      clientSecret: g("TOKENX_CLIENT_SECRET"),
      callbackSecret: g("TOKENX_CALLBACK_SECRET"),
      backendUrl: g("BACKEND_URL"),
    };
  }

  configured(): boolean {
    const c = this.cfg();
    return Boolean(c.authUrl && c.basketUrl && c.clientId && c.clientSecret);
  }

  /** Shared secret Token sends back in the callback's Authorization header. */
  callbackAuthHeader(): string | null {
    const s = this.cfg().callbackSecret;
    return s ? `Bearer ${s}` : null;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) {
      return this.token.value;
    }
    const c = this.cfg();
    const basic = Buffer.from(`${c.clientId}:${c.clientSecret}`).toString(
      "base64",
    );
    const res = await fetch(`${trim(c.authUrl!)}/v1/auth/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as TokenxResponse<{
      accessToken: string;
      expiresIn: number;
    }>;
    if (!res.ok || !body.result?.accessToken) {
      throw new Error(
        `TokenX auth failed (${res.status}): ${body.description ?? "no token"}`,
      );
    }
    this.token = {
      value: body.result.accessToken,
      expiresAt: Date.now() + (body.result.expiresIn ?? 900) * 1000,
    };
    return this.token.value;
  }

  private async call<T>(
    method: string,
    url: string,
    headers: Record<string, string> = {},
    body?: unknown,
  ): Promise<{ http: number; body: TokenxResponse<T> }> {
    const token = await this.accessToken();
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const parsed = (await res.json().catch(() => ({
      status: -1,
      description: `HTTP ${res.status}`,
    }))) as TokenxResponse<T>;
    return { http: res.status, body: parsed };
  }

  async ensureClientSettings(): Promise<void> {
    const c = this.cfg();
    const auth = this.callbackAuthHeader();
    if (!c.clientSettingsUrl || !c.backendUrl || !auth) {
      throw new Error(
        "TOKENX_CLIENT_SETTINGS_URL, BACKEND_URL and TOKENX_CALLBACK_SECRET are needed for the result callback",
      );
    }
    const { body } = await this.call(
      "POST",
      `${trim(c.clientSettingsUrl)}/v1/client-settings`,
      {},
      {
        callbackUrl: `${trim(c.backendUrl)}/api/v1/fiscal/tokenx/callback`,
        callbackAuthHeader: auth,
      },
    );
    if (body.status !== 0) {
      throw new Error(body.description ?? `status ${body.status}`);
    }
  }

  /** The basket Token receives for one receipt. Exported for tests. */
  static buildBasket(
    basketID: string,
    req: FiscalReceiptRequest,
    sectionMap: Record<string, number> = {},
  ) {
    const items = req.lines.map((l) => ({
      name: l.name.slice(0, 40),
      price: Math.round(l.unitPriceCents),
      sectionNo: sectionMap[String(l.vatRate)] ?? 1,
      taxPercent: Math.round(l.vatRate * 100),
      quantity: Math.round(l.qty * 1000),
    }));
    const discount = req.lines.reduce((a, l) => a + (l.discountCents ?? 0), 0);
    const paymentItems = req.payments
      .filter((p) => p.amountCents > 0)
      .map((p) => ({
        amount: p.amountCents,
        type: PAYMENT_TYPE[p.method] ?? 1,
        description: p.brand ?? p.method,
      }));
    return {
      basketID,
      checkNumber: Number.parseInt(
        basketID.replace(/\D/g, "").slice(-6) || "1",
        10,
      ),
      ...(req.orderId ? { note: `HT ${req.orderId.slice(0, 8)}` } : {}),
      items,
      ...(paymentItems.length ? { paymentItems } : {}),
      ...(discount > 0
        ? {
            adjust: {
              description: "İndirim",
              discountOrSurcharge: 0,
              type: 0,
              value: discount,
            },
          }
        : {}),
    };
  }

  private async device(fiscalDeviceId: string) {
    const d = await this.prisma.fiscalDeviceRecord.findFirst({
      where: { id: fiscalDeviceId, providerId: this.id },
      select: { serial: true, config: true },
    });
    if (!d) throw new Error("TokenX device not found");
    const cfg = (d.config ?? {}) as { sectionMap?: Record<string, number> };
    return { terminalId: d.serial, sectionMap: cfg.sectionMap ?? {} };
  }

  async issueReceipt(req: FiscalReceiptRequest): Promise<FiscalReceiptResult> {
    const basketID = req.fiscalReceiptId;
    if (!basketID) {
      return this.fail("", "TokenX needs the fiscal receipt id as basket id");
    }
    if (!this.configured()) {
      return this.fail(
        basketID,
        "TokenX credentials are not configured (TOKENX_CLIENT_ID/SECRET)",
      );
    }
    try {
      const { terminalId, sectionMap } = await this.device(req.fiscalDeviceId);
      const basket = TokenxFiscalProvider.buildBasket(
        basketID,
        req,
        sectionMap,
      );
      const { body } = await this.call(
        "POST",
        `${trim(this.cfg().basketUrl!)}/v1/instant-basket`,
        { "terminal-id": terminalId },
        basket,
      );
      // 0 = created; 1007 = same basketID already sent (a retry) → still
      // waiting on the device, not a failure.
      if (body.status === 0 || body.status === 1007) {
        return {
          providerId: this.id,
          receiptId: basketID,
          status: "queued",
          raw: { terminalId, tokenxStatus: body.status },
        };
      }
      return this.fail(
        basketID,
        `TokenX ${body.status}: ${body.description ?? "rejected"}`,
      );
    } catch (e: any) {
      return this.fail(basketID, e?.message ?? String(e));
    }
  }

  private fail(receiptId: string, error: string): FiscalReceiptResult {
    return { providerId: this.id, receiptId, status: "failed", error };
  }

  /** Withdraw a basket the device has not printed yet. */
  async cancelReceipt(receiptId: string): Promise<void> {
    const { body } = await this.call(
      "DELETE",
      `${trim(this.cfg().basketUrl!)}/v1/basket/${encodeURIComponent(receiptId)}`,
    );
    if (body.status !== 0) {
      throw new Error(
        `TokenX could not withdraw the basket (${body.status}): ${body.description ?? ""}. A printed fiş is voided on the ÖKC itself.`,
      );
    }
  }

  async reprintReceipt(): Promise<void> {
    throw new Error("Reprint a Token fiş from the ÖKC menu.");
  }

  async status(fiscalDeviceId: string): Promise<FiscalDeviceStatus> {
    if (!this.configured()) {
      return {
        providerId: this.id,
        fiscalDeviceId,
        status: "error",
        details: { reason: "not_configured" },
      };
    }
    const { terminalId } = await this.device(fiscalDeviceId);
    const { body } = await this.call(
      "GET",
      `${trim(this.cfg().basketUrl!)}/v1/terminal/${encodeURIComponent(terminalId)}`,
      { "terminal-id": terminalId },
    );
    return {
      providerId: this.id,
      fiscalDeviceId,
      status: body.status === 0 ? "online" : "error",
      details: { tokenxStatus: body.status, description: body.description },
    };
  }

  async zReport(): Promise<ZReport> {
    throw new Error("Take the Z report on the Token ÖKC.");
  }

  async closeDay(): Promise<ZReport> {
    throw new Error("Take the Z report on the Token ÖKC.");
  }

  async healthCheck() {
    return { ok: this.configured(), details: { mode: "tokenx_cloud" } };
  }
}

function trim(url: string): string {
  return url.replace(/\/+$/, "");
}
