/**
 * Offline POS support: a terminal that lost its connection keeps taking
 * orders and payments locally and replays them once it is back online. The
 * replay carries the moment the cashier actually rang the sale
 * (`offlineCreatedAt`) so reports, Z-reports and the order timeline show the
 * real time instead of the sync time.
 *
 * The client clock is not trusted blindly: a value further in the past than
 * the replay window, or in the future beyond a small skew allowance, is
 * ignored and the server time is used instead.
 */
export const OFFLINE_REPLAY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const OFFLINE_CLOCK_SKEW_MS = 2 * 60 * 1000;

export function resolveOfflineTimestamp(
  value: string | Date | null | undefined,
  now: Date = new Date(),
): Date {
  if (!value) return now;
  const at = value instanceof Date ? value : new Date(value);
  const t = at.getTime();
  if (Number.isNaN(t)) return now;
  if (t > now.getTime() + OFFLINE_CLOCK_SKEW_MS) return now;
  if (t < now.getTime() - OFFLINE_REPLAY_WINDOW_MS) return now;
  // Never later than now (skew within the allowance clamps to now).
  return t > now.getTime() ? now : at;
}
