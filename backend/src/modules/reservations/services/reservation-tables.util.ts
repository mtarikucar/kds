import { timeToMinutes } from "./reservation-time.util";

interface Booked {
  tableId: string | null;
  startTime: string;
  endTime: string;
}

/**
 * The tables that can still take a party of `guestCount` for the window,
 * smallest first, after the bookings that already sit in it. A booking
 * without a table of its own still needs one, so each of those holds back
 * one fitting table: an empty result means the window is full.
 *
 * The guest's slot list and the booking itself both ask here. When they
 * answered separately the page offered times the booking then refused.
 */
export function freeTablesFor<T extends { id: string; capacity: number }>(
  tables: T[],
  booked: Booked[],
  guestCount: number,
  start: number,
  end: number,
): T[] {
  const overlapping = booked.filter(
    (r) => start < timeToMinutes(r.endTime) && end > timeToMinutes(r.startTime),
  );
  const taken = new Set(overlapping.map((r) => r.tableId).filter(Boolean));
  const unplaced = overlapping.filter((r) => !r.tableId).length;
  const free = tables
    .filter((t) => t.capacity >= guestCount && !taken.has(t.id))
    .sort((a, b) => a.capacity - b.capacity);
  return free.length > unplaced ? free : [];
}
