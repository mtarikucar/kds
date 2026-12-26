import { Prisma } from "@prisma/client";
import { OrderStatus } from "../../common/constants/order-status.enum";
import { ReservationStatus } from "../reservations/constants/reservation-status.enum";
import {
  reservationInstant,
  reservationToday,
} from "../reservations/services/reservation-time.util";
import { TableStatus } from "./dto/create-table.dto";

/**
 * What a table's status follows from, in one place, for the till, the
 * reservations and the floor plan alike:
 *
 *   1. an open bill, or a party seated from a reservation → OCCUPIED
 *   2. a confirmed reservation about to start             → RESERVED (held)
 *   3. nothing                                            → AVAILABLE
 *
 * A table reserved by hand (RESERVED without a hold) stays as staff set it.
 */

/** Pre-start hold for tenants without a ReservationSettings row. */
export const DEFAULT_HOLD_OFFSET_MINUTES = 30;
/** How long a late party's table is kept before it counts as a no-show. */
export const GRACE_AFTER_START_MINUTES = 30;
/** A party nobody closed by hand does not keep its table longer than this. */
export const SEATED_AT_MOST_HOURS = 12;

const CLOSED = [OrderStatus.PAID, OrderStatus.CANCELLED];

type Timed = { date: Date; startTime: string };

/** The days whose reservations can matter now, whatever the restaurant's clock. */
export function daysAround(now = new Date()): Date[] {
  const today = new Date(`${reservationToday(null, now)}T00:00:00.000Z`);
  return [-1, 0, 1].map((n) => {
    const day = new Date(today);
    day.setUTCDate(day.getUTCDate() + n);
    return day;
  });
}

/** Does this reservation keep its table from others right now? */
export function holdsTableNow(
  r: Timed,
  offsetMinutes: number,
  timezone?: string | null,
  now = new Date(),
): boolean {
  const start = reservationInstant(r.date, r.startTime, timezone).getTime();
  return (
    now.getTime() >= start - offsetMinutes * 60_000 &&
    now.getTime() <= start + GRACE_AFTER_START_MINUTES * 60_000
  );
}

/** Seated parties that still count as being at their table. */
export const seatedNow = (now = new Date()): Prisma.ReservationWhereInput => ({
  status: ReservationStatus.SEATED,
  OR: [
    { seatedAt: null },
    {
      seatedAt: {
        gte: new Date(now.getTime() - SEATED_AT_MOST_HOURS * 3_600_000),
      },
    },
  ],
});

/**
 * The row lock every change of a table's status takes, so that two bills of
 * one table paid at the same moment cannot each see the other one open. Bills
 * are locked before tables, tables before reservations.
 */
export async function lockTable(
  tx: Prisma.TransactionClient,
  tableId: string,
  tenantId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM tables WHERE id = ${tableId} AND "tenantId" = ${tenantId} FOR UPDATE`;
}

/** The confirmed reservation that holds this table right now, if any. */
export async function currentHold(
  tx: Prisma.TransactionClient,
  tableId: string,
  tenantId: string,
  now = new Date(),
) {
  const booked = await tx.reservation.findMany({
    where: {
      tableId,
      tenantId,
      status: ReservationStatus.CONFIRMED,
      date: { in: daysAround(now) },
    },
    select: {
      id: true,
      date: true,
      startTime: true,
      customerName: true,
      tenant: { select: { timezone: true } },
    },
    orderBy: [{ date: "asc" }, { startTime: "asc" }],
  });
  if (booked.length === 0) return null;
  const settings = await tx.reservationSettings.findFirst({
    where: { tenantId, branchId: null },
    select: { holdOffsetMinutes: true },
  });
  const offset = settings?.holdOffsetMinutes ?? DEFAULT_HOLD_OFFSET_MINUTES;
  return (
    booked.find((r) => holdsTableNow(r, offset, r.tenant?.timezone, now)) ??
    null
  );
}

/**
 * Put a table's status in line with the rules above, after a bill, a party or
 * a reservation left it. Call inside the transaction that made the change.
 */
export async function settleTable(
  tx: Prisma.TransactionClient,
  tableId: string,
  tenantId: string,
  opts: {
    /** The last bill was paid: the party seated here is done. */
    paid?: boolean;
    now?: Date;
  } = {},
): Promise<TableStatus | null> {
  const now = opts.now ?? new Date();
  await lockTable(tx, tableId, tenantId);
  const table = await tx.table.findFirst({
    where: { id: tableId, tenantId },
    select: { status: true, reservationHoldId: true },
  });
  if (!table) return null;

  const write = async (status: TableStatus, holdId: string | null) => {
    if (table.status !== status || table.reservationHoldId !== holdId) {
      await tx.table.updateMany({
        where: { id: tableId, tenantId },
        data: { status, reservationHoldId: holdId },
      });
    }
    return status;
  };

  const open = await tx.order.findMany({
    where: { tableId, tenantId, status: { notIn: CLOSED } },
    select: { status: true },
  });
  if (open.some((o) => o.status !== OrderStatus.PENDING_APPROVAL)) {
    return write(TableStatus.OCCUPIED, null);
  }
  // Only a guest's order that nobody accepted yet: it keeps a taken table
  // taken, but does not take one by itself.
  if (open.length > 0 && table.status === TableStatus.OCCUPIED) {
    return write(TableStatus.OCCUPIED, null);
  }

  if (opts.paid) {
    await tx.reservation.updateMany({
      where: { tableId, tenantId, status: ReservationStatus.SEATED },
      data: { status: ReservationStatus.COMPLETED, completedAt: now },
    });
  } else {
    const seated = await tx.reservation.count({
      where: { tableId, tenantId, ...seatedNow(now) },
    });
    if (seated > 0) return write(TableStatus.OCCUPIED, null);
  }

  if (table.status === TableStatus.RESERVED && !table.reservationHoldId) {
    return TableStatus.RESERVED;
  }
  const hold = await currentHold(tx, tableId, tenantId, now);
  return hold
    ? write(TableStatus.RESERVED, hold.id)
    : write(TableStatus.AVAILABLE, null);
}
