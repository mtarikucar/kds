import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { KdsGateway } from "../kds/kds.gateway";
import { CreateTableDto, TableStatus } from "./dto/create-table.dto";
import { UpdateTableDto } from "./dto/update-table.dto";
import { UpdateTableStatusDto } from "./dto/update-table-status.dto";
import { MergeTablesDto, UnmergeTableDto } from "./dto/merge-tables.dto";
import {
  OrderStatus,
  PaymentStatus,
} from "../../common/constants/order-status.enum";
import { sortTablesByNumber, summarizeOpenBill } from "./table-listing";
import { BranchScope, branchScope } from "../../common/scoping/branch-scope";
import { ReservationAvailabilityService } from "../reservations/services/reservation-availability.service";
import { randomUUID } from "crypto";

/**
 * Fallback pre-start window when a tenant has no ReservationSettings
 * row. Once the row exists, the per-tenant `holdOffsetMinutes`
 * overrides this and the annotation lines up with the scheduler's
 * auto-hold and the POS reservation-action dialog.
 */
const DEFAULT_HOLD_OFFSET_MINUTES = 30;

/**
 * After a reservation's startTime, how long the annotation continues
 * to surface the booking so the dialog can still offer "seat" while
 * the waiter chases down the no-show. Matches the scheduler's
 * GRACE_AFTER_START_MINUTES; once past this point the scheduler flips
 * the row to NO_SHOW and clears the table hold.
 */
const GRACE_AFTER_START_MINUTES = 30;

export interface UpcomingReservation {
  id: string;
  startTime: string;
  endTime: string;
  customerName: string;
  guestCount: number;
  status: string;
  startsAt: string; // ISO datetime — frontend can compute "in N minutes"
}

/**
 * UTC midnight of the current UTC calendar day. Reservation.date is `@db.Date`
 * written as `new Date("YYYY-MM-DD")` (UTC midnight), so any `date` comparison
 * must anchor in UTC too — otherwise a non-UTC server pod (e.g.
 * TZ=Europe/Istanbul) computes process-local midnight, which serializes to the
 * prior UTC day and shifts the whole window by the offset.
 */
