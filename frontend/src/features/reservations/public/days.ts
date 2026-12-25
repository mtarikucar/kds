/**
 * Calendar days as `YYYY-MM-DD` keys. A reservation is a day and a time at the
 * restaurant, never an instant, so nothing here looks at the visitor's clock:
 * the server says which day it is there.
 */
import type { AvailableSlot, ReservationSettings } from '../../../types';

const asUtc = (key: string) => new Date(`${key.slice(0, 10)}T00:00:00.000Z`);

export function addDays(key: string, days: number): string {
  const d = asUtc(key);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The visitor's own day, for the moment before the server has answered. */
export function localToday(now = new Date()): string {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
}

export function formatDay(
  key: string,
  language: string | undefined,
  options: Intl.DateTimeFormatOptions,
): string {
  const d = asUtc(key);
  if (Number.isNaN(d.getTime())) return key;
  return d.toLocaleDateString(language || undefined, { ...options, timeZone: 'UTC' });
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

type Hours = ReservationSettings['operatingHours'];

export const hoursOn = (key: string, hours: Hours) => hours?.[WEEKDAYS[asUtc(key).getUTCDay()]];

export const isClosed = (key: string, hours: Hours) => hoursOn(key, hours)?.closed === true;

/** First open day from `from` on, or null when none is left before `last`. */
export function nextOpenDay(from: string, last: string, hours: Hours): string | null {
  for (let day = from; day <= last; day = addDays(day, 1)) {
    if (!isClosed(day, hours)) return day;
  }
  return null;
}

/** The weeks of the month `key` is in, Monday first; null pads the edges. */
export function monthGrid(key: string): (string | null)[] {
  const first = `${key.slice(0, 7)}-01`;
  const lead = (asUtc(first).getUTCDay() + 6) % 7;
  const days: (string | null)[] = Array(lead).fill(null);
  for (let day = first; day.slice(0, 7) === key.slice(0, 7); day = addDays(day, 1)) days.push(day);
  while (days.length % 7) days.push(null);
  return days;
}

export function addMonths(key: string, months: number): string {
  const d = asUtc(`${key.slice(0, 7)}-01`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export type DayPart = 'morning' | 'afternoon' | 'evening';

/**
 * The day's start times by part of the day. Times that are gone today are left
 * out; a full one stays, struck through, so the guest sees it is taken.
 */
export function groupSlots(
  slots: AvailableSlot[],
  isToday: boolean,
): { part: DayPart; slots: AvailableSlot[] }[] {
  const firstFree = slots.findIndex((s) => s.available);
  const shown = isToday && firstFree > 0 ? slots.slice(firstFree) : slots;
  const partOf = (time: string): DayPart => {
    const hour = parseInt(time, 10);
    if (hour < 12) return 'morning';
    return hour < 17 ? 'afternoon' : 'evening';
  };
  return (['morning', 'afternoon', 'evening'] as const)
    .map((part) => ({ part, slots: shown.filter((s) => partOf(s.time) === part) }))
    .filter((g) => g.slots.length > 0);
}

export function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
