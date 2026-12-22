/**
 * Timezone helpers for tenant-local day boundaries. The restaurant's
 * "day" starts at midnight in the tenant's configured timezone, not in
 * the server's — without this correction a Z-Report or scheduler can
 * miss the last hour of Istanbul orders if the backend pod runs in UTC.
 *
 * Uses `Intl.DateTimeFormat` (zero-dep) and falls back to server-local
 * midnight if the tz string is unknown so one bad tenant config can't
 * break the feature for everyone else.
 */

/** 00:00 of the calendar day y-m-d (1-based month) in `timezone`. */
function midnightOf(y: number, m: number, d: number, timezone: string): Date {
  const approx = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
  const probe = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(approx);
  const get = (t: string) =>
    parseInt(probe.find((p) => p.type === t)?.value ?? "0", 10);
  const zonedAsUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second"),
  );
  const offset = zonedAsUtc - approx.getTime();
  return new Date(approx.getTime() - offset);
}

/** Midnight `now` falls into, expressed as a UTC Date, for `timezone`. */
export function getTenantMidnight(now: Date, timezone: string): Date {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const y = parseInt(
      parts.find((p) => p.type === "year")?.value ?? "1970",
      10,
    );
    const m = parseInt(parts.find((p) => p.type === "month")?.value ?? "1", 10);
    const d = parseInt(parts.find((p) => p.type === "day")?.value ?? "1", 10);
    return midnightOf(y, m, d, timezone);
  } catch {
    const fallback = new Date(now);
    fallback.setHours(0, 0, 0, 0);
    return fallback;
  }
}

/**
 * `[startOfDay, endOfDay]` boundaries for the calendar date `dateStr`
 * (`YYYY-MM-DD`) interpreted in `timezone`. Useful for
 * `where: { paidAt: { gte: start, lt: nextStart } }` style queries.
 */
export function getTenantDayBounds(
  dateStr: string,
  timezone: string,
): { start: Date; end: Date } {
  const [y, m, d] = dateStr.split("-").map(Number);
  try {
    // Straight from the calendar date: going through an instant such as noon
    // UTC lands on the next day in zones east of UTC+12.
    return {
      start: midnightOf(y, m, d, timezone),
      end: midnightOf(y, m, d + 1, timezone),
    };
  } catch {
    const anchor = new Date(`${dateStr}T12:00:00Z`);
    return {
      start: getTenantMidnight(anchor, timezone),
      end: getTenantMidnight(
        new Date(anchor.getTime() + 24 * 60 * 60 * 1000),
        timezone,
      ),
    };
  }
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

// Reports key every order in the window by day; building a formatter is far
// slower than using one, so keep one per timezone.
const dateKeyFormats = new Map<string, Intl.DateTimeFormat>();

/** The calendar day `instant` falls on in `timezone`, as `YYYY-MM-DD`. */
export function getTenantDateKey(instant: Date, timezone: string): string {
  try {
    let fmt = dateKeyFormats.get(timezone);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
      dateKeyFormats.set(timezone, fmt);
    }
    return fmt.format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

/**
 * First instant of a report window. A bare `YYYY-MM-DD` (what the date
 * pickers send) means that day in the restaurant's timezone; a value that
 * carries a time is an exact instant and is taken as is. An unparseable
 * string yields an Invalid Date for the caller to reject.
 */
export function rangeStart(value: string | Date, timezone: string): Date {
  if (typeof value === "string" && DATE_ONLY.test(value)) {
    if (Number.isNaN(Date.parse(value))) return new Date(NaN);
    return getTenantDayBounds(value, timezone).start;
  }
  return new Date(value);
}

/**
 * Last instant of a report window, for `lte` filters. A bare `YYYY-MM-DD`
 * covers that whole day in the restaurant's timezone: `new Date(value)`
 * would stop at 00:00 UTC and drop the day the user asked for.
 */
export function rangeEnd(value: string | Date, timezone: string): Date {
  if (typeof value === "string" && DATE_ONLY.test(value)) {
    if (Number.isNaN(Date.parse(value))) return new Date(NaN);
    return new Date(getTenantDayBounds(value, timezone).end.getTime() - 1);
  }
  return new Date(value);
}

/**
 * The same window for columns that hold a calendar day at 00:00 UTC
 * (`@db.Date` columns, expense dates) instead of an instant.
 */
export function calendarDayRange(
  range: { start: Date; end: Date },
  timezone: string,
): { gte: Date; lte: Date } {
  return {
    gte: new Date(`${getTenantDateKey(range.start, timezone)}T00:00:00.000Z`),
    lte: new Date(`${getTenantDateKey(range.end, timezone)}T23:59:59.999Z`),
  };
}

/** The tenant's configured timezone, UTC when it has none. */
export async function getTenantTimezone(
  prisma: {
    tenant: {
      findUnique(args: {
        where: { id: string };
        select: { timezone: true };
      }): PromiseLike<{ timezone: string } | null>;
    };
  },
  tenantId: string,
): Promise<string> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { timezone: true },
  });
  return tenant?.timezone || "UTC";
}
