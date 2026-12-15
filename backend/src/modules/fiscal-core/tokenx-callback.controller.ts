import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { timingSafeEqual } from "node:crypto";
import { Public } from "../auth/decorators/public.decorator";
import { FiscalService } from "./fiscal.service";
import {
  TOKENX_PROVIDER_ID,
  TokenxFiscalProvider,
} from "./adapters/tokenx-fiscal-provider";

interface TokenxCallback {
  terminalId?: string;
  clientId?: string;
  operation?: string;
  operationDate?: string;
  data?: {
    basketID?: string;
    status?: number;
    message?: string;
    receiptNo?: string | number;
    zNo?: string | number;
  };
}

/**
 * Result callback from TokenX Connect Cloud. Token sends back the
 * Authorization header we registered with client-settings; anything else is
 * refused. BASKET_COMPLETED status 0 = printed, -1 = abandoned on the device,
 * 99 = fiş voided. BASKET_LOCKED / UNLOCKED are acknowledged and ignored.
 */
@ApiTags("Fiscal")
@Controller("v1/fiscal/tokenx")
export class TokenxCallbackController {
  constructor(
    private readonly fiscal: FiscalService,
    private readonly tokenx: TokenxFiscalProvider,
  ) {}

  @Public()
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post("callback")
  @HttpCode(200)
  async callback(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: TokenxCallback,
  ) {
    const expected = this.tokenx.callbackAuthHeader();
    if (!expected || !safeEqual(expected, authorization ?? "")) {
      throw new UnauthorizedException();
    }
    if (body?.operation !== "BASKET_COMPLETED" || !body.data?.basketID) {
      return { ok: true };
    }
    const status = Number(body.data.status);
    const outcome =
      status === 0 ? "issued" : status === 99 ? "cancelled" : "failed";
    await this.fiscal.completeExternal({
      providerId: TOKENX_PROVIDER_ID,
      fiscalReceiptId: body.data.basketID,
      terminalSerial: body.terminalId,
      outcome,
      fiscalNo:
        body.data.receiptNo != null ? String(body.data.receiptNo) : undefined,
      fiscalZNo: body.data.zNo != null ? String(body.data.zNo) : undefined,
      error:
        outcome === "issued"
          ? undefined
          : `TokenX ${status}: ${body.data.message ?? ""}`.trim(),
    });
    return { ok: true };
  }
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
