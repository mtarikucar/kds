import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../../../prisma/prisma.service";
import { ReservationSettingsService } from "./reservation-settings.service";
import { ReservationStatus } from "../constants/reservation-status.enum";
import { EntitlementService } from "../../entitlements/entitlement.service";
import { isReservationFeatureEnabled } from "./reservation-entitlement.util";
import {
  reservationInstant,
  timeToMinutes,
  weekdayKey,
} from "./reservation-time.util";
import { freeTablesFor } from "./reservation-tables.util";

export { timeToMinutes };

/** Bookings one start time takes in a branch that has no tables defined. */
export const DEFAULT_SLOT_CAP = 10;

export interface PublicBranch {
  id: string;
  name: string;
  /** One readable line, so the guest knows which door to walk to. */
  address: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Seats at the biggest table; null when the branch has no tables. */
  largestTable: number | null;
}

function assertDateKey(date: string): void {
  if (
    !/^\d{4}-\d{2}-\d{2}/.test(date ?? "") ||
    Number.isNaN(Date.parse(date.slice(0, 10)))
  ) {
    throw new BadRequestException("Invalid date");
  }
}

/**
 * Public-availability computation extracted out of ReservationsService
 * (god-file split). Owns the guest-facing, @Public() availability reads
 * (getAvailableTables / getAvailableSlots) plus the shared public branch
 * resolver, which createPublicReservation (still in ReservationsService)
 * also calls.
 */
@Injectable()
export class ReservationAvailabilityService {
  constructor(
    private prisma: PrismaService,
    private settingsService: ReservationSettingsService,
    // Public-surface plan gate (mirrors PlanFeatureGuard on the admin path).
    // @Optional() so bare-constructed unit-test instances keep working; when
    // absent the availability reads are not feature-gated (tests cover the
    // algorithm, not the gate). Production DI always provides it.
    @Optional() private readonly entitlements?: EntitlementService,
  ) {}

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

