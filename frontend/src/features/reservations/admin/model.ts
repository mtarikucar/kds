import type { Reservation, Table } from '../../../types';
import { ReservationStatus, TableStatus } from '../../../types';
import { localToday } from '../public/days';

/** The shape of a day: what is still to come reads first, what fell through last. */
const INACTIVE: string[] = [
  ReservationStatus.CANCELLED,
  ReservationStatus.REJECTED,
  ReservationStatus.NO_SHOW,
];

export const isInactive = (r: Reservation) => INACTIVE.includes(r.status);

export function sortForDay(rows: Reservation[]): Reservation[] {
  return [...rows].sort(
    (a, b) =>
      Number(isInactive(a)) - Number(isInactive(b)) ||
      a.date.localeCompare(b.date) ||
      a.startTime.localeCompare(b.startTime),
  );
}

const minutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** How late a confirmed party is right now; 0 when they are not. */
export function minutesLate(r: Reservation, today: string, now = new Date()): number {
  if (r.status !== ReservationStatus.CONFIRMED || r.date.slice(0, 10) !== today) return 0;
  return Math.max(0, now.getHours() * 60 + now.getMinutes() - minutes(r.startTime));
}

export type MainAction = 'confirm' | 'seat' | 'complete' | null;

/** The one thing a host most likely wants to do with this booking now. */
export function mainAction(r: Reservation, today: string, canManage: boolean): MainAction {
  switch (r.status) {
    case ReservationStatus.PENDING:
      return canManage ? 'confirm' : null;
    case ReservationStatus.CONFIRMED:
      return r.date.slice(0, 10) <= today ? 'seat' : null;
    case ReservationStatus.NO_SHOW:
      // Marked by the clock half an hour in; they may still walk in today.
      return r.date.slice(0, 10) === today ? 'seat' : null;
    case ReservationStatus.SEATED:
      return 'complete';
    default:
      return null;
  }
}

/** Does this want doing now? Only then is its button the green one. */
export function isDue(r: Reservation, action: MainAction, now = new Date()): boolean {
  if (action === 'confirm') return true;
  if (action !== 'seat' || r.status !== ReservationStatus.CONFIRMED) return false;
  return (
    r.date.slice(0, 10) < localToday(now) ||
    minutes(r.startTime) - (now.getHours() * 60 + now.getMinutes()) <= 60
  );
}

/** Can the party go straight to a table, or does the host have to pick one? */
export function plannedTableIsFree(r: Reservation, tables: Table[]): boolean {
  if (tables.length === 0) return true;
  const table = tables.find((x) => x.id === r.tableId);
  if (!table) return false;
  return (
    table.status === TableStatus.AVAILABLE ||
    (table.status === TableStatus.RESERVED &&
      (!table.reservationHoldId || table.reservationHoldId === r.id))
  );
}

/** `now` as the restaurant's screen shows it. */
export function clock(now = new Date()): string {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

/** An end the server accepts: a sitting that would cross midnight stops before it. */
export function endOf(start: string, duration: number): string {
  const total = Math.min(minutes(start) + duration, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export const fieldClass =
  'w-full min-h-11 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 disabled:text-slate-400';
export const labelClass = 'mb-1.5 block text-sm font-medium text-slate-700';
