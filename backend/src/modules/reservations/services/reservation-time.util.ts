import {
  getTenantDateKey,
  getTenantDayBounds,
} from "../../../common/helpers/timezone.helper";

/**
 * The restaurant's timezone, or undefined for "the server's own clock".
 * "UTC" is only the column default (no restaurant we serve lives there), so
 * it means "never set".
 */
const zoneOf = (timezone?: string | null) =>
  timezone && timezone !== "UTC" ? timezone : undefined;

/** The calendar day (`YYYY-MM-DD`) it is right now in the restaurant. */
export function reservationToday(
  timezone?: string | null,
  now = new Date(),
): string {
  const zone = zoneOf(timezone);
  if (zone) return getTenantDateKey(now, zone);
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

/**
 * The instant a reservation's wall-clock time falls on. `date` is a
 * `YYYY-MM-DD` string or the UTC-midnight Date a `@db.Date` column returns;
 * `time` is `HH:mm` on the restaurant's clock, not the server's.
 */
export function reservationInstant(
  date: Date | string,
  time: string,
  timezone?: string | null,
): Date {
  const key = (date instanceof Date ? date.toISOString() : String(date)).slice(
    0,
    10,
  );
  const [h, m] = time.split(":").map(Number);
  const zone = zoneOf(timezone);
  if (zone) {
    const { start } = getTenantDayBounds(key, zone);
    return new Date(start.getTime() + (h * 60 + m) * 60_000);
  }
  const [y, mo, d] = key.split("-").map(Number);
  return new Date(y, mo - 1, d, h, m, 0, 0);
}

/** Lower-case English weekday, the key operatingHours is stored under. */
export function weekdayKey(date: string): string {
  return new Date(`${date.slice(0, 10)}T00:00:00.000Z`)
    .toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })
    .toLowerCase();
}

/** `HH:mm` as minutes since midnight. */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}
