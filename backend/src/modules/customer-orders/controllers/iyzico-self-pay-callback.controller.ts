import {
  All,
  Controller,
  Logger,
  Param,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { Public } from "../../auth/decorators/public.decorator";
import { PrismaService } from "../../../prisma/prisma.service";
import { MerchantGatewayService } from "../../merchant-gateway/merchant-gateway.service";
import { IyzicoClient } from "../../merchant-gateway/iyzico.client";
import { CustomerSelfPayService } from "../services/customer-self-pay.service";

/**
 * iyzico Checkout Form callback for QR self-pay on the RESTAURANT's own
 * iyzico account. iyzico posts `token` here from the diner's browser after
 * 3-D Secure. The post itself proves nothing, so the outcome is always read
 * back from iyzico (checkoutform retrieve) with the restaurant's own keys,
 * and the result must name the same basket (our merchantOid) and token
 * we stored when the intent was created. Then the diner is sent back to
 * the restaurant's payment-result page.
 */
@Controller("webhooks/iyzico")
export class IyzicoSelfPayCallbackController {
  private readonly logger = new Logger(IyzicoSelfPayCallbackController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: MerchantGatewayService,
    private readonly iyzico: IyzicoClient,
    private readonly selfPay: CustomerSelfPayService,
    private readonly config: ConfigService,
  ) {}

  @All("self-pay/:tenantId")
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async callback(
    @Param("tenantId") tenantId: string,
    @Query("oid") oid: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const fallback = `${(
      this.config.get<string>("FRONTEND_URL") ?? "http://localhost:5173"
    ).replace(/\/+$/, "")}/payment-result`;
    const merchantOid = typeof oid === "string" ? oid : "";
    const token = String(
      (req.body as Record<string, unknown> | undefined)?.token ??
        (req.query as Record<string, unknown>)?.token ??
        "",
    );

    const intent =
      /^SP[A-Za-z0-9]{1,62}$/.test(merchantOid) &&
      /^[0-9a-f-]{36}$/i.test(tenantId)
        ? await this.prisma.pendingSelfPayment.findUnique({
            where: { merchantOid },
          })
        : null;
    if (
      !intent ||
      intent.tenantId !== tenantId ||
      intent.gateway !== "iyzico"
    ) {
      return res.redirect(303, `${fallback}?status=failed`);
    }
    const okUrl = intent.returnUrl || `${fallback}?oid=${merchantOid}`;
    const failUrl = `${okUrl}${okUrl.includes("?") ? "&" : "?"}status=failed`;

    if (!token || token !== intent.paytrToken) {
      this.logger.warn(
        `iyzico callback token mismatch tenant=${tenantId} oid=${merchantOid}`,
      );
      return res.redirect(303, failUrl);
    }

    const cfg = await this.gateway.load(tenantId);
    if (!cfg || cfg.provider !== "iyzico") {
      this.logger.error(
        `iyzico callback tenant=${tenantId} oid=${merchantOid} but no iyzico account is connected — left for recovery`,
      );
      return res.redirect(303, okUrl);
    }

    const result = await this.iyzico.retrieveCheckout(cfg, token, merchantOid);
    if (result.basketId && result.basketId !== merchantOid) {
      this.logger.error(
        `iyzico callback basket mismatch tenant=${tenantId} oid=${merchantOid} basket=${result.basketId}`,
      );
      return res.redirect(303, failUrl);
    }
    try {
      if (result.status === "success") {
        await this.selfPay.handleWebhookSuccess(merchantOid, "card");
        return res.redirect(303, okUrl);
      }
      if (result.status === "failed") {
        await this.selfPay.handleWebhookFailure(
          merchantOid,
          result.errorMessage ?? "iyzico_failed",
        );
        return res.redirect(303, failUrl);
      }
    } catch (err) {
      this.logger.error(
        `iyzico self-pay settlement raised oid=${merchantOid}: ${(err as Error).message}`,
      );
    }
    // pending / unknown: the hourly recovery cron re-asks iyzico. The
    // result page keeps polling the intent's status meanwhile.
    return res.redirect(303, okUrl);
  }
}
