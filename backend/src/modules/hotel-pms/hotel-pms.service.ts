import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import * as Sentry from "@sentry/node";
import { PrismaService } from "../../prisma/prisma.service";
import {
  HOTELRUNNER_PROVIDER,
  HotelPmsSettingsService,
} from "./hotel-pms-settings.service";
import { buildRoomChargePosts, RoomChargeItem } from "./room-charge.posts";

export interface RoomChargeTarget {
  reservationRef: string;
  roomNumber?: string;
  guestName?: string;
}

export interface PostedRoomCharge {
  transactionId: string;
  target: RoomChargeTarget;
  amount: number;
}

/**
 * Oda hesabına yazma: a restaurant bill is posted to the guest's folio in the
 * hotel PMS (HotelRunner). The PMS is the system of record for the money —
 * the guest settles at checkout and the hotel invoices it — so the post must
 * succeed before the till records the payment, and a refund must cancel it on
 * the PMS before the till undoes it.
 */
@Injectable()
export class HotelPmsService {
  private readonly logger = new Logger(HotelPmsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: HotelPmsSettingsService,
  ) {}

  private async requireClient(tenantId: string) {
    const c = await this.settings.client(tenantId);
    if (!c) {
      throw new BadRequestException(
        "Hotel PMS (HotelRunner) is not set up. Add it under Settings → Integrations.",
      );
    }
    return c;
  }

  private remote<T>(p: Promise<T>): Promise<T> {
    return p.catch((e: any) => {
      throw new BadRequestException(e?.message ?? String(e));
    });
  }

  async isEnabled(tenantId: string): Promise<boolean> {
    return Boolean(await this.settings.load(tenantId));
  }

  async listInHouse(tenantId: string) {
    const { client } = await this.requireClient(tenantId);
    return this.remote(client.inHouse());
  }

  async listCodes(tenantId: string) {
    const { client } = await this.requireClient(tenantId);
    const [departments, revenueAccounts] = await this.remote(
      Promise.all([client.departments(), client.revenueAccounts()]),
    );
    await this.settings.markSynced(tenantId);
    return { departments, revenueAccounts };
  }

  /**
   * Post the charge to the PMS. Called inside the payment transaction after
   * the amount is validated; the caller records the PmsPosting row in the
   * same transaction and calls `compensate` if that transaction fails.
   */
  async post(args: {
    tenantId: string;
    order: {
      id: string;
      orderNumber: string;
      discount: Prisma.Decimal | number;
    };
    items: RoomChargeItem[];
    alreadyPaid: number;
    amount: number;
    target: RoomChargeTarget;
  }): Promise<PostedRoomCharge> {
    const { cfg, client } = await this.requireClient(args.tenantId);
    const transactionId = randomUUID();
    const posts = buildRoomChargePosts({
      items: args.items,
      orderNumber: args.order.orderNumber,
      amount: args.amount,
      alreadyPaid: args.alreadyPaid,
      discount: Number(args.order.discount ?? 0),
      departmentId: cfg.departmentId,
      revenueAccountId: cfg.revenueAccountId,
    });
    await this.remote(
      client.post({
        transaction_id: transactionId,
        invoice_number: args.order.orderNumber,
        pos_id: cfg.posId,
        reservation_id_customer_id: args.target.reservationRef,
        note: `HummyTummy #${args.order.orderNumber}`,
        posts,
      }),
    );
    return { transactionId, target: args.target, amount: args.amount };
  }

  recordPosting(
    tx: Prisma.TransactionClient,
    args: {
      tenantId: string;
      branchId: string | null;
      orderId: string;
      paymentId: string;
      posted: PostedRoomCharge;
    },
  ) {
    return tx.pmsPosting.create({
      data: {
        tenantId: args.tenantId,
        branchId: args.branchId,
        orderId: args.orderId,
        paymentId: args.paymentId,
        provider: HOTELRUNNER_PROVIDER,
        transactionId: args.posted.transactionId,
        reservationRef: args.posted.target.reservationRef,
        roomNumber: args.posted.target.roomNumber ?? null,
        guestName: args.posted.target.guestName ?? null,
        amount: args.posted.amount,
      },
    });
  }

  /**
   * The till did not record a posted charge (its transaction failed). Take
   * it back off the folio. If that fails too, keep a CANCEL_FAILED row so a
   * manager sees it and can retry — the guest must never pay for a bill the
   * restaurant has no record of.
   */
  async compensate(
    tenantId: string,
    branchId: string | null,
    orderId: string,
    posted: PostedRoomCharge,
  ): Promise<void> {
    try {
      const { cfg, client } = await this.requireClient(tenantId);
      await client.cancel(cfg.posId, posted.transactionId);
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      this.logger.error(
        `PMS_COMPENSATION_FAILED tenant=${tenantId} order=${orderId} txn=${posted.transactionId}: ${msg}`,
      );
      Sentry.captureException(e, {
        tags: { event: "PMS_COMPENSATION_FAILED", tenantId },
        extra: { orderId, transactionId: posted.transactionId },
      });
      await this.prisma.pmsPosting
        .create({
          data: {
            tenantId,
            branchId,
            orderId,
            provider: HOTELRUNNER_PROVIDER,
            transactionId: posted.transactionId,
            reservationRef: posted.target.reservationRef,
            roomNumber: posted.target.roomNumber ?? null,
            guestName: posted.target.guestName ?? null,
            amount: posted.amount,
            status: "CANCEL_FAILED",
            lastError: msg.slice(0, 500),
          },
        })
        .catch(() => undefined);
    }
  }

  /**
   * Before a room-charge payment is refunded: cancel it on the PMS. Throws
   * (and the refund is refused) when the PMS does not accept the cancel.
   */
  async cancelForPayment(tenantId: string, paymentId: string): Promise<void> {
    const posting = await this.prisma.pmsPosting.findFirst({
      where: { tenantId, paymentId },
    });
    if (!posting || posting.status === "CANCELLED") return;
    await this.cancelPosting(tenantId, posting);
  }

  /** Retry a cancel that failed earlier. */
  async retryCancel(tenantId: string, postingId: string) {
    const posting = await this.prisma.pmsPosting.findFirst({
      where: { id: postingId, tenantId },
    });
    if (!posting) throw new NotFoundException("Posting not found");
    if (posting.status === "CANCELLED") return posting;
    if (posting.status !== "CANCEL_FAILED") {
      throw new BadRequestException(
        "Only a failed cancel can be retried here; refund the payment to cancel a charge.",
      );
    }
    await this.cancelPosting(tenantId, posting);
    return this.prisma.pmsPosting.findUnique({ where: { id: posting.id } });
  }

  private async cancelPosting(
    tenantId: string,
    posting: { id: string; transactionId: string },
  ) {
    const { cfg, client } = await this.requireClient(tenantId);
    try {
      await client.cancel(cfg.posId, posting.transactionId);
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      await this.prisma.pmsPosting.update({
        where: { id: posting.id },
        data: { lastError: msg.slice(0, 500) },
      });
      throw new BadRequestException(
        `The hotel system did not accept the cancel: ${msg}`,
      );
    }
    await this.prisma.pmsPosting.update({
      where: { id: posting.id },
      data: { status: "CANCELLED", cancelledAt: new Date(), lastError: null },
    });
  }

  listPostings(tenantId: string, limit = 50) {
    return this.prisma.pmsPosting.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }
}
