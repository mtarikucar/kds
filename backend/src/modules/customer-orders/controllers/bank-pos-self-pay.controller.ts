import {
  All,
  Controller,
  Get,
  Logger,
  Param,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { randomBytes } from "crypto";
import type { Request, Response } from "express";
import { Public } from "../../auth/decorators/public.decorator";
import { PrismaService } from "../../../prisma/prisma.service";
import { MerchantGatewayService } from "../../merchant-gateway/merchant-gateway.service";
import {
  buildBankForm,
  findBank,
  parseBankResult,
  payflexQueryResult,
  payflexRegister,
  renderAutoPostPage,
} from "../../merchant-gateway/bank-pos";
import { CustomerSelfPayService } from "../services/customer-self-pay.service";

const OID_RE = /^SP[A-Za-z0-9]{1,62}$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * QR self-pay through the RESTAURANT's own bank virtual POS (see
 * merchant-gateway/bank-pos.ts for the banks). Two legs:
 *
 *  1. GET  .../start  — the diner's browser lands here from the pay button;
 *     we answer with a page that auto-posts a form signed with the
 *     restaurant's store key to the bank's hosted 3-D payment page.
 *     VakıfBank instead: we register the payment server-to-server and
 *     redirect the diner to the bank's page.
 *  2. Callback — the bank sends the diner's browser back here with the
 *     result. Form banks sign it with the store key; for VakıfBank we ask
 *     the bank's API what happened. The order id (and amount, where the
 *     bank reports it) must match the intent before anything is settled.
 */
@Controller("webhooks/bank-pos")
export class BankPosSelfPayController {
  private readonly logger = new Logger(BankPosSelfPayController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: MerchantGatewayService,
    private readonly selfPay: CustomerSelfPayService,
    private readonly config: ConfigService,
  ) {}

  private fallbackUrl() {
    return `${(
      this.config.get<string>("FRONTEND_URL") ?? "http://localhost:5173"
    ).replace(/\/+$/, "")}/payment-result`;
  }

  private async findIntent(tenantId: string, oid: string | undefined) {
    const merchantOid = typeof oid === "string" ? oid : "";
    if (!OID_RE.test(merchantOid) || !UUID_RE.test(tenantId)) return null;
    const intent = await this.prisma.pendingSelfPayment.findUnique({
      where: { merchantOid },
    });
    if (!intent || intent.tenantId !== tenantId || intent.gateway !== "bank") {
      return null;
    }
    return intent;
  }

  @Get("self-pay/:tenantId/start")
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async start(
    @Param("tenantId") tenantId: string,
    @Query("oid") oid: string | undefined,
    @Query("t") token: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const fallback = this.fallbackUrl();
    const intent = await this.findIntent(tenantId, oid);
    if (!intent) return res.redirect(303, `${fallback}?status=failed`);
    const okUrl = intent.returnUrl || `${fallback}?oid=${intent.merchantOid}`;
    const failUrl = `${okUrl}${okUrl.includes("?") ? "&" : "?"}status=failed`;

    if (
      typeof token !== "string" ||
      !intent.paytrToken ||
      token !== intent.paytrToken
    ) {
      return res.redirect(303, failUrl);
    }
    if (intent.status !== "PENDING" || intent.expiresAt < new Date()) {
      // Paid already, or too late: let the result page show the real state.
      return res.redirect(303, okUrl);
    }

    const cfg = await this.gateway.load(tenantId);
    if (!cfg || cfg.provider !== "bank") {
      return res.redirect(303, failUrl);
    }

    const callback = this.gateway.bankCallbackUrl(tenantId, intent.merchantOid);
    res.setHeader("Cache-Control", "no-store");
    if (findBank(cfg.bank)?.platform === "payflexcp") {
      try {
        const { redirectUrl } = await payflexRegister(cfg, {
          orderId: intent.merchantOid,
          amount: intent.amount.toFixed(2),
          okUrl: callback,
          failUrl: callback,
        });
        return res.redirect(303, redirectUrl);
      } catch (err) {
        this.logger.error(
          `bank-pos payflex register failed tenant=${tenantId} oid=${intent.merchantOid}: ${(err as Error).message}`,
        );
        return res.redirect(303, failUrl);
      }
    }
    const form = buildBankForm(cfg, {
      orderId: intent.merchantOid,
      amount: intent.amount.toFixed(2),
      okUrl: callback,
      failUrl: callback,
      customerIp: (req.ip || "127.0.0.1").replace(/^::ffff:/, ""),
      rnd: randomBytes(10).toString("hex"),
    });

    const nonce = randomBytes(16).toString("base64");
    res.setHeader(
      "Content-Security-Policy",
      `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; form-action https:; base-uri 'none'; frame-ancestors 'none'`,
    );
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(renderAutoPostPage(form, nonce));
  }

