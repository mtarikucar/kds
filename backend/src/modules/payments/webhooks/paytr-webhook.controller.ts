import {
  Controller,
  Post,
  Body,
  Logger,
  HttpCode,
  Header,
  Optional,
  Param,
  UseGuards,
} from "@nestjs/common";
import { PrismaService } from "../../../prisma/prisma.service";
import { MerchantGatewayService } from "../../merchant-gateway/merchant-gateway.service";
import { ConfigService } from "@nestjs/config";
import { Public } from "../../auth/decorators/public.decorator";
import { verifyCallbackHash } from "./paytr-hash.util";
import { PaytrIpAllowlistGuard } from "./paytr-ip-allowlist.guard";
import { CustomerSelfPayService } from "../../customer-orders/services/customer-self-pay.service";
import { CheckoutSettlementService } from "../../checkout/checkout-settlement.service";
import { PaytrSessionService } from "../adapters/paytr-session.service";
import { TenantBillingProfileService } from "../../billing-profile/tenant-billing-profile.service";
import {
  normalizeTestMode,
  notificationFieldNames,
} from "../adapters/paytr-direct.util";

interface PaytrCallbackBody {
  merchant_oid?: string;
  status?: string;
  total_amount?: string;
  hash?: string;
  failed_reason_code?: string;
  failed_reason_msg?: string;
  payment_type?: string;
  currency?: string;
  test_mode?: string;
  // Direkt API card storage (store_card=1): PayTR returns the user token in
  // the notification. The field table does not document it, so both it and
  // a possible ctoken are read defensively.
  utoken?: string;
  ctoken?: string;
}

/**
 * PayTR posts to this endpoint server-to-server after the user completes
 * (or fails) the hosted payment. The contract:
 *
 *   - Verify HMAC-SHA256 over `${merchant_oid}${salt}${status}${total_amount}`.
 *   - Always respond with plain text "OK" or "FAIL".
 *   - Be idempotent: the same callback may arrive multiple times.
 *   - Respond "OK" for unknown merchant_oids so PayTR doesn't keep
 *     retrying (and so we don't leak which OIDs exist).
 *
 * The IP allowlist guard is *defence in depth* — HMAC is still the
 * primary authentication. The guard quietly drops non-allowlisted IPs
 * with OK; the controller never sees them.
 *
 * Subscription settlement work (state machine, invoice creation, token
 * encryption, notifications, marketing commissions) is delegated to
 * `PaytrSettlementService` so the hourly inquiry-recovery sweeper can
 * reuse the exact same code path.
 */
@Controller("webhooks/paytr")
export class PaytrWebhookController {
  private readonly logger = new Logger(PaytrWebhookController.name);

  constructor(
    private readonly config: ConfigService,
    private readonly selfPay: CustomerSelfPayService,
    // v2.8.85: "CK-" prefix lands here for the mixed-cart checkout flow.
    private readonly checkoutSettlement: CheckoutSettlementService,
    // Optional only so hand-constructed specs keep compiling; PaymentsModule
    // always provides both.
    @Optional() private readonly sessions?: PaytrSessionService,
    @Optional() private readonly billing?: TenantBillingProfileService,
    @Optional() private readonly merchantGateway?: MerchantGatewayService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  /**
   * Notification URL a RESTAURANT sets in its own PayTR store panel
   * ("Bildirim URL"). QR self-pay money is collected on that store, so the
   * callback is signed with the restaurant's merchant_key/salt, not ours.
   * Only self-pay ("SP") intents of that same tenant are settled here.
   */
  @Post("merchant/:tenantId")
  @Public()
  @UseGuards(PaytrIpAllowlistGuard)
  @HttpCode(200)
  @Header("Content-Type", "text/plain")
  async handleMerchant(
    @Param("tenantId") tenantId: string,
    @Body() body: PaytrCallbackBody,
  ): Promise<string> {
    const merchantOid = body.merchant_oid ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(tenantId) || !this.merchantGateway) {
      return "FAIL";
    }
    const merchant = await this.merchantGateway.paytrOverride(tenantId);
    if (!merchant) {
      this.logger.error(
        `Restaurant PayTR callback for tenant=${tenantId} oid=${merchantOid} but no PayTR account is connected — FAIL so PayTR retries`,
      );
      return "FAIL";
    }
    if (
      !verifyCallbackHash({
        merchantOid,
        merchantSalt: merchant.merchantSalt,
        status: body.status ?? "",
        totalAmount: body.total_amount ?? "",
        merchantKey: merchant.merchantKey,
        providedHash: body.hash ?? "",
      })
    ) {
      this.logger.warn(
        `Rejected restaurant PayTR callback with bad hash tenant=${tenantId} oid=${merchantOid}`,
      );
      return "FAIL";
    }
    if (!merchantOid.startsWith("SP")) {
      // The restaurant may also sell elsewhere through the same store;
      // nothing of ours to settle. OK stops PayTR from retrying.
      this.logger.warn(
        `Restaurant PayTR callback tenant=${tenantId} for non-self-pay oid=${merchantOid} — acknowledged, ignored`,
      );
      return "OK";
    }
    const intent = await this.prisma?.pendingSelfPayment.findUnique({
      where: { merchantOid },
      select: { tenantId: true },
    });
    if (!intent || intent.tenantId !== tenantId) {
      this.logger.warn(
        `Restaurant PayTR callback tenant=${tenantId} oid=${merchantOid} does not belong to that tenant — acknowledged, ignored`,
      );
      return "OK";
    }
    if (String(body.test_mode ?? "") === "1" && merchant.testMode === "0") {
      this.logger.warn(
        `Restaurant PayTR TEST-mode notification tenant=${tenantId} oid=${merchantOid} while the account is live — acknowledged, nothing settled`,
      );
      return "OK";
    }
    return this.settleSelfPay(merchantOid, body);
  }

