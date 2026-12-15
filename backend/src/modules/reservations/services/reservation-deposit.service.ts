import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { KdsGateway } from "../../kds/kds.gateway";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import { ReservationStatus } from "../constants/reservation-status.enum";
import {
  RefundReservationDepositDto,
  TakeReservationDepositDto,
} from "../dto/reservation-deposit.dto";

export const DEPOSIT_STATUS = {
  HELD: "HELD",
  APPLIED: "APPLIED",
  REFUNDED: "REFUNDED",
  FORFEITED: "FORFEITED",
} as const;

/** Cash-drawer reason used for every deposit movement (filterable). */
export const DEPOSIT_DRAWER_REASON = "RESERVATION_DEPOSIT";

const TAKEABLE_STATUSES: string[] = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
  ReservationStatus.SEATED,
];

/**
 * Reservation deposit (kapora) taken by staff — by cash or the restaurant's
 * own card terminal — without any online payment provider.
 *
 * Lifecycle: take → HELD. Then exactly one of:
 *  - apply  → APPLIED (PaymentsService.applyReservationDeposit, against the
 *             table's bill; any part larger than the bill can be refunded);
 *  - refund → REFUNDED (cash refunds write a CASH_OUT drawer movement);
 *  - no-show → FORFEITED (the restaurant keeps it; ReservationsService.noShow
 *             flips it automatically, and a manager can still refund it).
 *
 * A cash deposit writes an approved CASH_IN movement at take time, so the
 * Z-report's expected cash already contains it. When it is applied, the bill
 * gets a DEPOSIT_CASH payment, which the Z-report's CASH bucket ignores — the
 * same banknotes are never counted twice.
 */
