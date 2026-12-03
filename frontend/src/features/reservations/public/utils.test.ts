import { describe, it, expect } from 'vitest';
import {
  formatReservationDate,
  formatTime,
  formatTimeRange,
  mapPublicSubmitError,
  mapPublicCancelError,
  mapLookupError,
} from './utils';

/** Minimal axios-rejection shape the mappers fingerprint. */
function httpError(status: number, message?: string | string[]) {
  return { response: { status, data: { message } } };
}

describe('formatReservationDate', () => {
  it('handles a date-only string (YYYY-MM-DD)', () => {
    const out = formatReservationDate('2026-03-01');
    expect(out).not.toContain('Invalid Date');
    expect(out.length).toBeGreaterThan(0);
  });

  it('handles a full ISO datetime (Prisma @db.Date serialization)', () => {
    const out = formatReservationDate('2026-03-01T00:00:00.000Z');
    expect(out).not.toContain('Invalid Date');
    expect(out.length).toBeGreaterThan(0);
  });

  it('handles a tz-offset ISO datetime', () => {
    const out = formatReservationDate('2026-03-01T19:00:00+03:00');
    expect(out).not.toContain('Invalid Date');
    expect(out.length).toBeGreaterThan(0);
  });

  it('formats in the ACTIVE i18n language, not the browser locale', () => {
    // 2026-03-01 is a Sunday. The language code goes through localeMap
    // (tr -> tr-TR, en -> en-US), so month/weekday names follow the app
    // language picker.
    expect(formatReservationDate('2026-03-01', 'tr')).toContain('Mart');
    expect(formatReservationDate('2026-03-01', 'en')).toContain('March');
    expect(formatReservationDate('2026-03-01', 'ru')).toContain('марта');
  });

  it('falls back to English formatting for an unknown language code', () => {
    // getLocaleConfig falls back to en for unmapped codes.
    expect(formatReservationDate('2026-03-01', 'xx')).toContain('March');
  });

  it('returns the input unchanged on truly malformed strings (no "Invalid Date" rendered)', () => {
    const out = formatReservationDate('not a date');
    expect(out).toBe('not a date');
  });

  it('returns empty string for null / undefined / empty', () => {
    expect(formatReservationDate(null)).toBe('');
    expect(formatReservationDate(undefined)).toBe('');
    expect(formatReservationDate('')).toBe('');
  });
});

describe('formatTime — 24h HH:mm', () => {
  it('keeps 14:30 as "14:30" (no AM/PM)', () => {
    expect(formatTime('14:30')).toBe('14:30');
  });

  it('keeps 09:00 zero-padded and pads a bare "9:00"', () => {
    expect(formatTime('09:00')).toBe('09:00');
    expect(formatTime('9:00')).toBe('09:00');
  });

  it('renders midnight as "00:00" and 23:59 as "23:59"', () => {
    expect(formatTime('00:00')).toBe('00:00');
    expect(formatTime('23:59')).toBe('23:59');
  });

  it('returns malformed input unchanged (no NaN:NaN)', () => {
    expect(formatTime('xxx')).toBe('xxx');
    expect(formatTime('25:00')).toBe('25:00');
  });

  it('returns empty for null/undefined/empty', () => {
    expect(formatTime(null)).toBe('');
    expect(formatTime(undefined)).toBe('');
    expect(formatTime('')).toBe('');
  });
});

describe('formatTimeRange', () => {
  it('joins start and end with em-dash in 24h', () => {
    expect(formatTimeRange('14:30', '16:00')).toBe('14:30 — 16:00');
  });

  it('falls back to start only when end missing', () => {
    expect(formatTimeRange('14:30')).toBe('14:30');
    expect(formatTimeRange('14:30', null)).toBe('14:30');
    expect(formatTimeRange('14:30', '')).toBe('14:30');
  });
});

