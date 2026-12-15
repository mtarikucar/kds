import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "crypto";
import { PrismaService } from "../../../prisma/prisma.service";
import { encryptString } from "../../../common/helpers/encryption.helper";
import { PaytrBasket, PAYTR_UTOKEN_CTX } from "./paytr-direct.util";

/** How long a /pay/:id link stays usable. */
export const PAYTR_SESSION_TTL_HOURS = 24;

export type PaytrSessionPurpose = "checkout" | "renewal" | "self_pay" | "other";

export interface CreatePaytrSessionInput {
  merchantOid: string;
  tenantId?: string | null;
  purpose: PaytrSessionPurpose;
  amountCents: number;
  currency: string;
  email: string;
  userName: string;
  userAddress: string;
  userPhone: string;
  basket: PaytrBasket;
  okUrl: string;
  failUrl: string;
  offerStoreCard: boolean;
  /** Monthly billing: storing the card is mandatory (box locked on). */
  requireStoreCard?: boolean;
  /** annual | monthly — interval the renewal offer is quoted in. */
  billingInterval?: string | null;
  renewalCents?: number | null;
  renewalChargeAt?: Date | null;
}

/**
 * Persistence for the hosted Direkt API payment page (`/pay/:id`).
 *
 * Deliberately knows nothing about PayTR credentials or HTTP — the adapter
 * signs forms, this only stores what the page renders. The id (uuid v4,
 * 122 random bits) is the only credential the public endpoints accept.
 */
@Injectable()
export class PaytrSessionService {
  private readonly logger = new Logger(PaytrSessionService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreatePaytrSessionInput) {
    return this.prisma.paytrPaymentSession.create({
      data: {
        id: randomUUID(),
        merchantOid: input.merchantOid,
        tenantId: input.tenantId ?? null,
        purpose: input.purpose,
        amountCents: input.amountCents,
        currency: input.currency,
        email: input.email,
        userName: input.userName,
        userAddress: input.userAddress,
        userPhone: input.userPhone,
        basketJson: input.basket as any,
        okUrl: input.okUrl,
        failUrl: input.failUrl,
        offerStoreCard: input.offerStoreCard,
        // Requiring storage only makes sense where storage is offered.
        requireStoreCard:
          input.offerStoreCard && input.requireStoreCard === true,
        billingInterval: input.billingInterval ?? null,
        renewalCents: input.renewalCents ?? null,
        renewalChargeAt: input.renewalChargeAt ?? null,
        status: "created",
        expiresAt: new Date(Date.now() + PAYTR_SESSION_TTL_HOURS * 3600_000),
      },
    });
  }

  findById(id: string) {
    return this.prisma.paytrPaymentSession.findUnique({ where: { id } });
  }

  findByOid(merchantOid: string) {
    return this.prisma.paytrPaymentSession.findUnique({
      where: { merchantOid },
    });
  }

  /** Record the buyer's store-card choice right before the browser posts. */
  async markSubmitted(
    id: string,
    storeCard: boolean,
    clientIp: string,
  ): Promise<void> {
    await this.prisma.paytrPaymentSession.updateMany({
      where: { id, status: { in: ["created", "submitted"] } },
      data: {
        status: "submitted",
        storeCardChosen: storeCard,
        clientIp: clientIp.slice(0, 45),
      },
    });
  }

  /** Terminal state from the notification. Idempotent, never throws. */
  async markOutcome(
    merchantOid: string,
    outcome: "completed" | "failed",
  ): Promise<void> {
    try {
      await this.prisma.paytrPaymentSession.updateMany({
        // A late "failed" never overrides a completed payment.
        where: {
          merchantOid,
          status:
            outcome === "completed"
              ? { not: "completed" }
              : { in: ["created", "submitted"] },
        },
        data: { status: outcome },
      });
    } catch (err) {
      this.logger.warn(
        `Could not mark session oid=${merchantOid} ${outcome}: ${(err as Error).message}`,
      );
    }
  }

  /** Keep the utoken PayTR returned (encrypted). Returns false if no session. */
  async saveUtoken(merchantOid: string, utoken: string): Promise<boolean> {
    const res = await this.prisma.paytrPaymentSession.updateMany({
      where: { merchantOid },
      data: { utokenEnc: encryptString(utoken, PAYTR_UTOKEN_CTX) },
    });
    return res.count > 0;
  }
}
