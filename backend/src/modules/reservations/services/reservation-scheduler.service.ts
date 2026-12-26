import { Injectable, Logger, Optional } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrismaService } from "../../../prisma/prisma.service";
import { ReservationStatus } from "../constants/reservation-status.enum";
import { reservationInstant } from "./reservation-time.util";
import {
  DEFAULT_HOLD_OFFSET_MINUTES,
  GRACE_AFTER_START_MINUTES,
  SEATED_AT_MOST_HOURS,
  daysAround,
  holdsTableNow,
  lockTable,
  settleTable,
} from "../../tables/table-occupancy";
import { TableStatus } from "../../tables/dto/create-table.dto";
import { OrderStatus } from "../../../common/constants/order-status.enum";
import { KdsGateway } from "../../kds/kds.gateway";
// v2.8.95 — both autoHoldUpcoming and releaseExpiredHolds mutate
// shared table state on a 5-minute tick. Without a per-replica lock
// every replica double-flips tables and double-emits NO_SHOW events.
import { withAdvisoryLock } from "../../../common/scheduling/advisory-lock";

/**
 * Manages table-level holds for upcoming reservations.
 *
 * Cron #1 (auto-hold): every 5 min, for each CONFIRMED reservation
 * that holds its table now (see tables/table-occupancy), if the assigned
 * table is currently AVAILABLE, flip it to RESERVED and stamp
 * `reservationHoldId` so the release tick can later identify it.
 *
 * Cron #2 (release): every 5 min, for each table with a
 * `reservationHoldId`, check whether its reservation is still active
 * (CONFIRMED or PENDING within window). If not (CANCELLED / NO_SHOW /
 * REJECTED / COMPLETED / endTime passed without seating), drop the
 * hold: clear reservationHoldId and revert to AVAILABLE.
 *
 * SEAT (handled by ReservationsService.seat) takes the table to
 * OCCUPIED *and* clears reservationHoldId in the same transaction;
 * that path does not go through the cron.
 *
 * Manually-RESERVED tables (admin-set, status=RESERVED without
 * reservationHoldId) are never touched by these jobs because both
 * queries filter on the column being either AVAILABLE (auto-hold) or
 * non-null (release).
 */
@Injectable()
export class ReservationSchedulerService {
  private readonly logger = new Logger(ReservationSchedulerService.name);

  constructor(
    private readonly prisma: PrismaService,
    // Live floor-map refresh when the crons flip table status (auto-hold
    // AVAILABLE→RESERVED / release RESERVED→AVAILABLE). @Optional() so the
    // bare-constructed scheduler unit tests keep working (emit no-ops there).
    @Optional() private readonly kdsGateway?: KdsGateway,
  ) {}

