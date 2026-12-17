import {
  All,
  Body,
  ConflictException,
  Controller,
  Get,
  GoneException,
  HttpCode,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsBoolean } from "class-validator";
import type { Request, Response } from "express";
import { Public } from "../../auth/decorators/public.decorator";
import { getClientIp } from "../../../common/utils/ip-detection.util";
import { PaytrAdapter } from "../adapters/paytr.adapter";
import { PaytrSessionService } from "../adapters/paytr-session.service";
import { TenantBillingProfileService } from "../../billing-profile/tenant-billing-profile.service";
import { MerchantGatewayService } from "../../merchant-gateway/merchant-gateway.service";
import type { PaytrMerchantOverride } from "../adapters/paytr.adapter";

export class SubmitPaytrSessionDto {
  @IsBoolean()
  storeCard!: boolean;
}

type SessionRow = NonNullable<
  Awaited<ReturnType<PaytrSessionService["findById"]>>
>;

/**
 * Public endpoints behind the hosted PayTR Direkt API page (`/pay/:id`).
 *
 * The page renders an order summary and a card form whose action is
 * https://www.paytr.com/odeme — card data goes from the browser to PayTR and
 * NEVER reaches these endpoints (nothing here accepts or logs card fields).
 * The session id (uuid v4) is the only credential; endpoints are throttled.
 */
@ApiTags("payments")
@Controller("v1/payments/paytr")
export class PaytrSessionController {
  private readonly logger = new Logger(PaytrSessionController.name);

  constructor(
    private readonly sessions: PaytrSessionService,
    private readonly paytr: PaytrAdapter,
    private readonly billing: TenantBillingProfileService,
    private readonly config: ConfigService,
    private readonly merchantGateway: MerchantGatewayService,
  ) {}

  /**
   * QR self-pay sessions are paid into the RESTAURANT's own PayTR store
   * (Direkt API stores), so their form is signed with that store's keys.
   * Everything else (licence checkout, renewals) uses the platform store.
   */
  private async merchantFor(
    session: SessionRow,
  ): Promise<PaytrMerchantOverride | null> {
    if (session.purpose !== "self_pay" || !session.tenantId) return null;
    const merchant = await this.merchantGateway.paytrOverride(session.tenantId);
    if (!merchant) {
      throw new GoneException({
        code: "PAYMENT_SESSION_EXPIRED",
        message:
          "Restoranın ödeme hesabı artık bağlı değil. Lütfen garsondan ödeme alın.",
      });
    }
    return merchant;
  }

  @Get("sessions/:id")
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "Hosted PayTR payment page: summary + signed form" })
  async get(
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
    @Req() req: Request,
    @Query("lang") lang?: string,
  ) {
    const session = await this.payable(id);
    const userIp = getClientIp(req);
    const merchant = await this.merchantFor(session);
    return {
      id: session.id,
      purpose: session.purpose,
      status: session.status,
      amountCents: session.amountCents,
      currency: session.currency,
      basket: (
        (session.basketJson ?? []) as Array<[string, string, number]>
      ).map(([name, price, qty]) => ({ name, price, qty })),
      storeCard: {
        offered: session.offerStoreCard,
        // Monthly: storing the card is a condition of the purchase. The page
        // shows the box ticked and locked; /submit forces it either way.
        required: session.offerStoreCard && session.requireStoreCard,
        billingInterval: session.billingInterval ?? "annual",
        renewalCents: session.offerStoreCard ? session.renewalCents : null,
        renewalChargeAt:
          session.offerStoreCard && session.renewalChargeAt
            ? session.renewalChargeAt.toISOString()
            : null,
      },
      testMode: merchant
        ? merchant.testMode === "1"
        : this.paytr.directTestMode === "1",
      expiresAt: session.expiresAt.toISOString(),
      form: this.paytr.buildDirectForm(session, userIp, langOf(lang), merchant),
    };
  }

  /**
   * Called by the page right before it posts the card form to PayTR. Records
   * the store-card choice and the posting IP, and returns the form freshly
   * signed for that IP plus — only when the buyer opted in — store_card=1 and
   * the tenant's existing utoken (so the new card groups under the same PayTR
   * user and can replace the old one).
   */
  @Post("sessions/:id/submit")
  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: "Record the store-card choice; returns the signed form",
  })
  async submit(
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
    @Body() body: SubmitPaytrSessionDto,
    @Req() req: Request,
    @Query("lang") lang?: string,
  ) {
    const session = await this.payable(id);
    const userIp = getClientIp(req);
    const storeCard =
      session.offerStoreCard &&
      (session.requireStoreCard || body.storeCard === true);
    await this.sessions.markSubmitted(session.id, storeCard, userIp);

    const merchant = await this.merchantFor(session);
    const form = this.paytr.buildDirectForm(
      session,
      userIp,
      langOf(lang),
      merchant,
    );
    if (storeCard && !merchant) {
      form.fields.store_card = "1";
      if (session.tenantId) {
        const utoken = await this.billing.existingUtoken(session.tenantId);
        if (utoken) form.fields.utoken = utoken;
      }
    }
    return { form };
  }

  /**
   * PayTR sends the browser here after 3-D Secure (merchant_ok_url /
   * merchant_fail_url). The fail URL is POSTed (with fail_message), which the
   * static SPA host would answer with 405, so we 303 to the caller's own
   * ok/fail URL. The notification — not this redirect — settles payments.
   */
  @All("return/:id/:outcome")
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async return(
    @Param("id") id: string,
    @Param("outcome") outcome: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const fallback = (
      this.config.get<string>("FRONTEND_URL") ?? "http://localhost:5173"
    ).replace(/\/+$/, "");
    const session = /^[0-9a-f-]{36}$/i.test(id)
      ? await this.sessions.findById(id)
      : null;
    if (!session) return res.redirect(303, fallback);
    if (outcome === "fail") {
      const msg = (req.body as Record<string, unknown> | undefined)
        ?.fail_message;
      this.logger.log(
        `PayTR fail return oid=${session.merchantOid}: ${String(msg ?? "").slice(0, 200)}`,
      );
      return res.redirect(303, session.failUrl);
    }
    return res.redirect(303, session.okUrl);
  }

  private async payable(id: string): Promise<SessionRow> {
    const session = await this.sessions.findById(id);
    if (!session) throw new NotFoundException("Payment session not found");
    if (session.status === "completed") {
      throw new ConflictException({
        code: "PAYMENT_SESSION_COMPLETED",
        message: "Bu ödeme zaten tamamlandı.",
      });
    }
    if (session.status === "failed") {
      throw new ConflictException({
        code: "PAYMENT_SESSION_FAILED",
        message:
          "Bu ödeme denemesi başarısız oldu. Lütfen ödemeyi yeniden başlatın.",
      });
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      throw new GoneException({
        code: "PAYMENT_SESSION_EXPIRED",
        message:
          "Ödeme bağlantısının süresi doldu. Lütfen ödemeyi yeniden başlatın.",
      });
    }
    return session;
  }
}

function langOf(lang?: string): "tr" | "en" {
  return lang === "en" ? "en" : "tr";
}