  /**
   * Resolve the single branch a PUBLIC (@SkipBranchScope / anonymous)
   * reservation flow should operate on. There is no @CurrentScope on the
   * guest-facing endpoints, so the branch is derived rather than asserted.
   *
   *  - branchId provided  → validate it exists, belongs to THIS tenant, and
   *    is active. A foreign / archived / unknown id is rejected so a guest
   *    can't enumerate another tenant's (or an archived) branch.
   *  - branchId omitted    → fall back to the tenant's oldest ACTIVE branch
   *    (the "Main" branch created at bootstrap). `status: 'active'` excludes
   *    archived branches so a freshly-archived "Main" doesn't trap bookings.
   *
   * This is the ONE place the public branch resolution lives — both the
   * availability reads (getAvailableTables / getAvailableSlots) and the
   * createPublicReservation walk-in fallback route through it (DRY), so
   * what the guest sees as "available" matches the branch the booking
   * actually lands on.
   */
  async resolvePublicBranchId(
    tenantId: string,
    branchId?: string,
  ): Promise<string> {
    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, tenantId, status: "active" },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException("Branch not found");
      }
      return branch.id;
    }

    const defaultBranch = await this.prisma.branch.findFirst({
      where: { tenantId, status: "active" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (!defaultBranch) {
      throw new BadRequestException("No branch configured for this tenant");
    }
    return defaultBranch.id;
  }

  /**
   * The branches a guest can book, oldest first so the first entry matches
   * the default resolvePublicBranchId falls back to. This is an anonymous
   * surface: only what a restaurant prints on its own door goes out (name,
   * address, phone, map position), never status flags or settings.
   */
  async listPublicBranches(tenantId: string): Promise<PublicBranch[]> {
    // Plan-gated like the sibling public reads; [] is what a tenant with no
    // active branch gets too.
    if (this.entitlements) {
      const featureEnabled = await isReservationFeatureEnabled(
        this.entitlements,
        tenantId,
      );
      if (!featureEnabled) {
        return [];
      }
    }

    const branches = await this.prisma.branch.findMany({
      where: { tenantId, status: "active" },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
      },
    });
    const largest = await this.prisma.table.groupBy({
      by: ["branchId"],
      where: { tenantId },
      _max: { capacity: true },
    });
    const largestOf = new Map(
      (largest ?? []).map((g) => [g.branchId, g._max.capacity]),
    );
    return branches.map(({ address, latitude, longitude, ...branch }) => {
      const a = (address ?? {}) as Record<string, unknown>;
      const text = (key: string) =>
        typeof a[key] === "string" ? (a[key] as string).trim() : "";
      return {
        ...branch,
        address:
          [text("line1"), text("district"), text("city")]
            .filter(Boolean)
            .join(", ") || null,
        phone: text("phone") || null,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        largestTable: largestOf.get(branch.id) ?? null,
      };
    });
  }

  async getAvailableSlots(
    tenantId: string,
    date: string,
    guestCount?: number,
    branchId?: string,
    // Staff taking a booking by phone are not held to the notice a guest must
    // give; only times that have already passed stay closed to them.
    options: { ignoreNotice?: boolean } = {},
  ) {
    assertDateKey(date);
    const tenant = await this.validateTenant(tenantId);

    // PUBLIC read — no @CurrentScope. Resolve the single branch this
    // availability view is for (explicit branchId when valid, else the
    // tenant's oldest-active branch) so we don't leak slot occupancy
    // aggregated across every branch of a multi-branch tenant.
    const resolvedBranchId = await this.resolvePublicBranchId(
      tenantId,
      branchId,
    );

    // Plan-gate the PUBLIC availability read so it matches the admin gate and
    // the public create path — a tenant whose plan excludes reservations must
    // not see bookable slots. Returning [] makes the wizard show no slots.
    if (this.entitlements) {
      const featureEnabled = await isReservationFeatureEnabled(
        this.entitlements,
        tenantId,
      );
      if (!featureEnabled) {
        return [];
      }
    }

    const settings = await this.settingsService.getOrCreate(tenantId);

    if (!settings.isEnabled) {
      return [];
    }

    const dayOfWeek = weekdayKey(date);
    let openTime = "09:00";
    let closeTime = "22:00";
    let isClosed = false;

    if (settings.operatingHours) {
      const hours = settings.operatingHours as any;
      if (hours[dayOfWeek]) {
        if (hours[dayOfWeek].closed) {
          isClosed = true;
        } else {
          openTime = hours[dayOfWeek].open || openTime;
          closeTime = hours[dayOfWeek].close || closeTime;
        }
      }
    }

    if (isClosed) {
      return [];
    }

    // Generate time slots
    const slots: { time: string; available: boolean }[] = [];
    // Defend the loop below against a non-positive interval: the generator does
    // `currentMinutes += interval`, so interval <= 0 (or NaN) never advances —
    // the `while` never terminates and the availability request HANGS the
    // worker (a DoS reachable via a mis-set timeSlotInterval). The DTO now
    // enforces @Min at the write boundary; this clamp additionally covers any
    // legacy row already persisted with a bad value, falling back to 30 min.
    const rawInterval = settings.timeSlotInterval;
    const interval =
      Number.isInteger(rawInterval) && rawInterval > 0 ? rawInterval : 30;
    const [openH, openM] = openTime.split(":").map(Number);
    const [closeH, closeM] = closeTime.split(":").map(Number);

    let currentMinutes = openH * 60 + openM;
    const closeMinutes = closeH * 60 + closeM;

    // Get existing reservations for this date (branch-scoped so slot
    // occupancy reflects only the resolved branch, not the whole tenant).
    const existingReservations = await this.prisma.reservation.findMany({
      where: {
        tenantId,
        branchId: resolvedBranchId,
        date: new Date(date),
        status: {
          in: [
            ReservationStatus.PENDING,
            ReservationStatus.CONFIRMED,
            ReservationStatus.SEATED,
          ],
        },
      },
    });

    // With a party size, a slot is only open when a table that seats the party
    // is free for it; the booking applies the same rule (freeTablesFor), so a
    // time shown here is a time that can be booked. A branch with no tables
    // does not use table management: there a slot takes a number of bookings.
    let branchTables: { id: string; capacity: number }[] | null = null;
    if (guestCount) {
      const tables =
        (await this.prisma.table.findMany({
          where: { tenantId, branchId: resolvedBranchId },
          select: { id: true, capacity: true },
        })) ?? [];
      if (tables.length > 0) branchTables = tables;
    }
    const slotCap =
      settings.maxReservationsPerSlot ||
      (guestCount && !branchTables ? DEFAULT_SLOT_CAP : 0);
    const notice = options.ignoreNotice
      ? 0
      : (settings.minAdvanceBooking ?? 0) * 60 * 1000;
    const now = Date.now();

    while (currentMinutes + settings.defaultDuration <= closeMinutes) {
      const h = Math.floor(currentMinutes / 60);
      const m = currentMinutes % 60;
      const timeStr = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

      let available = true;

      const startsAt = reservationInstant(date, timeStr, tenant.timezone);
      if (startsAt.getTime() - now < notice) {
        available = false;
      }

      if (available && slotCap) {
        const sameStart = existingReservations.filter(
          (r) => r.startTime === timeStr,
        );
        if (sameStart.length >= slotCap) {
          available = false;
        }
      }

      if (available && branchTables && guestCount) {
        available =
          freeTablesFor(
            branchTables,
            existingReservations,
            guestCount,
            currentMinutes,
            currentMinutes + settings.defaultDuration,
          ).length > 0;
      }

      slots.push({ time: timeStr, available });
      currentMinutes += interval;
    }

    return slots;
  }

  async getAvailableTables(
    tenantId: string,
    date: string,
    startTime: string,
    endTime: string,
    guestCount?: number,
    branchId?: string,
  ) {
    assertDateKey(date);
    await this.validateTenant(tenantId);

    // Plan-gate the PUBLIC table read so it matches the admin gate and the
    // public create/slots paths — a tenant whose plan excludes reservations
    // must not surface bookable tables.
    if (this.entitlements) {
      const featureEnabled = await isReservationFeatureEnabled(
        this.entitlements,
        tenantId,
      );
      if (!featureEnabled) {
        return [];
      }
    }

    // PUBLIC read — no @CurrentScope. Resolve the single branch this
    // availability view is for (explicit branchId when valid, else the
    // tenant's oldest-active branch) BEFORE any read, so an anonymous
    // caller of a multi-branch tenant sees exactly the tables the booking
    // will target — not every branch's tables.
    const resolvedBranchId = await this.resolvePublicBranchId(
      tenantId,
      branchId,
    );

    // Get all tables for the resolved branch
    const tables = await this.prisma.table.findMany({
      where: { tenantId, branchId: resolvedBranchId },
      orderBy: [{ section: "asc" }, { number: "asc" }],
    });

    // Get reservations that overlap with the requested time (same branch)
    const existingReservations = await this.prisma.reservation.findMany({
      where: {
        tenantId,
        branchId: resolvedBranchId,
        date: new Date(date),
        status: {
          in: [
            ReservationStatus.PENDING,
            ReservationStatus.CONFIRMED,
            ReservationStatus.SEATED,
          ],
        },
        tableId: { not: null },
      },
    });

    // Filter out tables that are already reserved during the requested time
    const requestStart = timeToMinutes(startTime);
    const requestEnd = timeToMinutes(endTime);

    const availableTables = tables.filter((table) => {
      // Check capacity
      if (guestCount && table.capacity < guestCount) {
        return false;
      }

      // Check for overlapping reservations
      const tableReservations = existingReservations.filter(
        (r) => r.tableId === table.id,
      );
      for (const res of tableReservations) {
        const resStart = timeToMinutes(res.startTime);
        const resEnd = timeToMinutes(res.endTime);
        if (requestStart < resEnd && requestEnd > resStart) {
          return false; // Overlap
        }
      }

      return true;
    });

    return availableTables.map((t) => ({
      id: t.id,
      number: t.number,
      capacity: t.capacity,
      section: t.section,
    }));
  }
}