  /**
   * Emit one floor:layout-updated per affected (tenant, branch) after a cron
   * batch so every open live map recolors. `touched` holds "tenantId|branchId"
   * keys. Null-safe + best-effort — an emit must never fail the cron.
   */
  private emitTouchedBranches(touched: Set<string>) {
    for (const key of touched) {
      const [tenantId, branchId] = key.split("|");
      this.kdsGateway?.emitFloorLayoutUpdated(tenantId, branchId, {});
    }
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: "reservation-auto-hold" })
  async autoHoldUpcoming(): Promise<{ held: number }> {
    let outcome = { held: 0 };
    await withAdvisoryLock(
      this.prisma,
      "reservation-auto-hold",
      async () => {
        outcome = await this.autoHoldUpcomingInner();
      },
      this.logger,
    );
    return outcome;
  }

  private async autoHoldUpcomingInner(): Promise<{ held: number }> {
    const now = new Date();

    // Reservations whose date is today (or tomorrow at the boundary)
    // and whose startTime falls inside [now, now+offset]. SQL can't
    // compare the composed timestamp directly without a join+cast, so
    // we pull a small candidate set per day and filter in memory.
    // Restaurants keep their own clocks, so take the days around the server's
    // today; the exact instant is compared per reservation below.
    const candidates = await this.prisma.reservation.findMany({
      where: {
        status: ReservationStatus.CONFIRMED,
        date: { in: daysAround(now) },
        tableId: { not: null },
      },
      select: {
        id: true,
        tenantId: true,
        branchId: true,
        date: true,
        startTime: true,
        tableId: true,
        tenant: { select: { timezone: true } },
      },
    });

    // Batch-fetch per-tenant offset so we don't issue one query per
    // reservation. Tenants without a settings row fall back to the
    // default — matches the legacy hardcoded behavior.
    const offsetByTenant = await this.fetchOffsets(
      Array.from(new Set(candidates.map((r) => r.tenantId))),
    );

    let held = 0;
    const touched = new Set<string>();
    for (const r of candidates) {
      const offsetMin =
        offsetByTenant.get(r.tenantId) ?? DEFAULT_HOLD_OFFSET_MINUTES;
      if (!holdsTableNow(r, offsetMin, r.tenant?.timezone, now)) continue;

      // Only flip if the table is currently AVAILABLE. If it's OCCUPIED
      // (active service) leave it — the reservation will run into a
      // collision the staff has to resolve. If it's already RESERVED,
      // someone (us or admin) already holds it.
      const updated = await this.prisma.table.updateMany({
        where: {
          id: r.tableId!,
          status: TableStatus.AVAILABLE,
        },
        data: {
          status: TableStatus.RESERVED,
          reservationHoldId: r.id,
        },
      });
      if (updated.count > 0) {
        held += 1;
        touched.add(`${r.tenantId}|${r.branchId}`);
      }
    }

    if (held > 0) {
      this.logger.log(
        `auto-hold: marked ${held} table(s) RESERVED for upcoming reservations`,
      );
    }
    this.emitTouchedBranches(touched);
    return { held };
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: "reservation-release-holds" })
  async releaseExpiredHolds(): Promise<{ released: number }> {
    let outcome = { released: 0 };
    await withAdvisoryLock(
      this.prisma,
      "reservation-release-holds",
      async () => {
        outcome = await this.releaseExpiredHoldsInner();
      },
      this.logger,
    );
    return outcome;
  }

  private async releaseExpiredHoldsInner(): Promise<{ released: number }> {
    // Tables with a hold pointer. We pull the reservation alongside so
    // the eligibility check is one query, not N.
    const heldTables = await this.prisma.table.findMany({
      where: { reservationHoldId: { not: null } },
      include: {
        reservationHold: true,
        tenant: { select: { timezone: true } },
      },
    });

    const now = new Date();
    let released = 0;
    const touched = new Set<string>();
    await this.closeForgottenParties(now, touched);

    for (const table of heldTables) {
      if (table.status !== TableStatus.RESERVED) {
        // Someone took the table meanwhile; a forgotten pointer would keep it
        // from ever being held (or merged) again.
        await this.prisma.table.updateMany({
          where: {
            id: table.id,
            status: { not: TableStatus.RESERVED },
            reservationHoldId: table.reservationHoldId,
          },
          data: { reservationHoldId: null },
        });
        continue;
      }

      const r = table.reservationHold;
      if (
        r &&
        [ReservationStatus.CONFIRMED, ReservationStatus.PENDING].includes(
          r.status as ReservationStatus,
        )
      ) {
        const start = reservationInstant(
          r.date,
          r.startTime,
          table.tenant?.timezone,
        );
        const graceEnd = new Date(
          start.getTime() + GRACE_AFTER_START_MINUTES * 60_000,
        );
        if (graceEnd >= now) continue;
        // Nobody came. Guarded by status so a concurrent SEAT/CANCEL can't be
        // overwritten.
        const marked = await this.prisma.reservation.updateMany({
          where: {
            id: r.id,
            status: {
              in: [ReservationStatus.CONFIRMED, ReservationStatus.PENDING],
            },
          },
          data: { status: ReservationStatus.NO_SHOW },
        });
        // Same as marking it by hand: the deposit is kept.
        if (marked?.count && r.depositStatus === "HELD") {
          await this.prisma.reservation.updateMany({
            where: { id: r.id, depositStatus: "HELD" },
            data: { depositStatus: "FORFEITED", depositSettledAt: now },
          });
        }
      }

      const status = await this.prisma.$transaction((tx) =>
        settleTable(tx, table.id, table.tenantId, { now }),
      );
      if (status !== TableStatus.RESERVED) {
        released += 1;
        touched.add(`${table.tenantId}|${table.branchId}`);
      }
    }

    if (released > 0) {
      this.logger.log(
        `release-holds: cleared ${released} stale RESERVED hold(s)`,
      );
    }
    this.emitTouchedBranches(touched);
    return { released };
  }

  /**
   * A party seated in the reservations but never billed at its table (it paid
   * elsewhere, or left) keeps the table taken until someone completes it. Half
   * a day later nobody will.
   */
  private async closeForgottenParties(now: Date, touched: Set<string>) {
    const forgotten = await this.prisma.reservation.findMany({
      where: {
        status: ReservationStatus.SEATED,
        seatedAt: {
          lt: new Date(now.getTime() - SEATED_AT_MOST_HOURS * 3_600_000),
        },
      },
      select: { id: true, tenantId: true, branchId: true, tableId: true },
    });
    for (const r of forgotten) {
      await this.prisma.$transaction(async (tx) => {
        if (r.tableId) {
          await lockTable(tx, r.tableId, r.tenantId);
          const bills = await tx.order.count({
            where: {
              tableId: r.tableId,
              tenantId: r.tenantId,
              status: { notIn: [OrderStatus.PAID, OrderStatus.CANCELLED] },
            },
          });
          if (bills > 0) return;
        }
        const closed = await tx.reservation.updateMany({
          where: { id: r.id, status: ReservationStatus.SEATED },
          data: { status: ReservationStatus.COMPLETED, completedAt: now },
        });
        if (closed.count === 0) return;
        if (r.tableId) await settleTable(tx, r.tableId, r.tenantId, { now });
        touched.add(`${r.tenantId}|${r.branchId}`);
      });
    }
  }

  /**
   * Fetches per-tenant holdOffsetMinutes settings in one query. Tenants
   * without a settings row are absent from the map; callers fall back
   * to {@link DEFAULT_HOLD_OFFSET_MINUTES}.
   */
  private async fetchOffsets(
    tenantIds: string[],
  ): Promise<Map<string, number>> {
    if (tenantIds.length === 0) return new Map();
    const rows = await this.prisma.reservationSettings.findMany({
      where: { tenantId: { in: tenantIds } },
      select: { tenantId: true, holdOffsetMinutes: true },
    });
    return new Map(rows.map((r) => [r.tenantId, r.holdOffsetMinutes]));
  }
}
