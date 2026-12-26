import {
  Injectable,
  Logger,
  Optional,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../prisma/prisma.service";
import { MetricsService } from "../../../common/metrics/metrics.service";
import { captureException } from "../../../sentry.config";
import { NotificationsService } from "../../notifications/notifications.service";
import { NotificationType } from "../../notifications/dto/create-notification.dto";
import { CreateReservationDto } from "../dto/create-reservation.dto";
import { CreateStaffReservationDto } from "../dto/create-staff-reservation.dto";
import { UpdateReservationDto } from "../dto/update-reservation.dto";
import { ReservationQueryDto } from "../dto/reservation-query.dto";
import { ReservationSettingsService } from "./reservation-settings.service";
import { ReservationStatus } from "../constants/reservation-status.enum";
import { ReservationNotificationService } from "./reservation-notification.service";
import { KdsGateway } from "../../kds/kds.gateway";
import {
  DEFAULT_SLOT_CAP,
  ReservationAvailabilityService,
  timeToMinutes,
} from "./reservation-availability.service";
import { BranchScope, branchScope } from "../../../common/scoping/branch-scope";
import { EntitlementService } from "../../entitlements/entitlement.service";
import { isReservationFeatureEnabled } from "./reservation-entitlement.util";
import {
  reservationInstant,
  reservationToday,
  weekdayKey,
} from "./reservation-time.util";
import { freeTablesFor } from "./reservation-tables.util";
import {
  lockTable,
  seatedNow,
  settleTable,
} from "../../tables/table-occupancy";
import { TableStatus } from "../../tables/dto/create-table.dto";

/** Can this party sit down at a table in this state? */
const isFreeFor = (
  table: { status: string; reservationHoldId: string | null },
  reservationId?: string,
) =>
  table.status === TableStatus.AVAILABLE ||
  (table.status === TableStatus.RESERVED &&
    (!table.reservationHoldId || table.reservationHoldId === reservationId));

/** Normalize a stored `date` (Date or string) to a YYYY-MM-DD key. */
function toDateKey(date: Date | string): string {
  return date instanceof Date
    ? date.toISOString().slice(0, 10)
    : String(date).slice(0, 10);
}

/** `26.12.2026`, for the notices the restaurant's people read. */
function shortDate(date: Date | string): string {
  return toDateKey(date).split("-").reverse().join(".");
}

/**
 * Which column proves that a guest owns a booking. A missing contact must
 * match nothing: an undefined Prisma filter would match every guest.
 */
function guestContact(contact?: string) {
  if (!contact) throw new NotFoundException("Reservation not found");
  return contact.includes("@")
    ? {
        customerEmail: { equals: contact.trim(), mode: "insensitive" as const },
      }
    : { customerPhone: contact };
}

function isBeforeCancelDeadline(
  reservation: { date: Date; startTime: string },
  settings: { cancellationDeadline: number },
  timezone?: string | null,
): boolean {
  const start = reservationInstant(
    reservation.date,
    reservation.startTime,
    timezone,
  );
  return start.getTime() - Date.now() >= settings.cancellationDeadline * 60_000;
}

/** What a guest gets back about their own booking: no staff notes, no ids of staff. */
function toGuestView(r: any) {
  return {
    id: r.id,
    reservationNumber: r.reservationNumber,
    status: r.status,
    date: r.date,
    startTime: r.startTime,
    endTime: r.endTime,
    guestCount: r.guestCount,
    customerName: r.customerName,
    notes: r.notes ?? null,
    rejectionReason: r.rejectionReason ?? null,
    branchId: r.branchId,
    table: r.table
      ? { number: r.table.number, section: r.table.section ?? null }
      : null,
  };
}

/** Add `minutes` to an HH:mm string, clamped to 23:59 (same-day booking). */
function addMinutesToTime(time: string, minutes: number): string {
  const total = Math.min(timeToMinutes(time) + minutes, 23 * 60 + 59);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Normalized input for the shared conflict-checked persist core, reused by both
 * the public (@Public) create and the staff create. The pre-transaction gates
 * (approval, advance windows, closed days) differ per caller and are applied
 * BEFORE this; the core owns only the atomic overlap/capacity/duplicate checks
 * + reservation-number allocation + insert.
 */
interface PersistReservationInput {
  date: string;
  startTime: string;
  endTime: string;
  guestCount: number;
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  notes?: string | null;
  adminNotes?: string | null;
  tableId?: string | null;
  branchId: string;
  status: ReservationStatus;
  confirmedAt?: Date;
  source: string;
}

@Injectable()
export class ReservationsService {
  // Structured-logger consistency (see iter-25 commit message for context).
  private readonly logger = new Logger(ReservationsService.name);

  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
    private settingsService: ReservationSettingsService,
    // Email-first / SMS-fallback abstraction. Still calls into the
    // SMS service under the hood when phone is the live channel.
    private reservationNotificationService: ReservationNotificationService,
    // Public-availability reads + shared public branch resolver, extracted
    // into their own service (god-file split). createPublicReservation here
    // still calls resolvePublicBranchId through it.
    private availability: ReservationAvailabilityService,
    // Optional so unit tests constructing the service bare keep working.
    @Optional() private readonly metrics?: MetricsService,
    // Public-surface plan gate (mirrors PlanFeatureGuard on the admin path).
    // @Optional() so bare-constructed test instances keep working; production
    // DI always provides the global EntitlementService.
    @Optional() private readonly entitlements?: EntitlementService,
    // Live floor-plan map refresh on reservation-driven table status flips.
    // @Optional() so bare-constructed unit tests keep working (the emit is then
    // a no-op); production DI provides it via KdsModule.
    @Optional() private readonly kdsGateway?: KdsGateway,
  ) {}

  /**
   * Recolor every open live floor map after a reservation changed a table's
   * status (seat → OCCUPIED, complete/cancel/no-show/reject → AVAILABLE).
   * Best-effort + null-safe: a socket hiccup or a bare-constructed test
   * instance must never fail the reservation write.
   */
  private emitFloorRefresh(tenantId: string, branchId: string) {
    this.kdsGateway?.emitFloorLayoutUpdated(tenantId, branchId, {});
  }

  /**
   * Live reservation events to the same per-branch rooms as floor:layout-updated
   * (kds.gateway). Null-safe: a bare-constructed test instance (no gateway) or a
   * socket hiccup must never fail the write. `reservation:new` on any create,
   * `reservation:updated` on every lifecycle transition / edit.
   */
  private emitReservationNew(
    tenantId: string,
    branchId: string,
    reservation: { id: string; status: string; date: Date | string },
  ) {
    this.kdsGateway?.emitReservationNew(tenantId, branchId, {
      reservationId: reservation.id,
      status: reservation.status,
      date: toDateKey(reservation.date),
    });
  }

  private emitReservationUpdated(
    tenantId: string,
    branchId: string,
    reservation: { id: string; status: string; date: Date | string },
  ) {
    this.kdsGateway?.emitReservationUpdated(tenantId, branchId, {
      reservationId: reservation.id,
      status: reservation.status,
      date: toDateKey(reservation.date),
    });
  }

  private countReservation(status: string): void {
    this.metrics?.incCounter(
      "reservations_total",
      "Reservations by lifecycle event (created|confirmed|rejected|cancelled)",
      { status },
    );
  }

  /**
   * Fire-and-forget customer notify, but with the failure surfaced to Sentry
   * (correlation id auto-attached) instead of silently lost — the audit
   * flagged these unawaited notify() calls as dropping send failures.
   */
  private notifyCustomer(
    tenantId: string,
    event: "created" | "confirmed" | "rejected" | "cancelled",
    payload: Parameters<ReservationNotificationService["notify"]>[2],
  ): void {
    this.countReservation(event);
    void this.reservationNotificationService
      .notify(tenantId, event, payload)
      .catch((e) =>
        captureException(e as Error, {
          module: "reservations",
          op: "notifyCustomer",
          event,
          tenantId,
        }),
      );
  }

  private async validateTenant(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }
    if (tenant.status !== "ACTIVE") {
      throw new ForbiddenException("Tenant is not active");
    }
    return tenant;
  }

  private async generateReservationNumber(
    tenantId: string,
    date: string,
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    const dateStr = date.replace(/-/g, "").substring(0, 8);
    const prefix = `R-${dateStr}`;

    const client = tx ?? this.prisma;
    // Take the max numeric suffix among this (tenant, date) prefix. We must
    // NOT rely on `orderBy: { reservationNumber: 'desc' }` + take-first: that
    // sorts LEXICOGRAPHICALLY, so once a day exceeds 999 reservations
    // "...-1000" sorts BELOW "...-999" and the scan returns 999 → next=1000
    // again → P2002 collision every retry → bookings fail. Scan the day's
    // numbers and reduce to the true numeric max instead (set is bounded by
    // the day's reservation count). Width is padded to 4 for headroom; the
    // numeric reduce stays correct regardless of stored width.
    const sameDay = await client.reservation.findMany({
      where: {
        tenantId,
        reservationNumber: { startsWith: prefix },
      },
      select: { reservationNumber: true },
    });

    let maxNum = 0;
    for (const r of sameDay) {
      const n = parseInt(r.reservationNumber.split("-").pop() || "0", 10);
      // Defensive: parseInt returns NaN for empty/garbled tails; ignore those
      // rather than letting NaN poison the max.
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }

    return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
  }

  async createPublicReservation(tenantId: string, dto: CreateReservationDto) {
    const tenant = await this.validateTenant(tenantId);

    // Plan-gate the PUBLIC create path server-side BEFORE persisting, matching
    // the admin gate (PlanFeatureGuard + @RequiresFeature(RESERVATION_SYSTEM)).
    // This is the @Public() surface the guard short-circuits past, so without
    // this a tenant whose plan excludes reservations would accept a booking the
    // operator can never see/confirm/manage (book-into-a-void).
    if (this.entitlements) {
      const featureEnabled = await isReservationFeatureEnabled(
        this.entitlements,
        tenantId,
      );
      if (!featureEnabled) {
        throw new ForbiddenException("Reservation system is not enabled");
      }
    }

    const settings = await this.settingsService.getOrCreate(tenantId);

    if (!settings.isEnabled) {
      throw new BadRequestException("Reservation system is not enabled");
    }

    // Validate end time > start time — compare in minutes (the regex permits
    // single-digit hours, where string compare is wrong).
    if (timeToMinutes(dto.endTime) <= timeToMinutes(dto.startTime)) {
      throw new BadRequestException("End time must be after start time");
    }

    // Every date rule below is about the restaurant's calendar and clock.
    // YYYY-MM-DD strings compare correctly as text.
    const now = new Date();
    const day = dto.date.slice(0, 10);
    const today = reservationToday(tenant.timezone, now);
    if (day < today) {
      throw new BadRequestException("Cannot book past dates");
    }

    if (settings.maxAdvanceDays) {
      const last = new Date(`${today}T00:00:00.000Z`);
      last.setUTCDate(last.getUTCDate() + settings.maxAdvanceDays);
      if (day > toDateKey(last)) {
        throw new BadRequestException(
          `Cannot book more than ${settings.maxAdvanceDays} days in advance`,
        );
      }
    }

    const startsIn =
      reservationInstant(day, dto.startTime, tenant.timezone).getTime() -
      now.getTime();
    if (startsIn < 0) {
      throw new BadRequestException("Reservation time is in the past");
    }
    // 0 means "no notice needed"; the check above is the floor.
    if (
      settings.minAdvanceBooking &&
      startsIn < settings.minAdvanceBooking * 60 * 1000
    ) {
      throw new BadRequestException(
        "Reservation time is too soon. Please book further in advance.",
      );
    }

    if (settings.operatingHours) {
      const hours = settings.operatingHours as any;
      if (hours[weekdayKey(day)]?.closed) {
        throw new BadRequestException("Restaurant is closed on this day");
      }
    }

    if (dto.guestCount > settings.maxGuestsPerReservation) {
      throw new BadRequestException(
        `Maximum guests per reservation is ${settings.maxGuestsPerReservation}`,
      );
    }

    // Check table capacity if tableId provided. We also load the table's
    // branchId so the new reservation row can inherit it (v3.0.0 strict).
    let resolvedBranchId: string | null = null;
    if (dto.tableId) {
      const table = await this.prisma.table.findFirst({
        where: { id: dto.tableId, tenantId },
      });
      if (!table) {
        throw new NotFoundException("Table not found");
      }
      if (dto.guestCount > table.capacity) {
        throw new BadRequestException(`Table capacity is ${table.capacity}`);
      }
      resolvedBranchId = table.branchId;
    }

    // Walk-in / no-table reservations still need a branchId (v3.0.0 strict
    // schema). This endpoint is @Public(), so there's no @CurrentScope —
    // resolvePublicBranchId() honors an explicit branchId on the DTO when
    // present (validated against THIS tenant + active) and otherwise falls
    // back to the tenant's oldest ACTIVE branch (the "Main" branch created
    // at tenant bootstrap). This is the SAME resolver the public
    // availability reads use, so what the guest saw as available matches
    // the branch the booking lands on.
    //
    // v3.0.1 audit follow-up (now resolved): a walk-in / no-table booking
    // honors an explicit dto.branchId (multi-branch picker), falling back to
    // the oldest-active branch only when none is supplied. The DTO now
    // declares branchId so the whitelisting ValidationPipe keeps it.
    if (!resolvedBranchId) {
      resolvedBranchId = await this.availability.resolvePublicBranchId(
        tenantId,
        dto.branchId,
      );

      // No explicit table assigned: the table-pick step is optional in the
      // public wizard, so a guest can submit a no-table booking for a party
      // larger than ANY physical table. Reject when guestCount exceeds the
      // branch's largest table capacity — no single table could ever seat the
      // party (mirrors the per-table capacity check above for assigned tables).
      //
      // BUT: only enforce this when the branch ACTUALLY HAS tables. A
      // reservation-enabled tenant that never defined tables (new tenants are
      // NOT auto-seeded any) reports maxCapacity=0, and guestCount is @Min(1) —
      // so an unconditional `guestCount > maxCapacity` guard rejects EVERY
      // no-table public booking, bricking the established walk-in / no-table
      // flow. When maxCapacity===0 (zero tables defined) table management is
      // not in use here, so fall back to prior behavior: the party size is
      // bounded only by settings.maxGuestsPerReservation, already enforced
      // above. The "no single table can seat this party" guard only applies
      // when tables exist and the party exceeds the largest.
      const largest = await this.prisma.table.aggregate({
        where: { tenantId, branchId: resolvedBranchId },
        _max: { capacity: true },
      });
      const maxCapacity = largest._max.capacity ?? 0;
      if (maxCapacity > 0 && dto.guestCount > maxCapacity) {
        throw new BadRequestException(
          `No table can seat a party of ${dto.guestCount}. The largest table seats ${maxCapacity}.`,
        );
      }
    }

    const status = settings.requireApproval
      ? ReservationStatus.PENDING
      : ReservationStatus.CONFIRMED;
    const confirmedAt = settings.requireApproval ? undefined : new Date();

    const reservation = await this.persistReservationWithConflictChecks(
      tenantId,
      {
        date: dto.date,
        startTime: dto.startTime,
        endTime: dto.endTime,
        guestCount: dto.guestCount,
        customerName: dto.customerName,
        customerPhone: dto.customerPhone,
        customerEmail: dto.customerEmail,
        notes: dto.notes,
        tableId: dto.tableId,
        // v3.0.0 — strict branch scope. Derived from the assigned table when
        // present, else the tenant's default (first-created) branch.
        branchId: resolvedBranchId!,
        status,
        confirmedAt,
        source: "ONLINE",
      },
      settings,
    );

    // Live event: a reservation was created (any source).
    await this.holdIfDue(tenantId, reservation);
    this.emitReservationNew(tenantId, resolvedBranchId!, reservation);

    // Notify admins
    try {
      await this.notificationsService.notifyAdmins(tenantId, {
        title:
          reservation.status === ReservationStatus.PENDING
            ? "Onay bekleyen rezervasyon"
            : "Yeni rezervasyon",
        message: `${dto.customerName}, ${dto.guestCount} kişi, ${shortDate(dto.date)} saat ${dto.startTime}`,
        type: NotificationType.RESERVATION,
        data: {
          reservationId: reservation.id,
          type: "new_reservation",
          action: "view_reservations",
        },
      });
    } catch (e) {
      this.logger.error(
        `Failed to send reservation notification: ${e.message}`,
      );
    }

    // Notify customer. Channel chosen at call time: email if the
    // customer left one and the emailOnReservationCreated toggle is on;
    // SMS otherwise (or as fallback when email send fails).
    // An auto-approved booking must not be told that it waits for approval.
    const event =
      reservation.status === ReservationStatus.CONFIRMED
        ? "confirmed"
        : "created";
    this.notifyCustomer(tenantId, event, {
      customerName: reservation.customerName,
      customerEmail: reservation.customerEmail,
      customerPhone: reservation.customerPhone,
      date: dto.date,
      startTime: dto.startTime,
      reservationNumber: reservation.reservationNumber,
    });

    return toGuestView(reservation);
  }

  /**
   * Staff-created reservation (phone booking or walk-in). Reuses the SAME
   * conflict-checked transactional core as the public create, but skips the
   * guest-facing gates (requireApproval → status starts CONFIRMED; and
   * minAdvanceBooking / maxAdvanceDays / operating-closed-day are staff
   * judgment). KEEPS end>start, table + largest-table capacity, and every
   * overlap check. endTime defaults to start + settings.defaultDuration.
   * `autoSeat` (walk-in) requires a table and immediately seats via seat()'s
   * guarded claim. WALKIN sends no customer notification; PHONE does.
   *
   * The controller enforces the reservationSystem plan gate (PlanFeatureGuard),
   * so — unlike the @Public create — no entitlement re-check is needed here.
   */
  async createStaffReservation(
    scope: BranchScope,
    dto: CreateStaffReservationDto,
  ) {
    await this.validateTenant(scope.tenantId);

    const settings = await this.settingsService.getOrCreate(scope.tenantId);
    if (!settings.isEnabled) {
      throw new BadRequestException("Reservation system is not enabled");
    }

    const source = dto.source ?? "PHONE";
    // Default the end to a full default-duration sitting when the caller
    // omitted it (quick phone/walk-in entry).
    const endTime =
      dto.endTime ?? addMinutesToTime(dto.startTime, settings.defaultDuration);

    // KEEP end>start (public parity). Compare in minutes, not as strings —
    // the DTO regex permits single-digit hours ("9:30"), and "10:30" <= "9:00"
    // is true lexically, which would reject valid windows and let inverted ones
    // ("10:00"→"9:30") slip past overlap detection.
    if (timeToMinutes(endTime) <= timeToMinutes(dto.startTime)) {
      throw new BadRequestException("End time must be after start time");
    }

    const customerName = dto.customerName?.trim() || "Misafir";

    if (dto.autoSeat && !dto.tableId) {
      throw new BadRequestException(
        "A table is required to seat a walk-in immediately",
      );
    }

    // The write lands in the caller's ACTIVE branch (scope.branchId), matching
    // the branch-scoped GET siblings; any tableId must belong to it. A
    // dto.branchId in the body is NOT trusted to redirect the write to another
    // branch (branch-scope integrity — see the mesh-write lesson); the field is
    // accepted for API symmetry with the public DTO but does not override scope.
    // Pinning to scope.branchId also keeps the autoSeat path's seat() re-read
    // (branchScope(scope)) in the SAME branch it was created in.
    const resolvedBranchId = scope.branchId;
    if (dto.tableId) {
      // KEEP the per-table capacity check (public parity), branch-scoped.
      const table = await this.prisma.table.findFirst({
        where: { id: dto.tableId, ...branchScope(scope) },
      });
      if (!table) {
        throw new NotFoundException("Table not found");
      }
      if (dto.guestCount > table.capacity) {
        throw new BadRequestException(`Table capacity is ${table.capacity}`);
      }
      if (dto.autoSeat && !isFreeFor(table)) {
        throw new BadRequestException("This table is not free right now");
      }
    } else {
      // Enforce the "no single table can seat this party" guard only when the
      // branch actually HAS tables (mirrors public create).
      const largest = await this.prisma.table.aggregate({
        where: { tenantId: scope.tenantId, branchId: resolvedBranchId },
        _max: { capacity: true },
      });
      const maxCapacity = largest._max.capacity ?? 0;
      if (maxCapacity > 0 && dto.guestCount > maxCapacity) {
        throw new BadRequestException(
          `No table can seat a party of ${dto.guestCount}. The largest table seats ${maxCapacity}.`,
        );
      }
    }

    // Staff bookings are confirmed on creation (no approval step).
    const reservation = await this.persistReservationWithConflictChecks(
      scope.tenantId,
      {
        date: dto.date,
        startTime: dto.startTime,
        endTime,
        guestCount: dto.guestCount,
        customerName,
        customerPhone: dto.customerPhone,
        customerEmail: dto.customerEmail,
        notes: dto.notes,
        adminNotes: dto.adminNotes,
        tableId: dto.tableId,
        branchId: resolvedBranchId,
        status: ReservationStatus.CONFIRMED,
        confirmedAt: new Date(),
        source,
      },
      settings,
    );

    if (!dto.autoSeat) await this.holdIfDue(scope.tenantId, reservation);

    // Live event: created (any source).
    this.emitReservationNew(scope.tenantId, resolvedBranchId, reservation);

    // Walk-in immediate seat: reuse the SAME status-guarded claim seat() uses
    // (CONFIRMED → SEATED, table → OCCUPIED, floor:layout-updated emit). seat()
    // also emits reservation:updated for the SEATED transition.
    let result = reservation;
    if (dto.autoSeat) {
      result = await this.seat(scope, reservation.id);
    }

    // Notify admins so other managers / branches see the new booking. Deep-link
    // action lets the bell click navigate to the reservations view (B5).
    try {
      await this.notificationsService.notifyAdmins(scope.tenantId, {
        title:
          reservation.status === ReservationStatus.PENDING
            ? "Onay bekleyen rezervasyon"
            : "Yeni rezervasyon",
        message: `${customerName}, ${dto.guestCount} kişi, ${shortDate(dto.date)} saat ${dto.startTime}`,
        type: NotificationType.RESERVATION,
        data: {
          reservationId: reservation.id,
          type: "new_reservation",
          action: "view_reservations",
        },
      });
    } catch (e) {
      this.logger.error(
        `Failed to send reservation notification: ${e.message}`,
      );
    }

    // Customer notification: WALKIN gets none (they're already here). PHONE
    // gets the confirmation (the booking is CONFIRMED on creation).
    if (source === "PHONE") {
      this.notifyCustomer(scope.tenantId, "confirmed", {
        customerName: reservation.customerName,
        customerEmail: reservation.customerEmail,
        customerPhone: reservation.customerPhone,
        date: dto.date,
        startTime: dto.startTime,
        reservationNumber: reservation.reservationNumber,
      });
    }

    return result;
  }

  /**
   * Shared conflict-checked transactional persist for BOTH create paths
   * (public + staff). Serializable isolation so the overlap/capacity checks +
   * insert are atomic; a small retry loop rides the reservation-number unique
   * index race (P2002) and Postgres serialization failures (P2034).
   *
   * Table path: reject on any time overlap with a PENDING/CONFIRMED/SEATED row
   * on that table. No-table path: when the branch has ≥1 table, take the
   * smallest free one that seats the party (freeTablesFor) and reject when none
   * is left; when the branch has 0 tables, fall back to a slot cap.
   */
  private async persistReservationWithConflictChecks(
    tenantId: string,
    input: PersistReservationInput,
    settings: { maxReservationsPerSlot: number | null },
  ): Promise<any> {
    const MAX_NUMBER_RETRIES = 5;
    let reservation: any;
    for (let attempt = 0; attempt < MAX_NUMBER_RETRIES; attempt++) {
      try {
        reservation = await this.prisma.$transaction(
          async (tx) => {
            const requestStart = timeToMinutes(input.startTime);
            const requestEnd = timeToMinutes(input.endTime);
            let tableId = input.tableId || null;

            if (input.tableId) {
              // Explicit table: reject on any overlapping row on that table.
              const existingTableReservations = await tx.reservation.findMany({
                where: {
                  tenantId,
                  tableId: input.tableId,
                  date: new Date(input.date),
                  status: {
                    in: [
                      ReservationStatus.PENDING,
                      ReservationStatus.CONFIRMED,
                      ReservationStatus.SEATED,
                    ],
                  },
                },
              });
              for (const res of existingTableReservations) {
                const resStart = timeToMinutes(res.startTime);
                const resEnd = timeToMinutes(res.endTime);
                if (requestStart < resEnd && requestEnd > resStart) {
                  throw new BadRequestException(
                    "This table is already reserved for the selected time period",
                  );
                }
              }
            } else {
              // B1: no explicit table. Close the "same place reserved
              // repeatedly" hole — a no-table request used to skip every
              // overlap check, so unlimited PENDING rows could pile onto the
              // same slot.
              const branchTables = await tx.table.findMany({
                where: { tenantId, branchId: input.branchId },
                select: { id: true, capacity: true },
              });

              if (branchTables.length === 0) {
                // Zero physical tables ⇒ table management not in use here. Cap
                // the slot so it can't be booked without limit. The settings
                // page stores "unlimited" as 0: that is no cap of its own, not
                // a cap of zero bookings.
                const cap = settings.maxReservationsPerSlot || DEFAULT_SLOT_CAP;
                const slotCount = await tx.reservation.count({
                  where: {
                    tenantId,
                    branchId: input.branchId,
                    date: new Date(input.date),
                    startTime: input.startTime,
                    status: {
                      in: [
                        ReservationStatus.PENDING,
                        ReservationStatus.CONFIRMED,
                        ReservationStatus.SEATED,
                      ],
                    },
                  },
                });
                if (slotCount >= cap) {
                  throw new BadRequestException(
                    "This time slot is fully booked",
                  );
                }
              } else {
                // "Any table" means the restaurant picks, so pick: the smallest
                // free table that seats the party. Without one the booking had
                // no place on the floor plan and nothing held a table for it.
                const overlappingRows = await tx.reservation.findMany({
                  where: {
                    tenantId,
                    branchId: input.branchId,
                    date: new Date(input.date),
                    status: {
                      in: [
                        ReservationStatus.PENDING,
                        ReservationStatus.CONFIRMED,
                        ReservationStatus.SEATED,
                      ],
                    },
                  },
                  select: { tableId: true, startTime: true, endTime: true },
                });
                const [best] = freeTablesFor(
                  branchTables,
                  overlappingRows,
                  input.guestCount,
                  requestStart,
                  requestEnd,
                );
                if (!best) {
                  throw new BadRequestException(
                    "No free table is available for the selected time period",
                  );
                }
                tableId = best.id;
              }
            }

            // Slot cap (applies to every path when the tenant set it). Branch-
            // scoped to match getAvailableSlots' per-branch count.
            if (settings.maxReservationsPerSlot) {
              const existingCount = await tx.reservation.count({
                where: {
                  tenantId,
                  branchId: input.branchId,
                  date: new Date(input.date),
                  startTime: input.startTime,
                  status: {
                    in: [
                      ReservationStatus.PENDING,
                      ReservationStatus.CONFIRMED,
                      ReservationStatus.SEATED,
                    ],
                  },
                },
              });
              if (existingCount >= settings.maxReservationsPerSlot) {
                throw new BadRequestException("This time slot is fully booked");
              }
            }

            // Duplicate reservation check: same customer + day + slot. Bucket
            // by the contact channel actually supplied — a null customerKey
            // (WALKIN with no contact) skips it rather than matching every row.
            const customerKey = input.customerPhone
              ? { customerPhone: input.customerPhone }
              : input.customerEmail
                ? { customerEmail: input.customerEmail }
                : null;
            if (customerKey) {
              const existingDuplicate = await tx.reservation.findFirst({
                where: {
                  tenantId,
                  ...customerKey,
                  date: new Date(input.date),
                  startTime: input.startTime,
                  status: {
                    in: [
                      ReservationStatus.PENDING,
                      ReservationStatus.CONFIRMED,
                    ],
                  },
                },
              });
              if (existingDuplicate) {
                throw new BadRequestException(
                  "You already have a reservation for this time slot",
                );
              }
            }

            // Allocate number INSIDE the tx so the "max seen" scan sees
            // concurrent uncommitted inserts (the loser aborts under SERIALIZABLE).
            const reservationNumber = await this.generateReservationNumber(
              tenantId,
              input.date,
              tx,
            );

            return tx.reservation.create({
              data: {
                reservationNumber,
                date: new Date(input.date),
                startTime: input.startTime,
                endTime: input.endTime,
                guestCount: input.guestCount,
                customerName: input.customerName,
                customerPhone: input.customerPhone,
                customerEmail: input.customerEmail,
                notes: input.notes,
                adminNotes: input.adminNotes,
                tableId,
                tenantId,
                branchId: input.branchId,
                status: input.status,
                confirmedAt: input.confirmedAt,
                source: input.source,
              },
              include: { table: true },
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        break;
      } catch (err) {
        // P2002 on reservationNumber OR Postgres SERIALIZATION_FAILURE
        // (40001 via P2034 in Prisma) — retry with a fresh sequence.
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          (err.code === "P2002" || err.code === "P2034")
        ) {
          continue;
        }
        throw err;
      }
    }
    if (!reservation) {
      throw new ConflictException(
        "Could not allocate a reservation number — please retry",
      );
    }
    return reservation;
  }

  async findAll(scope: BranchScope, query: ReservationQueryDto) {
    // v3.0.0 — branchScope(scope) spreads `{ tenantId, branchId }`. Pre-v3
    // this filtered by tenantId only; MANAGER on branch A could read
    // branch B's reservation list, which the v3 audit flagged.
    const where: any = { ...branchScope(scope) };

    if (query.date) {
      // Single-day filter wins for back-compat when both are supplied.
      where.date = new Date(query.date);
    } else if (query.dateFrom || query.dateTo) {
      // Inclusive range. @db.Date rows are stored at UTC midnight, so anchoring
      // both bounds at UTC midnight makes `lte dateTo` include the whole dateTo
      // day (its rows key exactly to that midnight).
      const range: { gte?: Date; lte?: Date } = {};
      if (query.dateFrom) {
        range.gte = new Date(`${query.dateFrom.slice(0, 10)}T00:00:00.000Z`);
      }
      if (query.dateTo) {
        range.lte = new Date(`${query.dateTo.slice(0, 10)}T00:00:00.000Z`);
      }
      where.date = range;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.tableId) {
      where.tableId = query.tableId;
    }

    if (query.search) {
      where.OR = [
        { customerName: { contains: query.search, mode: "insensitive" } },
        { customerPhone: { contains: query.search } },
        { reservationNumber: { contains: query.search, mode: "insensitive" } },
      ];
    }

    const page = query.page || 1;
    const limit = query.limit || 50;
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.reservation.findMany({
        where,
        include: { table: true },
        orderBy: [{ date: "asc" }, { startTime: "asc" }],
        skip,
        take: limit,
      }),
      this.prisma.reservation.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /** Today at the restaurant, as the UTC midnight `@db.Date` columns hold. */
  private async today(tenantId: string): Promise<string> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    return reservationToday(tenant?.timezone);
  }

  /**
   * Count of PENDING reservations from today onward — drives the sidebar
   * "needs approval" badge. Branch-scoped exactly like findAll. `date >= today`
   * is the restaurant's own today, keyed at UTC midnight like the @db.Date
   * column is stored.
   */
  async getPendingCount(scope: BranchScope): Promise<{ count: number }> {
    const count = await this.prisma.reservation.count({
      where: {
        ...branchScope(scope),
        status: ReservationStatus.PENDING,
        date: {
          gte: new Date(`${await this.today(scope.tenantId)}T00:00:00.000Z`),
        },
      },
    });
    return { count };
  }

  async findOne(scope: BranchScope, id: string) {
    const reservation = await this.prisma.reservation.findFirst({
      where: { id, ...branchScope(scope) },
      include: { table: true },
    });

    if (!reservation) {
      throw new NotFoundException("Reservation not found");
    }

    return reservation;
  }

  async getStats(scope: BranchScope, date?: string) {
    // Keyed at UTC midnight, which is how the @db.Date column is stored.
    const ymd = date ? date.slice(0, 10) : await this.today(scope.tenantId);
    const startOfDay = new Date(`${ymd}T00:00:00.000Z`);
    if (Number.isNaN(startOfDay.getTime())) {
      throw new BadRequestException("Invalid date");
    }

    const reservations = await this.prisma.reservation.findMany({
      where: { ...branchScope(scope), date: startOfDay },
    });

    return {
      total: reservations.length,
      pending: reservations.filter(
        (r) => r.status === ReservationStatus.PENDING,
      ).length,
      confirmed: reservations.filter(
        (r) => r.status === ReservationStatus.CONFIRMED,
      ).length,
      seated: reservations.filter((r) => r.status === ReservationStatus.SEATED)
        .length,
      completed: reservations.filter(
        (r) => r.status === ReservationStatus.COMPLETED,
      ).length,
      cancelled: reservations.filter(
        (r) => r.status === ReservationStatus.CANCELLED,
      ).length,
      noShow: reservations.filter((r) => r.status === ReservationStatus.NO_SHOW)
        .length,
      rejected: reservations.filter(
        (r) => r.status === ReservationStatus.REJECTED,
      ).length,
    };
  }

  async update(scope: BranchScope, id: string, dto: UpdateReservationDto) {
    const reservation = await this.findOne(scope, id);

    // [M22] Validate any incoming tableId against the caller's scope before
    // writing, mirroring createPublicReservation. The table FK is
    // tenant-agnostic, so without this an ADMIN/MANAGER scoped to branch A
    // could PATCH tableId to a table belonging to branch B / another tenant —
    // the write would succeed (leaving branchId stale/inconsistent) and the
    // include:{table:true} response would leak the foreign table's fields.
    // branchScope(scope) pins (tenantId, branchId), so a found table is
    // guaranteed in the SAME tenant AND branch as the reservation — no
    // branchId rewrite is needed (and must NOT be allowed, lest a foreign
    // branchId leak in). This also keeps the overlap query (which already
    // filters by branchScope) accurate.
    //
    // A changed party size is checked against the table it keeps, too.
    const nextTableId =
      dto.tableId === undefined ? reservation.tableId : dto.tableId || null;
    if (
      nextTableId &&
      (nextTableId !== reservation.tableId ||
        (dto.guestCount !== undefined &&
          dto.guestCount !== reservation.guestCount))
    ) {
      const table = await this.prisma.table.findFirst({
        where: { id: nextTableId, ...branchScope(scope) },
      });
      if (!table) {
        throw new NotFoundException("Table not found");
      }
      // Keep guestCount within the new table's capacity, using the effective
      // guest count (incoming dto value, else the existing row).
      const effectiveGuestCount = dto.guestCount ?? reservation.guestCount;
      if (effectiveGuestCount > table.capacity) {
        throw new BadRequestException(`Table capacity is ${table.capacity}`);
      }
    }

    const data: any = { ...dto };
    if (dto.tableId !== undefined) data.tableId = nextTableId;
    // An emptied table field reads "any table" on the form: pick one, the way
    // a new booking does.
    const pickTable = dto.tableId !== undefined && !nextTableId;
    if (dto.date) {
      data.date = new Date(dto.date);
    }

    // Check table time overlap if relevant fields are changing
    const effectiveTableId = nextTableId;
    const effectiveDate = dto.date ?? reservation.date;
    const effectiveStartTime = dto.startTime ?? reservation.startTime;
    const effectiveEndTime = dto.endTime ?? reservation.endTime;

    if (
      (dto.startTime !== undefined || dto.endTime !== undefined) &&
      timeToMinutes(effectiveEndTime) <= timeToMinutes(effectiveStartTime)
    ) {
      throw new BadRequestException("End time must be after start time");
    }

    const needsOverlapCheck =
      !!effectiveTableId &&
      (dto.tableId !== undefined ||
        dto.date !== undefined ||
        dto.startTime !== undefined ||
        dto.endTime !== undefined);

    // Serializable so the overlap-check + update is atomic — mirrors
    // createPublicReservation. Without it two concurrent PATCHes onto the same
    // table/time both read "no conflict" and both commit (double-booking).
    // Retry on the 40001/P2034 serialization failure a conflict raises.
    const MAX_RETRIES = 5;
    let lastErr: unknown;
    let result: any;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        result = await this.prisma.$transaction(
          async (tx) => {
            if (needsOverlapCheck) {
              const existingTableReservations = await tx.reservation.findMany({
                where: {
                  ...branchScope(scope),
                  tableId: effectiveTableId,
                  date: new Date(
                    effectiveDate instanceof Date
                      ? effectiveDate.toISOString().split("T")[0]
                      : effectiveDate,
                  ),
                  status: {
                    in: [
                      ReservationStatus.PENDING,
                      ReservationStatus.CONFIRMED,
                      ReservationStatus.SEATED,
                    ],
                  },
                  id: { not: id },
                },
              });

              const requestStart = timeToMinutes(effectiveStartTime);
              const requestEnd = timeToMinutes(effectiveEndTime);

              for (const res of existingTableReservations) {
                const resStart = timeToMinutes(res.startTime);
                const resEnd = timeToMinutes(res.endTime);
                if (requestStart < resEnd && requestEnd > resStart) {
                  throw new BadRequestException(
                    "This table is already reserved for the selected time period",
                  );
                }
              }
            }

            if (pickTable) {
              const tables = await tx.table.findMany({
                where: branchScope(scope),
                select: { id: true, capacity: true },
              });
              if (tables.length > 0) {
                const day = toDateKey(effectiveDate);
                const booked = await tx.reservation.findMany({
                  where: {
                    ...branchScope(scope),
                    date: new Date(day),
                    status: {
                      in: [
                        ReservationStatus.PENDING,
                        ReservationStatus.CONFIRMED,
                        ReservationStatus.SEATED,
                      ],
                    },
                    id: { not: id },
                  },
                  select: { tableId: true, startTime: true, endTime: true },
                });
                const [best] = freeTablesFor(
                  tables,
                  booked,
                  dto.guestCount ?? reservation.guestCount,
                  timeToMinutes(effectiveStartTime),
                  timeToMinutes(effectiveEndTime),
                );
                if (!best) {
                  throw new BadRequestException(
                    "No free table is available for the selected time period",
                  );
                }
                data.tableId = best.id;
              }
            }

            // Moving a party that already sits: the new table has to be free,
            // and a bill moves on the till (which takes the reservation along).
            const movesTo =
              reservation.status === ReservationStatus.SEATED &&
              (data.tableId ?? reservation.tableId) !== reservation.tableId
                ? (data.tableId as string)
                : null;
            if (movesTo) {
              const bills = reservation.tableId
                ? await tx.order.count({
                    where: {
                      tableId: reservation.tableId,
                      ...branchScope(scope),
                      status: { notIn: ["PAID", "CANCELLED"] },
                    },
                  })
                : 0;
              if (bills > 0) {
                throw new BadRequestException(
                  "This party has an open bill; move the table on the till",
                );
              }
              const taken = await tx.table.updateMany({
                where: {
                  id: movesTo,
                  ...branchScope(scope),
                  OR: [
                    { status: TableStatus.AVAILABLE },
                    {
                      status: TableStatus.RESERVED,
                      reservationHoldId: null,
                    },
                  ],
                },
                data: { status: TableStatus.OCCUPIED, reservationHoldId: null },
              });
              if (taken.count === 0) {
                throw new BadRequestException(
                  "This table is not free right now",
                );
              }
            }

            return tx.reservation.update({
              where: { id: reservation.id },
              data,
              include: { table: true },
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        break;
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2034"
        ) {
          lastErr = err;
          continue; // serialization conflict — retry with a fresh read
        }
        throw err;
      }
    }
    if (!result) throw lastErr;

    // The table it left (or held for the old time) goes back into service, and
    // the one it has now is held if the party is due.
    const moved = (result.tableId ?? null) !== (reservation.tableId ?? null);
    await this.prisma.$transaction(async (tx) => {
      if (
        moved &&
        reservation.tableId &&
        reservation.status === ReservationStatus.SEATED
      ) {
        await settleTable(tx, reservation.tableId, scope.tenantId);
      }
      await this.releaseHold(tx, reservation.id, scope.tenantId);
    });
    await this.holdIfDue(scope.tenantId, result);
    if (
      moved ||
      dto.date !== undefined ||
      dto.startTime !== undefined ||
      dto.endTime !== undefined
    ) {
      this.emitFloorRefresh(scope.tenantId, scope.branchId);
    }
    this.emitReservationUpdated(scope.tenantId, scope.branchId, result);
    return result;
  }

  async confirm(scope: BranchScope, id: string, userId: string) {
    const reservation = await this.findOne(scope, id);

    if (reservation.status !== ReservationStatus.PENDING) {
      throw new BadRequestException(
        "Only pending reservations can be confirmed",
      );
    }

    // Status-guarded claim: a concurrent reject/cancel that already moved the
    // row out of PENDING makes this a no-op (count 0) → 409, instead of a
    // read-then-write that would silently resurrect a rejected booking as
    // CONFIRMED.
    const claim = await this.prisma.reservation.updateMany({
      where: {
        id: reservation.id,
        ...branchScope(scope),
        status: ReservationStatus.PENDING,
      },
      data: {
        status: ReservationStatus.CONFIRMED,
        confirmedAt: new Date(),
        confirmedById: userId,
      },
    });
    if (claim.count === 0) {
      throw new ConflictException(
        "Reservation was already updated; please refresh",
      );
    }
    if (await this.holdIfDue(scope.tenantId, reservation)) {
      this.emitFloorRefresh(scope.tenantId, scope.branchId);
    }
    const updated = await this.prisma.reservation.findFirstOrThrow({
      where: { id: reservation.id, ...branchScope(scope) },
      include: { table: true },
    });

    this.emitReservationUpdated(scope.tenantId, scope.branchId, updated);

    // Notify admins about confirmation
    try {
      await this.notificationsService.notifyAdmins(scope.tenantId, {
        title: "Rezervasyon onaylandı",
        message: `${reservation.customerName}, ${shortDate(reservation.date)} saat ${reservation.startTime}`,
        type: NotificationType.RESERVATION,
        data: {
          reservationId: reservation.id,
          type: "reservation_confirmed",
          action: "view_reservations",
        },
      });
    } catch (e) {
      this.logger.error(
        `Failed to send confirmation notification: ${e.message}`,
      );
    }

    // Notify customer (email-first, SMS-fallback).
    const dateStr =
      reservation.date instanceof Date
        ? reservation.date.toISOString().split("T")[0]
        : String(reservation.date);
    this.notifyCustomer(scope.tenantId, "confirmed", {
      customerName: reservation.customerName,
      customerEmail: reservation.customerEmail,
      customerPhone: reservation.customerPhone,
      date: dateStr,
      startTime: reservation.startTime,
      reservationNumber: reservation.reservationNumber,
    });

    return updated;
  }

  async reject(scope: BranchScope, id: string, rejectionReason?: string) {
    const reservation = await this.findOne(scope, id);

    if (
      ![ReservationStatus.PENDING, ReservationStatus.CONFIRMED].includes(
        reservation.status as ReservationStatus,
      )
    ) {
      throw new BadRequestException("This reservation cannot be rejected");
    }

    // Status-guarded claim first, so a concurrent confirm/seat/cancel can't be
    // clobbered (count 0 → 409). Only the winner then frees the table.
    await this.withTable(reservation, async (tx) => {
      const claim = await tx.reservation.updateMany({
        where: {
          id: reservation.id,
          ...branchScope(scope),
          status: {
            in: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED],
          },
        },
        data: { status: ReservationStatus.REJECTED, rejectionReason },
      });
      if (claim.count === 0) {
        throw new ConflictException(
          "Reservation was already updated; please refresh",
        );
      }
      await this.releaseHold(tx, reservation.id, scope.tenantId);
    });

    if (reservation.tableId) {
      this.emitFloorRefresh(scope.tenantId, scope.branchId);
    }

    const updated = await this.prisma.reservation.findFirstOrThrow({
      where: { id: reservation.id, ...branchScope(scope) },
      include: { table: true },
    });

    this.emitReservationUpdated(scope.tenantId, scope.branchId, updated);

    // Notify admins about rejection
    try {
      await this.notificationsService.notifyAdmins(scope.tenantId, {
        title: "Rezervasyon reddedildi",
        message: `${reservation.customerName}, ${shortDate(reservation.date)} saat ${reservation.startTime}`,
        type: NotificationType.RESERVATION,
        data: {
          reservationId: reservation.id,
          type: "reservation_rejected",
          action: "view_reservations",
        },
      });
    } catch (e) {
      this.logger.error(`Failed to send rejection notification: ${e.message}`);
    }

    // Notify customer (email-first, SMS-fallback). reservationNumber
    // is required by the email template even though the legacy SMS
    // string doesn't use it; passing both keeps both channels happy.
    const rejectDateStr =
      reservation.date instanceof Date
        ? reservation.date.toISOString().split("T")[0]
        : String(reservation.date);
    this.notifyCustomer(scope.tenantId, "rejected", {
      customerName: reservation.customerName,
      customerEmail: reservation.customerEmail,
      customerPhone: reservation.customerPhone,
      date: rejectDateStr,
      startTime: reservation.startTime,
      reservationNumber: reservation.reservationNumber,
      reason: rejectionReason,
    });

    return updated;
  }

  async seat(scope: BranchScope, id: string, tableId?: string) {
    const reservation = await this.findOne(scope, id);

    // The scheduler marks a party that is half an hour late as a no-show. When
    // they do walk in later that day they are still that booking.
    const cameLate =
      reservation.status === ReservationStatus.NO_SHOW &&
      toDateKey(reservation.date) === (await this.today(scope.tenantId));
    if (reservation.status !== ReservationStatus.CONFIRMED && !cameLate) {
      throw new BadRequestException(
        "Only confirmed reservations can be seated",
      );
    }

    // The host may seat the party somewhere else than planned (or the booking
    // never had a table): take that table, if it is free or held for them.
    const seatAt = tableId || reservation.tableId;
    await this.withTable(
      reservation,
      async (tx) => {
        const table = seatAt
          ? await tx.table.findFirst({
              where: { id: seatAt, ...branchScope(scope) },
            })
          : null;
        if (seatAt && !table) {
          throw new NotFoundException("Table not found");
        }
        if (
          table &&
          !isFreeFor(table, reservation.id) &&
          !(await this.alreadySitsThere(tx, reservation, table, tableId))
        ) {
          throw new BadRequestException("This table is not free right now");
        }

        // Status-guarded claim: only the caller that still sees CONFIRMED wins
        // (count 1); a concurrent cancel/seat makes this a no-op → 409.
        const claim = await tx.reservation.updateMany({
          where: {
            id: reservation.id,
            ...branchScope(scope),
            status: reservation.status,
          },
          data: {
            status: ReservationStatus.SEATED,
            seatedAt: new Date(),
            ...(seatAt !== reservation.tableId && { tableId: seatAt }),
          },
        });
        if (claim.count === 0) {
          throw new ConflictException(
            "Reservation was already updated; please refresh",
          );
        }

        if (seatAt) {
          await tx.table.updateMany({
            where: { id: seatAt, ...branchScope(scope) },
            data: { status: TableStatus.OCCUPIED, reservationHoldId: null },
          });
        }
        // Seated elsewhere: the planned table goes back into service.
        await this.releaseHold(tx, reservation.id, scope.tenantId);

        if (cameLate) {
          // The no-show kept their deposit; they came, so it counts again.
          await tx.reservation.updateMany({
            where: {
              id: reservation.id,
              ...branchScope(scope),
              depositStatus: "FORFEITED",
            },
            data: { depositStatus: "HELD", depositSettledAt: null },
          });
        }
      },
      seatAt,
    );
    if (seatAt) this.emitFloorRefresh(scope.tenantId, scope.branchId);

    const seated = await this.prisma.reservation.findFirstOrThrow({
      where: { id: reservation.id, ...branchScope(scope) },
      include: { table: true },
    });
    this.emitReservationUpdated(scope.tenantId, scope.branchId, seated);
    return seated;
  }

  /**
   * The party was served before the host marked it as arrived: its bill is
   * already open at the very table it had booked. Only when the host names that
   * table, and nobody else was seated there.
   */
  private async alreadySitsThere(
    tx: Prisma.TransactionClient,
    reservation: { id: string; tableId: string | null },
    table: { id: string; status: string },
    askedFor?: string,
  ): Promise<boolean> {
    if (
      askedFor !== reservation.tableId ||
      table.status !== TableStatus.OCCUPIED
    ) {
      return false;
    }
    const others = await tx.reservation.count({
      where: { tableId: table.id, id: { not: reservation.id }, ...seatedNow() },
    });
    return others === 0;
  }

  /**
   * One transaction for a reservation's step and what it does to its table.
   * The table is locked before the reservation, as the till does it.
   */
  private withTable<T>(
    reservation: { tenantId: string; tableId: string | null },
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    otherTableId?: string | null,
  ): Promise<T> {
    const tables = [...new Set([reservation.tableId, otherTableId])]
      .filter((id): id is string => !!id)
      .sort();
    return this.prisma.$transaction(async (tx) => {
      for (const id of tables) await lockTable(tx, id, reservation.tenantId);
      return work(tx);
    });
  }

  /** Let go of the tables kept for this reservation, now that it changed. */
  private async releaseHold(
    tx: Prisma.TransactionClient,
    reservationId: string,
    tenantId: string,
  ) {
    const held = await tx.table.findMany({
      where: { reservationHoldId: reservationId, tenantId },
      select: { id: true },
    });
    for (const table of held) await settleTable(tx, table.id, tenantId);
  }

  /**
   * A booking confirmed for right about now takes its table at once instead of
   * at the next five-minute tick. True when the table changed.
   */
  private async holdIfDue(
    tenantId: string,
    reservation: { tableId?: string | null },
  ): Promise<boolean> {
    const tableId = reservation.tableId;
    if (!tableId) return false;
    return this.prisma.$transaction(async (tx) => {
      const free = await tx.table.findFirst({
        where: { id: tableId, tenantId, status: TableStatus.AVAILABLE },
        select: { id: true },
      });
      if (!free) return false;
      return (
        (await settleTable(tx, tableId, tenantId)) !== TableStatus.AVAILABLE
      );
    });
  }

  async complete(scope: BranchScope, id: string) {
    const reservation = await this.findOne(scope, id);

    if (reservation.status !== ReservationStatus.SEATED) {
      throw new BadRequestException(
        "Only seated reservations can be completed",
      );
    }

    // Status-guarded claim first (count 0 → 409 on a concurrent transition),
    // then free the table — only the winner touches it.
    await this.withTable(reservation, async (tx) => {
      const claim = await tx.reservation.updateMany({
        where: {
          id: reservation.id,
          ...branchScope(scope),
          status: ReservationStatus.SEATED,
        },
        data: {
          status: ReservationStatus.COMPLETED,
          completedAt: new Date(),
        },
      });
      if (claim.count === 0) {
        throw new ConflictException(
          "Reservation was already updated; please refresh",
        );
      }
      if (reservation.tableId) {
        await settleTable(tx, reservation.tableId, scope.tenantId);
      }
    });

    if (reservation.tableId) {
      this.emitFloorRefresh(scope.tenantId, scope.branchId);
    }

    const completed = await this.prisma.reservation.findFirstOrThrow({
      where: { id: reservation.id, ...branchScope(scope) },
      include: { table: true },
    });
    this.emitReservationUpdated(scope.tenantId, scope.branchId, completed);
    return completed;
  }

  async noShow(scope: BranchScope, id: string) {
    const reservation = await this.findOne(scope, id);

    if (
      ![ReservationStatus.CONFIRMED, ReservationStatus.PENDING].includes(
        reservation.status as ReservationStatus,
      )
    ) {
      throw new BadRequestException(
        "This reservation cannot be marked as no-show",
      );
    }

    // Status-guarded claim first so a concurrent seat/cancel can't be
    // clobbered (count 0 → 409); only the winner then releases the hold.
    await this.withTable(reservation, async (tx) => {
      const claim = await tx.reservation.updateMany({
        where: {
          id: reservation.id,
          ...branchScope(scope),
          status: {
            in: [ReservationStatus.CONFIRMED, ReservationStatus.PENDING],
          },
        },
        data: { status: ReservationStatus.NO_SHOW },
      });
      if (claim.count === 0) {
        throw new ConflictException(
          "Reservation was already updated; please refresh",
        );
      }
      await this.releaseHold(tx, reservation.id, scope.tenantId);
    });

    // A held deposit (kapora) is kept on a no-show — that is what it is for.
    // A manager can still refund it from the reservation afterwards.
    await this.prisma.reservation.updateMany({
      where: {
        id: reservation.id,
        ...branchScope(scope),
        depositStatus: "HELD",
      },
      data: { depositStatus: "FORFEITED", depositSettledAt: new Date() },
    });

    if (reservation.tableId) {
      this.emitFloorRefresh(scope.tenantId, scope.branchId);
    }

    const noShowed = await this.prisma.reservation.findFirstOrThrow({
      where: { id: reservation.id, ...branchScope(scope) },
      include: { table: true },
    });
    this.emitReservationUpdated(scope.tenantId, scope.branchId, noShowed);
    return noShowed;
  }

  async cancel(scope: BranchScope, id: string, cancelledBy?: string) {
    const reservation = await this.findOne(scope, id);

    if (
      [
        ReservationStatus.COMPLETED,
        ReservationStatus.CANCELLED,
        ReservationStatus.NO_SHOW,
      ].includes(reservation.status as ReservationStatus)
    ) {
      throw new BadRequestException("This reservation cannot be cancelled");
    }

    // Status-guarded claim first (count 0 → 409 if a concurrent
    // seat/complete/no-show/cancel already moved the row), so the cancel can't
    // clobber another transition and only the winner frees the table.
    await this.withTable(reservation, async (tx) => {
      const claim = await tx.reservation.updateMany({
        where: {
          id: reservation.id,
          ...branchScope(scope),
          status: {
            in: [
              ReservationStatus.PENDING,
              ReservationStatus.CONFIRMED,
              ReservationStatus.SEATED,
            ],
          },
        },
        data: {
          status: ReservationStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledBy,
        },
      });
      if (claim.count === 0) {
        throw new ConflictException(
          "Reservation was already updated; please refresh",
        );
      }
      if (
        reservation.status === ReservationStatus.SEATED &&
        reservation.tableId
      ) {
        await settleTable(tx, reservation.tableId, scope.tenantId);
      } else {
        await this.releaseHold(tx, reservation.id, scope.tenantId);
      }
    });

    if (reservation.tableId) {
      this.emitFloorRefresh(scope.tenantId, scope.branchId);
    }

    const cancelled = await this.prisma.reservation.findFirstOrThrow({
      where: { id: reservation.id, ...branchScope(scope) },
      include: { table: true },
    });

    this.emitReservationUpdated(scope.tenantId, scope.branchId, cancelled);

    // Notify customer (email-first, SMS-fallback).
    const cancelDateStr =
      reservation.date instanceof Date
        ? reservation.date.toISOString().split("T")[0]
        : String(reservation.date);
    this.notifyCustomer(scope.tenantId, "cancelled", {
      customerName: reservation.customerName,
      customerEmail: reservation.customerEmail,
      customerPhone: reservation.customerPhone,
      date: cancelDateStr,
      startTime: reservation.startTime,
      reservationNumber: reservation.reservationNumber,
    });

    return cancelled;
  }

  async cancelPublic(
    tenantId: string,
    id: string,
    proof: {
      customerPhone?: string;
      customerEmail?: string;
      reservationNumber: string;
    },
  ) {
    const tenant = await this.validateTenant(tenantId);

    const matched = await this.prisma.reservation.findFirst({
      where: {
        id,
        tenantId,
        ...guestContact(proof.customerPhone ?? proof.customerEmail),
        reservationNumber: proof.reservationNumber,
      },
    });
    if (!matched) {
      throw new NotFoundException("Reservation not found");
    }

    // Customer-facing cancel path — no BranchScope (anonymous caller).
    // The (id, tenantId, phone, reservationNumber) compound above
    // already proves the customer owns this row; re-loading by
    // (id, tenantId) is sufficient.
    const reservation = await this.prisma.reservation.findFirst({
      where: { id, tenantId },
      include: { table: true },
    });
    if (!reservation) {
      throw new NotFoundException("Reservation not found");
    }
    const settings = await this.settingsService.getOrCreate(tenantId);

    if (!settings.allowCancellation) {
      throw new BadRequestException("Cancellation is not allowed");
    }

    if (
      ![ReservationStatus.PENDING, ReservationStatus.CONFIRMED].includes(
        reservation.status as ReservationStatus,
      )
    ) {
      throw new BadRequestException("This reservation cannot be cancelled");
    }

    if (!isBeforeCancelDeadline(reservation, settings, tenant.timezone)) {
      throw new BadRequestException("Cancellation deadline has passed");
    }

    // Status-guarded claim first (count 0 → 409) so a customer cancel racing a
    // staff confirm/seat/cancel can't clobber it; only the winner frees the
    // table. Scoped by tenantId (anonymous path — ownership already proven by
    // the phone + reservationNumber match above).
    await this.withTable(reservation, async (tx) => {
      const claim = await tx.reservation.updateMany({
        where: {
          id: reservation.id,
          tenantId,
          status: {
            in: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED],
          },
        },
        data: {
          status: ReservationStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelledBy: "CUSTOMER",
        },
      });
      if (claim.count === 0) {
        throw new ConflictException(
          "Reservation was already updated; please refresh",
        );
      }
      await this.releaseHold(tx, reservation.id, tenantId);
    });

    if (reservation.tableId) {
      this.emitFloorRefresh(tenantId, reservation.branchId);
    }

    const updated = await this.prisma.reservation.findFirstOrThrow({
      where: { id: reservation.id, tenantId },
      include: { table: true },
    });

    // Anonymous path — no BranchScope; use the row's own branchId for the room.
    this.emitReservationUpdated(tenantId, reservation.branchId, updated);

    // Notify admins about customer cancellation
    try {
      await this.notificationsService.notifyAdmins(tenantId, {
        title: "Müşteri rezervasyonunu iptal etti",
        message: `${reservation.customerName}, ${shortDate(reservation.date)} saat ${reservation.startTime}`,
        type: NotificationType.RESERVATION,
        data: {
          reservationId: reservation.id,
          type: "reservation_cancelled",
          action: "view_reservations",
        },
      });
    } catch (e) {
      this.logger.error(
        `Failed to send cancellation notification: ${e.message}`,
      );
    }

    // Notify customer (email-first, SMS-fallback).
    const publicCancelDateStr =
      reservation.date instanceof Date
        ? reservation.date.toISOString().split("T")[0]
        : String(reservation.date);
    this.notifyCustomer(tenantId, "cancelled", {
      customerName: reservation.customerName,
      customerEmail: reservation.customerEmail,
      customerPhone: reservation.customerPhone,
      date: publicCancelDateStr,
      startTime: reservation.startTime,
      reservationNumber: reservation.reservationNumber,
    });

    return toGuestView(updated);
  }

  async remove(scope: BranchScope, id: string) {
    const reservation = await this.findOne(scope, id);

    const removed = await this.withTable(reservation, async (tx) => {
      // The foreign key would only clear the pointer and leave the table
      // RESERVED for nobody.
      const held = await tx.table.findMany({
        where: { reservationHoldId: id, tenantId: scope.tenantId },
        select: { id: true },
      });
      await tx.table.updateMany({
        where: { reservationHoldId: id, tenantId: scope.tenantId },
        data: { status: TableStatus.AVAILABLE, reservationHoldId: null },
      });
      const deleted = await tx.reservation.delete({
        where: { id: reservation.id },
      });
      const touched = new Set(held.map((t) => t.id));
      if (
        reservation.status === ReservationStatus.SEATED &&
        reservation.tableId
      ) {
        touched.add(reservation.tableId);
      }
      for (const tableId of touched) {
        await settleTable(tx, tableId, scope.tenantId);
      }
      return deleted;
    });
    if (reservation.tableId) {
      this.emitFloorRefresh(scope.tenantId, scope.branchId);
    }
    return removed;
  }

  async lookupReservation(
    tenantId: string,
    /** The phone (E.164) or the email the booking was made with. */
    contact: string,
    reservationNumber: string,
  ) {
    const tenant = await this.validateTenant(tenantId);

    const reservation = await this.prisma.reservation.findFirst({
      where: {
        tenantId,
        ...guestContact(contact),
        reservationNumber,
      },
      include: { table: true },
    });

    if (!reservation) {
      throw new NotFoundException("Reservation not found");
    }

    const settings = await this.settingsService.getOrCreate(tenantId);
    return {
      ...toGuestView(reservation),
      cancellable:
        settings.allowCancellation &&
        [ReservationStatus.PENDING, ReservationStatus.CONFIRMED].includes(
          reservation.status as ReservationStatus,
        ) &&
        isBeforeCancelDeadline(reservation, settings, tenant.timezone),
    };
  }
}
