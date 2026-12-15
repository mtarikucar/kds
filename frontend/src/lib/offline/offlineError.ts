import axios from 'axios';

/**
 * True when a request failed because the server could not be reached —
 * no connection, DNS/TLS failure, a timeout, or the edge answering for a
 * dead origin (502/503/504). These are the failures the offline POS queues
 * and replays; anything else (validation, auth, conflict) is a real answer
 * from the server and must surface as an error.
 *
 * Note that `navigator.onLine` alone is not enough: when the restaurant's
 * uplink dies the LAN usually stays up, so the browser still reports
 * "online" while every request fails.
 */
export function isOfflineError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  if (status === undefined) {
    // A request the browser never got an answer to. Exclude cancellations
    // (user navigated away) — those are not connectivity.
    return error.code !== 'ERR_CANCELED';
  }
  return status === 502 || status === 503 || status === 504;
}