@Injectable()
export class ReservationDepositService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly kdsGateway?: KdsGateway,
  ) {}

  async take(scope: BranchScope, id: string, dto: TakeReservationDepositDto) {
    const reservation = await this.load(scope, id);
    if (!TAKEABLE_STATUSES.includes(reservation.status)) {
      throw new BadRequestException(
        "A deposit can only be taken on a pending, confirmed or seated reservation",
      );
    }
    if (
      reservation.depositStatus === DEPOSIT_STATUS.HELD ||
      reservation.depositStatus === DEPOSIT_STATUS.APPLIED
    ) {
      throw new BadRequestException("This reservation already has a deposit");
    }

    const amount = new Prisma.Decimal(dto.amount);
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      // Status-guarded claim so two tills can't both take a deposit.
      const claim = await tx.reservation.updateMany({
        where: {
          id: reservation.id,
          ...branchScope(scope),
          OR: [
            { depositStatus: null },
            {
              depositStatus: {
                in: [DEPOSIT_STATUS.REFUNDED, DEPOSIT_STATUS.FORFEITED],
              },
            },
          ],
        },
        data: {
          depositAmount: amount,
          depositMethod: dto.method,
          depositStatus: DEPOSIT_STATUS.HELD,
          depositTakenAt: now,
          depositTakenById: scope.userId,
          depositAppliedAmount: null,
          depositRefundedAmount: null,
          depositSettledAt: null,
          depositOrderId: null,
        },
      });
      if (claim.count === 0) {
        throw new ConflictException(
          "Reservation was already updated; please refresh",
        );
      }

      if (dto.method === "CASH") {
        await tx.cashDrawerMovement.create({
          data: {
            tenantId: scope.tenantId,
            branchId: reservation.branchId,
            userId: scope.userId,
            type: "CASH_IN",
            amount,
            reason: DEPOSIT_DRAWER_REASON,
            notes: this.drawerNote("Kapora", reservation, dto.note),
            approvalStatus: "APPROVED",
            approvedById: scope.userId,
            approvedAt: now,
          },
        });
      }

      return tx.reservation.findFirstOrThrow({
        where: { id: reservation.id },
        include: { table: true },
      });
    });

    this.emit(scope, updated);
    return updated;
  }

  /**
   * Give the deposit back. A HELD deposit is refunded in full; a FORFEITED
   * one too (the manager changed their mind); an APPLIED one only for the
   * part that was larger than the bill.
   */
  async refund(
    scope: BranchScope,
    id: string,
    dto: RefundReservationDepositDto,
  ) {
    const reservation = await this.load(scope, id);
    const status = reservation.depositStatus;
    const total = new Prisma.Decimal(reservation.depositAmount ?? 0);
    const applied = new Prisma.Decimal(reservation.depositAppliedAmount ?? 0);
    const alreadyRefunded = new Prisma.Decimal(
      reservation.depositRefundedAmount ?? 0,
    );

    let refundAmount: Prisma.Decimal;
    if (status === DEPOSIT_STATUS.HELD || status === DEPOSIT_STATUS.FORFEITED) {
      refundAmount = total;
    } else if (status === DEPOSIT_STATUS.APPLIED) {
      refundAmount = total.sub(applied).sub(alreadyRefunded);
    } else {
      throw new BadRequestException("There is no deposit to refund");
    }
    if (refundAmount.lte(0)) {
      throw new BadRequestException("There is no deposit left to refund");
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.reservation.updateMany({
        where: {
          id: reservation.id,
          ...branchScope(scope),
          depositStatus: status,
          depositRefundedAmount: reservation.depositRefundedAmount,
        },
        data: {
          // An applied deposit stays APPLIED; only its leftover goes back.
          depositStatus:
            status === DEPOSIT_STATUS.APPLIED
              ? DEPOSIT_STATUS.APPLIED
              : DEPOSIT_STATUS.REFUNDED,
          depositRefundedAmount: alreadyRefunded.add(refundAmount),
          depositSettledAt: now,
        },
      });
      if (claim.count === 0) {
        throw new ConflictException(
          "Reservation was already updated; please refresh",
        );
      }

      if (reservation.depositMethod === "CASH") {
        // Refund is a manager action (ADMIN/MANAGER route), so the CASH_OUT
        // is approved by the person doing it.
        await tx.cashDrawerMovement.create({
          data: {
            tenantId: scope.tenantId,
            branchId: reservation.branchId,
            userId: scope.userId,
            type: "CASH_OUT",
            amount: refundAmount,
            reason: DEPOSIT_DRAWER_REASON,
            notes: this.drawerNote("Kapora iadesi", reservation, dto.reason),
            approvalStatus: "APPROVED",
            approvedById: scope.userId,
            approvedAt: now,
          },
        });
      }

      return tx.reservation.findFirstOrThrow({
        where: { id: reservation.id },
        include: { table: true },
      });
    });

    this.emit(scope, updated);
    return { reservation: updated, refundedAmount: refundAmount.toFixed(2) };
  }

  /** Keep a HELD deposit (no-show / late cancel). */
  async forfeit(scope: BranchScope, id: string) {
    const reservation = await this.load(scope, id);
    if (reservation.depositStatus !== DEPOSIT_STATUS.HELD) {
      throw new BadRequestException("There is no held deposit to keep");
    }
    const claim = await this.prisma.reservation.updateMany({
      where: {
        id: reservation.id,
        ...branchScope(scope),
        depositStatus: DEPOSIT_STATUS.HELD,
      },
      data: {
        depositStatus: DEPOSIT_STATUS.FORFEITED,
        depositSettledAt: new Date(),
      },
    });
    if (claim.count === 0) {
      throw new ConflictException(
        "Reservation was already updated; please refresh",
      );
    }
    const updated = await this.prisma.reservation.findFirstOrThrow({
      where: { id: reservation.id },
      include: { table: true },
    });
    this.emit(scope, updated);
    return updated;
  }

  private async load(scope: BranchScope, id: string) {
    const reservation = await this.prisma.reservation.findFirst({
      where: { id, ...branchScope(scope) },
    });
    if (!reservation) throw new NotFoundException("Reservation not found");
    return reservation;
  }

  private drawerNote(
    label: string,
    reservation: { reservationNumber: string; customerName: string },
    extra?: string,
  ) {
    const base = `${label} — #${reservation.reservationNumber} ${reservation.customerName}`;
    return extra ? `${base} (${extra})` : base;
  }

  private emit(
    scope: BranchScope,
    reservation: { id: string; status: string; date: Date | string },
  ) {
    try {
      const d =
        reservation.date instanceof Date
          ? reservation.date
          : new Date(reservation.date);
      this.kdsGateway?.emitReservationUpdated(scope.tenantId, scope.branchId, {
        reservationId: reservation.id,
        status: reservation.status,
        date: d.toISOString().slice(0, 10),
      });
    } catch {
      // Best-effort live refresh; never fail the money write.
    }
  }
}
