import { getLocaleConfig } from '../../../i18n/localeMap';

/**
 * Format helpers shared by the public reservation wizard and the
 * lookup page. Centralized to avoid the `new Date(dateStr + 'T00:00:00')`
 * footgun that caused "Invalid Date" to render on the success card and
 * the lookup result: the backend serializes `Reservation.date` (Prisma
 * `@db.Date`) as a full ISO datetime, so appending another time portion
 * yields a malformed string that `Date` rejects.
 */

/**
 * Parse a reservation date string into a localized human-readable date.
 *
 * Tolerates the three shapes the codebase can hand us:
 *   - `"2026-03-01"` (date-only — e.g. the form's `<input type="date">`)
 *   - `"2026-03-01T00:00:00.000Z"` (Prisma's serialized `@db.Date`)
 *   - `"2026-03-01T19:00:00+03:00"` (a tz-offset ISO from anywhere)
 *
 * `language` is the ACTIVE i18n language code (`i18n.language`), mapped
 * to a full BCP 47 tag via the shared localeMap — the app's language
 * picker must win over the browser locale, which can disagree (a
 * Turkish UI on an English-locale browser used to render English
 * weekday/month names here). Falls back to the browser locale when the
 * caller has no language in hand.
 *
 * Returns the input string unchanged when parsing fails, so a
 * regression never paints the literal "Invalid Date" on screen.
 */
export function formatReservationDate(
  input: string | null | undefined,
  language?: string,
): string {
  if (!input) return '';
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    return input;
  }
  return parsed.toLocaleDateString(language ? getLocaleConfig(language).intlLocale : undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/**
 * Normalize a time string to a 24-hour "HH:mm" label (zero-padded).
 * All five locales read 24h time (the 12h AM/PM formatter this
 * replaces was English-only). Returns the input unchanged on
 * malformed entries so we never silently render "NaN:NaN".
 */
export function formatTime(time: string | null | undefined): string {
  if (!time) return '';
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return time;
  const h = parseInt(match[1], 10);
  const minutes = match[2];
  if (!Number.isFinite(h) || h < 0 || h > 23) return time;
  return `${String(h).padStart(2, '0')}:${minutes}`;
}

/**
 * Convenience for the review/summary "Time" row: renders
 * "14:30 — 16:00" from two HH:mm strings. Falls back to a single
 * formatted start time when end is missing.
 */
export function formatTimeRange(start: string, end?: string | null): string {
  const startLabel = formatTime(start);
  const endLabel = end ? formatTime(end) : '';
  return endLabel ? `${startLabel} — ${endLabel}` : startLabel;
}

// ----------------------------------------------------------------------
// Error → i18n-key mapping for the public (unauthenticated) flows.
//
// The backend's public reservation endpoints throw NestJS HttpExceptions
// with hardcoded English messages and no errorCode, so the only way to
// show a localized, actionable error is to fingerprint the message text
// (plus the HTTP status for throttle/5xx). Deliberately dependency-free
// (no axios import) — the shapes below cover both a real AxiosError and
// the plain `{ response: { status, data } }` objects specs construct.
// ----------------------------------------------------------------------

interface HttpishError {
  response?: {
    status?: number;
    data?: { message?: string | string[] };
  };
}

function readStatus(err: unknown): number | undefined {
  return (err as HttpishError)?.response?.status;
}

function readMessage(err: unknown): string {
  const raw = (err as HttpishError)?.response?.data?.message;
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return raw.join('; ');
  return '';
}

export interface PublicSubmitError {
  kind: 'tableConflict' | 'slotFull' | 'duplicate' | 'throttled' | 'generic';
  /** Key inside the `reservations` namespace, e.g. `public.errors.slotFull`. */
  messageKey: string;
  /** Conflict-type errors offer a "refresh times" CTA back to step 2. */
  canRefreshSlots: boolean;
}

/**
 * Map a rejected create-reservation error to a translated message key +
 * whether the "refresh available times" recovery applies. Known backend
 * messages (see reservations.service.ts create path):
 *   - "This table is already reserved for the selected time period"
 *   - "This time slot is fully booked"
 *   - "You already have a reservation for this time slot"
 *   - HTTP 429 from the public-endpoint throttle
 * The "no table … available/free" fingerprint catches the no-table
 * capacity guard (spec §B1) without pinning its exact wording.
 */
export function mapPublicSubmitError(err: unknown): PublicSubmitError {
  if (readStatus(err) === 429) {
    return { kind: 'throttled', messageKey: 'public.errors.throttled', canRefreshSlots: false };
  }
  const m = readMessage(err).toLowerCase();
  if (m.includes('already reserved')) {
    return { kind: 'tableConflict', messageKey: 'public.errors.tableConflict', canRefreshSlots: true };
  }
  if (m.includes('fully booked') || (m.includes('no table') && /available|free|remain/.test(m))) {
    return { kind: 'slotFull', messageKey: 'public.errors.slotFull', canRefreshSlots: true };
  }
  if (m.includes('already have a reservation')) {
    return { kind: 'duplicate', messageKey: 'public.errors.duplicate', canRefreshSlots: false };
  }
  if (m.includes('closed on this day')) {
    return { kind: 'generic', messageKey: 'public.errors.closedDay', canRefreshSlots: false };
  }
  if (m.includes('in the past') || m.includes('past dates') || m.includes('too soon')) {
    // The picked slot aged out while the guest lingered — a fresh slot
    // list is the fix, same recovery as a conflict.
    return { kind: 'generic', messageKey: 'public.errors.tooSoon', canRefreshSlots: true };
  }
  return { kind: 'generic', messageKey: 'public.submitError', canRefreshSlots: false };
}

/**
 * Map a rejected public-cancel error to a `lookup.*` message key.
 * Known backend messages (cancelPublicReservation):
 *   - "Cancellation deadline has passed"
 *   - "Cancellation is not allowed"
 *   - "This reservation cannot be cancelled"
 */
export function mapPublicCancelError(err: unknown): string {
  const m = readMessage(err).toLowerCase();
  if (m.includes('deadline has passed')) return 'lookup.deadlinePassed';
  if (m.includes('cancellation is not allowed')) return 'lookup.cancellationDisabled';
  if (m.includes('cannot be cancelled')) return 'lookup.cannotCancel';
  return 'lookup.cancelFailed';
}

/**
 * Classify a failed lookup: a real 404 means "no such reservation",
 * while 429/5xx/network failures are temporary and must NOT tell the
 * guest their reservation doesn't exist.
 */
export function mapLookupError(err: unknown): 'notFound' | 'temporary' {
  const status = readStatus(err);
  if (status === undefined || status === 429 || status >= 500) return 'temporary';
  return 'notFound';
}