  private async settleSelfPay(
    merchantOid: string,
    body: PaytrCallbackBody,
  ): Promise<string> {
    const status = body.status ?? "";
    try {
      await this.sessions?.markOutcome(
        merchantOid,
        status === "success" ? "completed" : "failed",
      );
    } catch (err) {
      this.logger.warn(
        `Could not mark payment session outcome for oid=${merchantOid}: ${(err as Error).message}`,
      );
    }
    try {
      if (status === "success") {
        await this.selfPay.handleWebhookSuccess(merchantOid, body.payment_type);
      } else {
        await this.selfPay.handleWebhookFailure(
          merchantOid,
          body.failed_reason_msg ?? body.failed_reason_code,
        );
      }
    } catch (err) {
      this.logger.error(
        `Self-pay settlement raised for oid=${merchantOid}: ${(err as Error).message}`,
      );
    }
    return "OK";
  }

  @Post()
  @Public()
  @UseGuards(PaytrIpAllowlistGuard)
  @HttpCode(200)
  @Header("Content-Type", "text/plain")
  async handle(@Body() body: PaytrCallbackBody): Promise<string> {
    const merchantOid = body.merchant_oid ?? "";
    const status = body.status ?? "";
    const totalAmount = body.total_amount ?? "";
    const providedHash = body.hash ?? "";

    const merchantKey = this.config.get<string>("PAYTR_MERCHANT_KEY");
    const merchantSalt = this.config.get<string>("PAYTR_MERCHANT_SALT");
    if (!merchantKey || !merchantSalt) {
      // v2.8.94 — when creds are missing we cannot verify the hash, so
      // the only honest answer is "FAIL". Pre-fix the controller
      // returned "OK" to avoid PayTR's retry storm — but a sustained
      // "OK" stream during a misconfig also silently acknowledges any
      // forged callback that lands while creds are down (the settlement
      // call is skipped, so it's mostly cosmetic, but ops loses the
      // strongest signal that something is wrong). PayTR retries (4×
      // over ~30min) are the loudest possible alert; ops should fix
      // creds before the window expires.
      this.logger.error(
        "PayTR credentials missing — refusing to acknowledge callback; ops MUST restore env before retry window expires",
      );
      return "FAIL";
    }

    if (
      !verifyCallbackHash({
        merchantOid,
        merchantSalt,
        status,
        totalAmount,
        merchantKey,
        providedHash,
      })
    ) {
      this.logger.warn(
        `Rejected PayTR callback with bad hash for oid=${merchantOid}`,
      );
      return "FAIL";
    }

    // Field NAMES only — values can carry tokens. Tells us what PayTR
    // actually sends on the Direkt API (e.g. whether utoken/ctoken appear).
    this.logger.log(
      `PayTR notification oid=${merchantOid} status=${status} fields=[${notificationFieldNames(body as Record<string, unknown>)}]`,
    );

    const utoken = typeof body.utoken === "string" ? body.utoken.trim() : "";
    const ctoken = typeof body.ctoken === "string" ? body.ctoken.trim() : "";

    // A test-mode notification (test_mode=1 — allowed on a live store) while
    // this deployment runs LIVE must never settle anything: no real money
    // moved. Keep the utoken it may carry on the payment session for
    // diagnostics, acknowledge, stop.
    const liveDeployment =
      normalizeTestMode(this.config.get<string>("PAYTR_TEST_MODE")) === "0";
    if (String(body.test_mode ?? "") === "1" && liveDeployment) {
      if (utoken && this.sessions) {
        try {
          await this.sessions.saveUtoken(merchantOid, utoken);
        } catch (err) {
          this.logger.warn(
            `Could not keep test-mode utoken for oid=${merchantOid}: ${(err as Error).message}`,
          );
        }
      }
      this.logger.warn(
        `PayTR TEST-mode notification for oid=${merchantOid} (status=${status}) on a live deployment — acknowledged, nothing settled`,
      );
      return "OK";
    }

    // Bookkeeping only: a DB blip here must not turn into a non-200 that
    // makes PayTR retry the whole notification.
    try {
      await this.sessions?.markOutcome(
        merchantOid,
        status === "success" ? "completed" : "failed",
      );
    } catch (err) {
      this.logger.warn(
        `Could not mark payment session outcome for oid=${merchantOid}: ${(err as Error).message}`,
      );
    }

    // Dispatch by merchantOid prefix:
    //   "SP" → customer self-pay (QR-menu restaurant-order flow)
    //   "CK" → the mixed-cart checkout rail (catalog products + hardware).
    //          New refs are "CK<hex>" (PayTR wants alphanumeric oids);
    //          refs minted before v3.20 are "CK-<uuid>" and still settle.
    //
    // v3.3.0 removed the third branch. Anything without a known prefix used to
    // fall through to subscription settlement; plans are retired and that rail
    // is gone, so an unknown oid is now logged and acknowledged rather than
    // handed to a settler that would not know what to do with it. "OK" is
    // still the right reply: returning "FAIL" makes PayTR retry four times,
    // and a retry cannot fix an oid we do not recognise.
    if (merchantOid.startsWith("SP")) {
      try {
        if (status === "success") {
          await this.selfPay.handleWebhookSuccess(
            merchantOid,
            body.payment_type,
          );
        } else {
          await this.selfPay.handleWebhookFailure(
            merchantOid,
            body.failed_reason_msg ?? body.failed_reason_code,
          );
        }
      } catch (err) {
        // Mirror the CK- branch: a DB blip mid-settlement must NOT bubble to a
        // non-200 (PayTR would then retry 4×). The self-pay settlement is
        // idempotent + PARTIALLY_SETTLED-healing, so swallow + log and still
        // return "OK"; a sweeper / next retry reconciles.
        this.logger.error(
          `Self-pay settlement raised for oid=${merchantOid}: ${(err as Error).message}`,
        );
      }
      return "OK";
    }

    if (merchantOid.startsWith("CK")) {
      try {
        if (status === "success") {
          await this.checkoutSettlement.handleSuccess(
            merchantOid,
            body.payment_type,
          );
        } else {
          await this.checkoutSettlement.handleFailure(
            merchantOid,
            body.failed_reason_msg ?? body.failed_reason_code,
          );
        }
      } catch (err) {
        // Provisioning errors throw so a manual retry / sweeper can pick
        // them up. PayTR still gets "OK" — if we returned "FAIL", PayTR
        // would retry up to 4× and each retry would re-attempt
        // provisioning. Better to surface a single failure in our logs
        // than to feedback-loop the gateway.
        this.logger.error(
          `Checkout settlement raised for oid=${merchantOid}: ${(err as Error).message}`,
        );
      }
      // The buyer ticked "store my card": PayTR returned a utoken. Saving it
      // is separate from settlement and must never change the reply.
      if (status === "success" && utoken && this.billing) {
        try {
          await this.billing.saveCardFromNotification({
            merchantOid,
            utoken,
            ctoken: ctoken || null,
          });
        } catch (err) {
          this.logger.error(
            `Stored-card save raised for oid=${merchantOid}: ${(err as Error).message}`,
          );
        }
      }
      return "OK";
    }

    this.logger.warn(
      `PayTR callback for an unrecognised merchant oid=${merchantOid} (status=${status}) — acknowledged, no settlement path`,
    );
    return "OK";
  }
}