describe('mapPublicSubmitError — backend message fingerprinting', () => {
  it('maps the table-overlap 400 to tableConflict with the refresh CTA', () => {
    const out = mapPublicSubmitError(
      httpError(400, 'This table is already reserved for the selected time period'),
    );
    expect(out).toEqual({
      kind: 'tableConflict',
      messageKey: 'public.errors.tableConflict',
      canRefreshSlots: true,
    });
  });

  it('maps the slot-cap 400 to slotFull with the refresh CTA', () => {
    const out = mapPublicSubmitError(httpError(400, 'This time slot is fully booked'));
    expect(out).toEqual({
      kind: 'slotFull',
      messageKey: 'public.errors.slotFull',
      canRefreshSlots: true,
    });
  });

  it('maps a "no table available/free" capacity guard to slotFull (spec B1 wording-tolerant)', () => {
    for (const msg of [
      'No table is available for the selected time',
      'No tables remain free for this time window',
    ]) {
      expect(mapPublicSubmitError(httpError(400, msg)).kind).toBe('slotFull');
      expect(mapPublicSubmitError(httpError(400, msg)).canRefreshSlots).toBe(true);
    }
  });

  it('maps the duplicate-customer 400 to duplicate WITHOUT a refresh CTA', () => {
    const out = mapPublicSubmitError(
      httpError(400, 'You already have a reservation for this time slot'),
    );
    expect(out).toEqual({
      kind: 'duplicate',
      messageKey: 'public.errors.duplicate',
      canRefreshSlots: false,
    });
  });

  it('maps HTTP 429 to throttled regardless of message', () => {
    const out = mapPublicSubmitError(httpError(429, 'ThrottlerException: Too Many Requests'));
    expect(out).toEqual({
      kind: 'throttled',
      messageKey: 'public.errors.throttled',
      canRefreshSlots: false,
    });
  });

  it('maps closed-day and stale-time messages to their existing error keys', () => {
    expect(mapPublicSubmitError(httpError(400, 'Restaurant is closed on this day')).messageKey).toBe(
      'public.errors.closedDay',
    );
    const past = mapPublicSubmitError(httpError(400, 'Reservation time is in the past'));
    expect(past.messageKey).toBe('public.errors.tooSoon');
    expect(past.canRefreshSlots).toBe(true);
  });

  it('falls back to the generic submitError for unknown messages, arrays, and non-http errors', () => {
    expect(mapPublicSubmitError(httpError(500, 'Internal server error'))).toEqual({
      kind: 'generic',
      messageKey: 'public.submitError',
      canRefreshSlots: false,
    });
    expect(mapPublicSubmitError(httpError(400, ['guestCount must be a number'])).kind).toBe(
      'generic',
    );
    expect(mapPublicSubmitError(new Error('network down')).messageKey).toBe('public.submitError');
    expect(mapPublicSubmitError(undefined).messageKey).toBe('public.submitError');
  });
});

describe('mapPublicCancelError', () => {
  it('maps the deadline 400 to lookup.deadlinePassed', () => {
    expect(mapPublicCancelError(httpError(400, 'Cancellation deadline has passed'))).toBe(
      'lookup.deadlinePassed',
    );
  });

  it('maps disabled-cancellation to lookup.cancellationDisabled', () => {
    expect(mapPublicCancelError(httpError(400, 'Cancellation is not allowed'))).toBe(
      'lookup.cancellationDisabled',
    );
  });

  it('maps a non-cancellable status to lookup.cannotCancel', () => {
    expect(mapPublicCancelError(httpError(400, 'This reservation cannot be cancelled'))).toBe(
      'lookup.cannotCancel',
    );
  });

  it('falls back to lookup.cancelFailed for anything else', () => {
    expect(mapPublicCancelError(httpError(404, 'Reservation not found'))).toBe(
      'lookup.cancelFailed',
    );
    expect(mapPublicCancelError(new Error('boom'))).toBe('lookup.cancelFailed');
  });
});

describe('mapLookupError — 404 vs temporary', () => {
  it('treats a real 404 as notFound', () => {
    expect(mapLookupError(httpError(404, 'Reservation not found'))).toBe('notFound');
  });

  it('treats 429, 5xx and network failures (no response) as temporary', () => {
    expect(mapLookupError(httpError(429))).toBe('temporary');
    expect(mapLookupError(httpError(500))).toBe('temporary');
    expect(mapLookupError(httpError(503))).toBe('temporary');
    expect(mapLookupError(new Error('network'))).toBe('temporary');
  });

  it('treats other 4xx as notFound (matches previous behavior)', () => {
    expect(mapLookupError(httpError(400, 'Validation failed'))).toBe('notFound');
  });
});