  // Most banks POST the result; some (VakıfBank) may send it in the query.
  @All("self-pay/:tenantId")
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async callback(
    @Param("tenantId") tenantId: string,
    @Query("oid") oid: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const fallback = this.fallbackUrl();
    const intent = await this.findIntent(tenantId, oid);
    if (!intent) return res.redirect(303, `${fallback}?status=failed`);
    const merchantOid = intent.merchantOid;
    const okUrl = intent.returnUrl || `${fallback}?oid=${merchantOid}`;
    const failUrl = `${okUrl}${okUrl.includes("?") ? "&" : "?"}status=failed`;

    const cfg = await this.gateway.load(tenantId);
    if (!cfg || cfg.provider !== "bank") {
      this.logger.error(
        `bank-pos callback tenant=${tenantId} oid=${merchantOid} but no bank POS is connected`,
      );
      return res.redirect(303, okUrl);
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const isPayflex = findBank(cfg.bank)?.platform === "payflexcp";
    let result;
    try {
      result = isPayflex
        ? // VakıfBank may return the ids in the query; they are only
          // used to ask the bank, never trusted on their own.
          await payflexQueryResult(cfg, {
            ...((req.query ?? {}) as Record<string, unknown>),
            ...body,
          })
        : parseBankResult(cfg, body);
    } catch (err) {
      // Could not ask the bank: leave the intent open, staff checks the panel.
      this.logger.error(
        `bank-pos result query failed tenant=${tenantId} oid=${merchantOid}: ${(err as Error).message}`,
      );
      return res.redirect(303, okUrl);
    }
    if (!result.signatureOk) {
      this.logger.warn(
        `bank-pos callback bad signature tenant=${tenantId} oid=${merchantOid}`,
      );
      return res.redirect(303, failUrl);
    }
    if (result.orderId !== merchantOid) {
      this.logger.error(
        `bank-pos callback order mismatch tenant=${tenantId} oid=${merchantOid} got=${result.orderId}`,
      );
      return res.redirect(303, failUrl);
    }

    try {
      if (result.status === "success") {
        // An amount the bank did not sign is null; ours was locked by the
        // signed request. A signed amount must match exactly.
        if (
          result.amount !== null &&
          result.amount !== intent.amount.toFixed(2)
        ) {
          // Signed by the bank but not what we asked for: never settle it
          // silently. Staff reconciles it in the bank panel.
          this.logger.error(
            `bank-pos callback amount mismatch tenant=${tenantId} oid=${merchantOid} expected=${intent.amount.toFixed(2)} got=${result.amount}`,
          );
          await this.selfPay.handleWebhookFailure(
            merchantOid,
            "bank_amount_mismatch",
          );
          return res.redirect(303, failUrl);
        }
        await this.selfPay.handleWebhookSuccess(merchantOid, "card");
        return res.redirect(303, okUrl);
      }
      await this.selfPay.handleWebhookFailure(
        merchantOid,
        (result.errorMessage ?? "bank_declined").slice(0, 190),
      );
    } catch (err) {
      this.logger.error(
        `bank-pos self-pay settlement raised oid=${merchantOid}: ${(err as Error).message}`,
      );
      return res.redirect(303, okUrl);
    }
    return res.redirect(303, failUrl);
  }
}
