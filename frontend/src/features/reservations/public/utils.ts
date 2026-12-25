import { parsePhoneNumberFromString } from 'libphonenumber-js';

/**
 * Normalize a "HH:mm" time string to a zero-padded 24h "HH:mm" label.
 * Returns the input unchanged on malformed entries so we never silently
 * render "NaN:undefined".
 */
export function formatTime(time: string | null | undefined): string {
  if (!time) return '';
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return time;
  const h = parseInt(match[1], 10);
  const mm = parseInt(match[2], 10);
  if (!Number.isFinite(h) || h < 0 || h > 23 || mm < 0 || mm > 59) return time;
  return `${String(h).padStart(2, '0')}:${match[2]}`;
}

/** `+902122223344` with the gaps people read a number in. */
export function readablePhone(phone: string): string {
  return parsePhoneNumberFromString(phone, 'TR')?.formatInternational() ?? phone;
}