function startOfUtcToday(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

@Injectable()
export class TablesService {
  constructor(
    private prisma: PrismaService,
    private kdsGateway: KdsGateway,
    // Shared public branch resolver (validates branch ∈ tenant + active,
    // else oldest-active fallback). The customer-facing table listing is
    // anonymous (@Public / @SkipBranchScope) so the branch is derived the
    // same way the public reservation flow derives it — keeping "tables a
    // guest can pick" consistent with the branch a booking lands on.
    private reservationAvailability: ReservationAvailabilityService,
  ) {}

  async create(scope: BranchScope, createTableDto: CreateTableDto) {
    // v3 branch-scope: table numbers are unique PER BRANCH, not per
    // tenant — branch A and branch B may both own table #1. Check against
    // the compound (tenantId, branchId, number) key.
    const existingTable = await this.prisma.table.findUnique({
      where: {
        tenantId_branchId_number: {
          tenantId: scope.tenantId,
          branchId: scope.branchId,
          number: createTableDto.number,
        },
      },
    });

    if (existingTable) {
      throw new ConflictException(
        `Table number ${createTableDto.number} already exists`,
      );
    }

    // If the table is being created directly onto a zone (e.g. the editor
    // drops a new table on the canvas), the zone must belong to this branch
    // — otherwise the table would be placed on another branch's plan.
    if (createTableDto.zoneId) {
      await this.assertZoneInScope(scope, createTableDto.zoneId);
    }

    // v3.0.0 strict: every Table now requires a branchId (Restrict on
    // delete). Sourced from @CurrentScope() in the controller — the
    // table physically belongs to one branch and OrdersService.create
    // copies this onto each order.
    const table = await this.prisma.table.create({
      data: {
        number: createTableDto.number,
        capacity: createTableDto.capacity,
        section: createTableDto.section,
        status: createTableDto.status || TableStatus.AVAILABLE,
        // Optional floor-plan geometry; DB defaults apply when omitted.
        ...(createTableDto.zoneId !== undefined
          ? { zoneId: createTableDto.zoneId }
          : {}),
        ...(createTableDto.posX !== undefined
          ? { posX: createTableDto.posX }
          : {}),
        ...(createTableDto.posY !== undefined
          ? { posY: createTableDto.posY }
          : {}),
        ...(createTableDto.width !== undefined
          ? { width: createTableDto.width }
          : {}),
        ...(createTableDto.height !== undefined
          ? { height: createTableDto.height }
          : {}),
        ...(createTableDto.rotation !== undefined
          ? { rotation: createTableDto.rotation }
          : {}),
        ...(createTableDto.shape !== undefined
          ? { shape: createTableDto.shape }
          : {}),
        tenantId: scope.tenantId,
        branchId: scope.branchId,
      },
    });

    // A new table changes the floor plan — it appears either placed on a zone
    // or in the editor's unplaced tray. Mirror FloorPlanService's emits so an
    // open editor / live map in another session refreshes (the two write paths
    // to the same spatial data must stay in sync).
    this.kdsGateway.emitFloorLayoutUpdated(
      scope.tenantId,
      scope.branchId,
      table.zoneId ? { zoneId: table.zoneId } : {},
    );
    return table;
  }

  // Spatial fields that, when present in an update, mean the floor-plan layout
  // changed and open maps must re-fetch.
  private static readonly SPATIAL_KEYS = [
    "zoneId",
    "posX",
    "posY",
    "width",
    "height",
    "rotation",
    "shape",
  ] as const;

  /**
   * Public wrapper so FloorPlanService can attach the same
   * `upcomingReservation` badge to floor-plan tables that GET /tables exposes —
   * one source of truth for the reservation-hold window.
   */
  async withUpcomingReservations<T extends { id: string }>(
    scope: BranchScope,
    tables: T[],
  ): Promise<(T & { upcomingReservation: UpcomingReservation | null })[]> {
    return this.annotateWithUpcomingReservations(scope, tables);
  }

  /**
   * Guard: a zoneId supplied via table create/update must reference a
   * FloorZone in the caller's branch. Stops a table being parented into
   * another branch's (or tenant's) floor plan.
   */
  private async assertZoneInScope(scope: BranchScope, zoneId: string) {
    const zone = await this.prisma.floorZone.findFirst({
      where: { id: zoneId, ...branchScope(scope) },
      select: { id: true },
    });
    if (!zone) {
      throw new NotFoundException("Floor zone not found in this branch");
    }
  }

  async findAll(scope: BranchScope, section?: string) {
    // v3.0.0 — branchScope(scope) spreads `{ tenantId, branchId }` so a
    // MANAGER scoped to branch A never sees branch B's tables. Pre-v3
    // this filtered by tenantId only; the leak surfaced in the v3
    // finalization audit.
    const where: any = { ...branchScope(scope) };
    if (section) {
      where.section = section;
    }

    const tables = await this.prisma.table.findMany({
      where,
      include: {
        zone: { select: { id: true, name: true, sortOrder: true } },
        orders: {
          where: {
            status: { notIn: [OrderStatus.PAID, OrderStatus.CANCELLED] },
          },
          select: {
            status: true,
            finalAmount: true,
            guestCount: true,
            createdAt: true,
            payments: {
              where: { status: PaymentStatus.COMPLETED },
              select: { amount: true },
            },
          },
        },
        _count: {
          select: {
            orders: {
              where: {
                status: {
                  notIn: [OrderStatus.PAID, OrderStatus.CANCELLED],
                },
              },
            },
          },
        },
      },
    });
    const listed = sortTablesByNumber(tables).map(({ orders, ...table }) => ({
      ...table,
      openBill: summarizeOpenBill(orders ?? []),
    }));

    // Annotate each table with the next CONFIRMED reservation in the
    // next 2 hours, if any. Lets the floor plan render a small "🕐
    // 19:00 — Ayşe (4)" badge and lets the POS warn before opening a
    // walk-in. We compute it here rather than per-row in the frontend
    // so all clients see the same view.
    return this.annotateWithUpcomingReservations(scope, listed);
  }

  /**
   * Attach `upcomingReservation` to each table — the next CONFIRMED
   * (or PENDING) reservation inside the per-tenant hold window:
   * `[startTime - holdOffsetMinutes, startTime + 30 min grace]`.
   * Matches the scheduler so the dialog surfaces exactly when the
   * table is (or will momentarily be) auto-RESERVED. Outside this
   * window the table is free for walk-ins.
   */
  private async annotateWithUpcomingReservations<T extends { id: string }>(
    scope: BranchScope,
    tables: T[],
  ): Promise<(T & { upcomingReservation: UpcomingReservation | null })[]> {
    if (tables.length === 0) return [] as any;

    // Anchor today/tomorrow to UTC midnight (see startOfUtcToday) so the
    // `date IN (...)` filter matches the UTC-midnight @db.Date storage
    // regardless of the server pod's TZ.
    const now = new Date();
    const today = startOfUtcToday();
    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

    // Per-tenant pre-start hold window. Single row lookup — keep it
    // unwrapped here rather than passing through every call site.
    // ReservationSettings is tenant-scoped (one row per tenant with
    // branchId=null); the per-branch override row is a v3.1 follow-up.
    // v3.0.1 — findFirst (see branch-scope helper note).
    const settings = await this.prisma.reservationSettings.findFirst({
      where: { tenantId: scope.tenantId, branchId: null },
      select: { holdOffsetMinutes: true },
    });
    const holdOffsetMin =
      settings?.holdOffsetMinutes ?? DEFAULT_HOLD_OFFSET_MINUTES;

    const tableIds = tables.map((t) => t.id);
    // Reservations look up via the tables already filtered into this
    // branch — `tableId IN (...)` is the implicit branch scope. Belt:
    // also add `tenantId` so a stale cache or wrongly-included tableId
    // can't pull in a different tenant's reservation.
    const candidates = await this.prisma.reservation.findMany({
      where: {
        tenantId: scope.tenantId,
        tableId: { in: tableIds },
        date: { in: [today, tomorrow] },
        status: { in: ["CONFIRMED", "PENDING"] },
      },
      select: {
        id: true,
        tableId: true,
        date: true,
        startTime: true,
        endTime: true,
        customerName: true,
        guestCount: true,
        status: true,
      },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
    });

    const byTable = new Map<string, UpcomingReservation>();
    for (const r of candidates) {
      if (!r.tableId) continue;
      const [sh, sm] = r.startTime.split(":").map(Number);
      const start = new Date(r.date);
      start.setHours(sh, sm, 0, 0);

      // Annotation window: open `holdOffsetMin` minutes before start,
      // closes `GRACE_AFTER_START_MINUTES` after start (the same grace
      // the scheduler honors before auto-NO_SHOW). The sort above
      // guarantees first match is the closest one.
      const windowOpen = new Date(start.getTime() - holdOffsetMin * 60_000);
      const windowClose = new Date(
        start.getTime() + GRACE_AFTER_START_MINUTES * 60_000,
      );
      if (now < windowOpen || now > windowClose) continue;
      if (byTable.has(r.tableId)) continue;

      byTable.set(r.tableId, {
        id: r.id,
        startTime: r.startTime,
        endTime: r.endTime,
        customerName: r.customerName,
        guestCount: r.guestCount,
        status: r.status,
        startsAt: start.toISOString(),
      });
    }

    return tables.map((t) => ({
      ...t,
      upcomingReservation: byTable.get(t.id) ?? null,
    }));
  }

  /**
   * Public, customer-facing table listing for a single branch.
   *
   * This is an anonymous (@Public / @SkipBranchScope) read, so there is
   * no @CurrentScope — the branch is derived rather than asserted via
   * `resolvePublicBranchId` (explicit `branchId` when it belongs to the
   * tenant and is active, else the tenant's oldest-active branch). Pre-fix
   * this filtered by `tenantId` only, so GET /tables/public/:tenantId
   * leaked EVERY branch's tables to anonymous callers; a multi-branch
   * tenant's downtown floor plan showed up in the suburb's QR menu. The
   * branchId clause closes that leak.
   */
  async findAvailableForCustomers(tenantId: string, branchId?: string) {
    const resolvedBranchId =
      await this.reservationAvailability.resolvePublicBranchId(
        tenantId,
        branchId,
      );

    const tables = await this.prisma.table.findMany({
      where: {
        tenantId,
        branchId: resolvedBranchId,
        status: {
          in: [TableStatus.AVAILABLE, TableStatus.OCCUPIED],
        },
      },
      select: {
        id: true,
        number: true,
        capacity: true,
        status: true,
      },
    });
    return sortTablesByNumber(tables);
  }

  async findOne(scope: BranchScope, id: string) {
    const table = await this.prisma.table.findFirst({
      where: {
        id,
        ...branchScope(scope),
      },
      include: {
        orders: {
          where: {
            status: {
              notIn: [OrderStatus.PAID, OrderStatus.CANCELLED],
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!table) {
      throw new NotFoundException(`Table with ID ${id} not found`);
    }

    return table;
  }

  /**
   * Internal-only lookup that intentionally bypasses branch scope.
   * Use ONLY from system code paths that legitimately cross branches
   * (e.g. orphan-payment recovery in payments.service which is itself
   * tenant-scoped). HTTP handlers must use `findOne(scope, id)`.
   */
  async findOneByTenant(id: string, tenantId: string) {
    const table = await this.prisma.table.findFirst({
      where: { id, tenantId },
    });
    if (!table) {
      throw new NotFoundException(`Table with ID ${id} not found`);
    }
    return table;
  }

  async update(scope: BranchScope, id: string, updateTableDto: UpdateTableDto) {
    // Check if table exists and belongs to scope. Keep the prior row so we can
    // tell whether a status change actually happened (live-map emit below).
    const prior = await this.findOne(scope, id);

    // If table number is being updated, check for conflicts
    if (updateTableDto.number) {
      // v3 branch-scope: collision is per (tenantId, branchId, number).
      const existingTable = await this.prisma.table.findUnique({
        where: {
          tenantId_branchId_number: {
            tenantId: scope.tenantId,
            branchId: scope.branchId,
            number: updateTableDto.number,
          },
        },
      });

      if (existingTable && existingTable.id !== id) {
        throw new ConflictException(
          `Table number ${updateTableDto.number} already exists`,
        );
      }
    }

    // A zoneId in the update payload must reference an in-branch zone (IDOR
    // guard, mirrors create()). zoneId=null (unplace) is always allowed.
    if (updateTableDto.zoneId) {
      await this.assertZoneInScope(scope, updateTableDto.zoneId);
    }

    // Active-order guard parity with updateStatus(). UpdateTableDto =
    // PartialType(CreateTableDto), so `status` is a whitelisted, accepted
    // field — PATCH /tables/:id with { status: "AVAILABLE" } would
    // otherwise free an OCCUPIED table that still has an unpaid bill open,
    // exactly the invariant updateStatus() exists to protect. The whole
    // mutation runs in one transaction so the guard count and the write
    // can't race a freshly-created order. (Status-less updates — number/
    // capacity/section — skip the count, same as updateStatus.)
    const updated = await this.prisma.$transaction(async (tx) => {
      if (updateTableDto.status === TableStatus.AVAILABLE) {
        const activeOrders = await tx.order.count({
          where: {
            tableId: id,
            ...branchScope(scope),
            status: { notIn: [OrderStatus.PAID, OrderStatus.CANCELLED] },
          },
        });
        if (activeOrders > 0) {
          throw new ConflictException(
            "Cannot mark table AVAILABLE while it has active orders",
          );
        }
      }

      // Compound WHERE — IDOR guard (B41-B45 pattern). findOne above is
      // a TOCTOU check; the write also has to be (tenantId, branchId)-
      // scoped so a regression there can't leak into a cross-tenant or
      // cross-branch rename.
      const claim = await tx.table.updateMany({
        where: { id, ...branchScope(scope) },
        data: {
          ...updateTableDto,
          // Same auto-hold detach as updateStatus(): an admin editing the
          // status to OCCUPIED/AVAILABLE releases the scheduler's hold pointer.
          ...(updateTableDto.status === TableStatus.OCCUPIED ||
          updateTableDto.status === TableStatus.AVAILABLE
            ? { reservationHoldId: null }
            : {}),
        },
      });
      if (claim.count === 0) {
        throw new NotFoundException("Table not found");
      }
      return tx.table.findFirst({
        where: { id, ...branchScope(scope) },
      });
    });

    // Refresh open floor-plan/live maps when the table's geometry/zone OR its
    // status changed. A status edit via the admin Edit modal fires no order
    // event, so without this the live map would keep the old color on every
    // terminal until an unrelated refetch (parity with updateStatus()).
    const spatialTouched = TablesService.SPATIAL_KEYS.some(
      (k) => (updateTableDto as Record<string, unknown>)[k] !== undefined,
    );
    const statusChanged =
      updateTableDto.status !== undefined &&
      updateTableDto.status !== prior.status;
    if (spatialTouched || statusChanged) {
      this.kdsGateway.emitFloorLayoutUpdated(
        scope.tenantId,
        scope.branchId,
        updated?.zoneId ? { zoneId: updated.zoneId } : {},
      );
    }
    return updated;
  }

  async updateStatus(
    scope: BranchScope,
    id: string,
    updateStatusDto: UpdateTableStatusDto,
  ) {
    // Atomic status transition with active-order guard. Without the
    // transaction + count check, two waiters clicking "Mark AVAILABLE"
    // moments apart can both succeed even if a new order was just
    // created — leaving the table free to be seated again while an
    // unpaid bill is still open.
    let priorStatus: string | undefined;
    const updated = await this.prisma.$transaction(async (tx) => {
      const table = await tx.table.findFirst({
        where: { id, ...branchScope(scope) },
      });
      if (!table) throw new NotFoundException("Table not found");
      priorStatus = table.status;

      // Marking AVAILABLE must not happen while active orders are open.
      // The frontend already filters for this, but two concurrent waiters
      // or a stale snapshot can both submit — backend is the canonical
      // gatekeeper.
      if (updateStatusDto.status === TableStatus.AVAILABLE) {
        const activeOrders = await tx.order.count({
          where: {
            tableId: id,
            ...branchScope(scope),
            status: { notIn: [OrderStatus.PAID, OrderStatus.CANCELLED] },
          },
        });
        if (activeOrders > 0) {
          throw new ConflictException(
            "Cannot mark table AVAILABLE while it has active orders",
          );
        }
      }

      // Defense-in-depth: the findFirst above is a TOCTOU check; the write
      // must also be scope-bound so a future refactor that drops the
      // findFirst (or the ConflictException early-return) can't regress
      // into a cross-branch status overwrite.
      // A user explicitly moving a table to OCCUPIED (seated) or AVAILABLE
      // (freed) consumes/releases any scheduler auto-hold, so detach
      // reservationHoldId in the same write. Otherwise the reservation release
      // tick still sees the pointer and can later flip a now-seated table back
      // to AVAILABLE (marking the reservation NO_SHOW under a live guest).
      const claim = await tx.table.updateMany({
        where: { id, ...branchScope(scope) },
        data: {
          status: updateStatusDto.status,
          ...(updateStatusDto.status === TableStatus.OCCUPIED ||
          updateStatusDto.status === TableStatus.AVAILABLE
            ? { reservationHoldId: null }
            : {}),
        },
      });
      if (claim.count === 0) throw new NotFoundException("Table not found");
      return tx.table.findFirstOrThrow({
        where: { id, ...branchScope(scope) },
      });
    });

    // A real status change recolors the live floor map. Emit the same event the
    // map listens for so every open POS/Tables map (incl. other terminals)
    // refreshes — parity with update()/remove()/merge. Skip the broadcast when
    // the status didn't actually change (a "confirm" tap on the current status)
    // so we don't invalidate every terminal's plan query for a no-op.
    if (priorStatus !== updated.status) {
      this.kdsGateway.emitFloorLayoutUpdated(scope.tenantId, updated.branchId, {
        zoneId: updated.zoneId ?? undefined,
      });
    }
    return updated;
  }

  async remove(scope: BranchScope, id: string) {
    // Atomic remove: verify scope ownership + count active orders + delete in
    // a single transaction so an order created between the count and the
    // delete can't orphan the FK.
    const removed = await this.prisma.$transaction(async (tx) => {
      const table = await tx.table.findFirst({
        where: { id, ...branchScope(scope) },
      });
      if (!table) throw new NotFoundException("Table not found");

      const activeOrders = await tx.order.count({
        where: {
          tableId: id,
          ...branchScope(scope),
          status: { notIn: [OrderStatus.PAID, OrderStatus.CANCELLED] },
        },
      });
      if (activeOrders > 0) {
        throw new ConflictException("Cannot delete table with active orders");
      }

      // Don't silently strand a booking. Reservation.table is onDelete:
      // SetNull, so deleting a table with a live reservation quietly unassigns
      // it (the guest arrives to no table). Block the delete — parity with the
      // active-orders guard — so the operator moves/cancels the booking first.
      const upcomingReservations = await tx.reservation.count({
        where: {
          tableId: id,
          tenantId: scope.tenantId,
          status: { in: ["PENDING", "CONFIRMED", "SEATED"] },
          date: { gte: startOfUtcToday() },
        },
      });
      if (upcomingReservations > 0) {
        throw new ConflictException(
          "Cannot delete table with upcoming reservations. Reassign or cancel them first.",
        );
      }

      // Compound WHERE on the delete (defense-in-depth — same as update/
      // updateStatus). deleteMany returns count rather than throwing so a
      // missing row is explicit; we re-raise as 404 to preserve the API.
      const claim = await tx.table.deleteMany({
        where: { id, ...branchScope(scope) },
      });
      if (claim.count === 0) throw new NotFoundException("Table not found");

      // If the table was part of a merge group, deleting it must not strand a
      // lone sibling in a "group of 1" (the exact invariant unmergeTable's
      // dissolve enforces). Recount after the delete and dissolve if <= 1.
      let dissolvedGroupId: string | null = null;
      if (table.groupId) {
        const remaining = await tx.table.count({
          where: { groupId: table.groupId, ...branchScope(scope) },
        });
        if (remaining <= 1) {
          await tx.table.updateMany({
            where: { groupId: table.groupId, ...branchScope(scope) },
            data: { groupId: null },
          });
          dissolvedGroupId = table.groupId;
        }
      }
      return { id, zoneId: table.zoneId, dissolvedGroupId };
    });

    // A removed table disappears from the plan (placed map or unplaced tray) —
    // refresh open editors/live maps.
    this.kdsGateway.emitFloorLayoutUpdated(
      scope.tenantId,
      scope.branchId,
      removed.zoneId ? { zoneId: removed.zoneId } : {},
    );
    // If deleting the table dissolved its merge group, tell other terminals so
    // their merge/bill state doesn't go stale (parity with unmergeTable).
    if (removed.dissolvedGroupId) {
      this.kdsGateway.emitTableUnmerge(scope.tenantId, scope.branchId, {
        tableNumber: "all",
        groupId: removed.dissolvedGroupId,
      });
    }
    return { id: removed.id };
  }

  // ========================================
  // TABLE MERGE / SPLIT
  // ========================================

  async mergeTables(scope: BranchScope, dto: MergeTablesDto) {
    let result: { groupId: string; tableNumbers: string[]; branchId: string };
    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          // v3.0.0 — lookup is scope-bound so a MANAGER in branch A who
          // somehow obtains a branch-B tableId can't pull those tables into
          // their merge group. The lookup also surfaces the cross-branch
          // attempt as a 404 rather than a silent partial match.
          const tables = await tx.table.findMany({
            where: { id: { in: dto.tableIds }, ...branchScope(scope) },
          });

          if (tables.length !== dto.tableIds.length) {
            throw new NotFoundException(
              "One or more tables not found in current branch",
            );
          }

          // A RESERVED table (or one carrying a reservation auto-hold) must
          // never be swallowed into a merge group. The POS hides RESERVED
          // tables from the merge picker, but a stale client selection (the
          // table flipped RESERVED between render and submit) can still put
          // its id in the payload — refuse server-side.
          const reserved = tables.filter(
            (t) => t.status === "RESERVED" || t.reservationHoldId,
          );
          if (reserved.length > 0) {
            throw new ConflictException(
              `Table(s) ${reserved
                .map((t) => t.number)
                .join(", ")} are reserved and cannot be merged. ` +
                "Seat or cancel the reservation first.",
            );
          }

          // Cross-group merge protection. Previously a user picking one
          // table out of group A and one out of group B would silently
          // pull every member of both groups into a single new group.
          // That violates least-surprise — the user only selected 2
          // tables but ended up with a 10-table merge. Refuse instead;
          // operator must unmerge the existing groups first if that's
          // really what they want.
          const existingGroupIds = tables
            .map((t) => t.groupId)
            .filter(Boolean) as string[];
          const uniqueGroups = [...new Set(existingGroupIds)];

          if (uniqueGroups.length > 1) {
            throw new ConflictException(
              "One or more selected tables already belong to different merged groups. " +
                "Unmerge them first before creating a new merge.",
            );
          }

          // Use existing groupId if one of the tables is already in a group, otherwise create new
          const groupId =
            uniqueGroups.length > 0 ? uniqueGroups[0] : randomUUID();

          // Assign groupId to all requested tables
          await tx.table.updateMany({
            where: { id: { in: dto.tableIds }, ...branchScope(scope) },
            data: { groupId },
          });

          return {
            groupId,
            tableNumbers: tables.map((t) => t.number),
            branchId: tables[0].branchId,
          };
        },
        // SERIALIZABLE so two concurrent overlapping merges can't both read
        // the pre-commit (null) groupId and defeat the cross-group guard,
        // stranding a shared table in a split-brain group. The loser hits a
        // 40001 serialization failure (P2034) and retries — where it now sees
        // the committed groupId and the cross-group guard fires correctly.
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2034"
      ) {
        throw new ConflictException(
          "This merge conflicted with a concurrent table change. Please try again.",
        );
      }
      throw err;
    }

    this.kdsGateway.emitTableMerge(scope.tenantId, result.branchId, {
      groupId: result.groupId,
      tableNumbers: result.tableNumbers,
    });
    return this.getTableGroup(scope, result.groupId);
  }

  async unmergeTable(scope: BranchScope, dto: UnmergeTableDto) {
    let result: {
      message: string;
      tableId: string;
      tableNumber: string;
      groupId: string;
      branchId: string;
    };
    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          const table = await tx.table.findFirst({
            where: { id: dto.tableId, ...branchScope(scope) },
          });

          if (!table) {
            throw new NotFoundException("Table not found");
          }

          if (!table.groupId) {
            throw new BadRequestException("Table is not part of any group");
          }

          const groupId = table.groupId;

          // Compound WHERE — IDOR guard (B41-B45 pattern, same shape as
          // update() / updateStatus() / remove() above). The findFirst
          // above already proves ownership, but a future refactor that
          // hoists the early-return or condenses the txn shouldn't get to
          // silently leak into a cross-tenant/cross-branch write. Switching
          // to updateMany also gives us a count we can sanity-check.
          const detach = await tx.table.updateMany({
            where: { id: dto.tableId, ...branchScope(scope) },
            data: { groupId: null },
          });
          if (detach.count === 0) {
            throw new NotFoundException("Table not found");
          }

          // Check remaining group members
          const remaining = await tx.table.count({
            where: { groupId, ...branchScope(scope) },
          });

          // If only 1 table left, dissolve the group entirely
          if (remaining <= 1) {
            await tx.table.updateMany({
              where: { groupId, ...branchScope(scope) },
              data: { groupId: null },
            });
          }

          return {
            message: "Table unmerged successfully",
            tableId: dto.tableId,
            tableNumber: table.number,
            groupId,
            branchId: table.branchId,
          };
        },
        // SERIALIZABLE so two concurrent unmerges of different members can't
        // each read remaining=2 and skip the "group of 1" dissolve, stranding
        // the last member alone in the group. The loser retries on P2034.
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2034"
      ) {
        throw new ConflictException(
          "This unmerge conflicted with a concurrent table change. Please try again.",
        );
      }
      throw err;
    }

    this.kdsGateway.emitTableUnmerge(scope.tenantId, result.branchId, {
      tableNumber: result.tableNumber,
      groupId: result.groupId,
    });
    return { message: result.message, tableId: result.tableId };
  }

  async unmergeAll(scope: BranchScope, groupId: string) {
    let result: { message: string; branchId: string };
    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          const sampleTable = await tx.table.findFirst({
            where: { groupId, ...branchScope(scope) },
            select: { branchId: true },
          });
          const count = await tx.table.count({
            where: { groupId, ...branchScope(scope) },
          });

          if (count === 0) {
            throw new NotFoundException("No tables found in this group");
          }

          await tx.table.updateMany({
            where: { groupId, ...branchScope(scope) },
            data: { groupId: null },
          });

          return {
            message: "All tables unmerged successfully",
            branchId: sampleTable?.branchId ?? "",
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2034"
      ) {
        throw new ConflictException(
          "This unmerge conflicted with a concurrent table change. Please try again.",
        );
      }
      throw err;
    }

    this.kdsGateway.emitTableUnmerge(scope.tenantId, result.branchId, {
      tableNumber: "all",
      groupId,
    });
    return result;
  }

  async getTableGroup(scope: BranchScope, groupId: string) {
    const tables = await this.prisma.table.findMany({
      where: { groupId, ...branchScope(scope) },
      include: {
        orders: {
          where: {
            status: { notIn: [OrderStatus.PAID, OrderStatus.CANCELLED] },
          },
          include: {
            orderItems: {
              include: {
                product: true,
                modifiers: { include: { modifier: true } },
              },
            },
            payments: true,
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { number: "asc" },
    });

    if (tables.length === 0) {
      throw new NotFoundException("Table group not found");
    }

    const allOrders = tables.flatMap((t) => t.orders);
    // Sum in Decimal so the bill summary doesn't drift on groups with
    // 10+ orders. The rest of the payments stack uses Prisma.Decimal
    // end-to-end; coercing to Number here would re-introduce the
    // float-precision drift the orders service spent effort avoiding.
    const totalAmount = allOrders.reduce(
      (sum, o) => sum.add(new Prisma.Decimal(o.finalAmount as any)),
      new Prisma.Decimal(0),
    );
    const totalPaid = allOrders.reduce(
      (sum, o) =>
        sum.add(
          o.payments
            .filter((p) => p.status === "COMPLETED")
            .reduce(
              (ps, p) => ps.add(new Prisma.Decimal(p.amount as any)),
              new Prisma.Decimal(0),
            ),
        ),
      new Prisma.Decimal(0),
    );

    return {
      groupId,
      tables: tables.map((t) => ({
        id: t.id,
        number: t.number,
        capacity: t.capacity,
        section: t.section,
        status: t.status,
      })),
      orders: allOrders,
      summary: {
        totalOrders: allOrders.length,
        totalAmount: totalAmount.toNumber(),
        totalPaid: totalPaid.toNumber(),
        remainingAmount: totalAmount.sub(totalPaid).toNumber(),
      },
    };
  }
}
