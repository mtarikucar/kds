import axios from 'axios';
import { API_URL } from './env';
import { isNativeApp } from './native/platform';
import { keepSession, readRefreshToken } from './native/session';

// Bound the round so a hung /auth/refresh (network stall, server pause) can't
// block every request that waits for it.
export const REFRESH_TIMEOUT_MS = 10_000;

/** The server (or the empty phone) said there is no session to continue. */
export class SessionEndedError extends Error {}

let inFlight: Promise<string> | null = null;

/**
 * A new access token for the signed-in user. The page load and the 401 handler
 * both come here, and they share one call: the refresh token is used up by the
 * first, so a second one at the same moment reads as theft on the server.
 */
export function refreshSession(): Promise<string> {
  inFlight ??= request().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function request(): Promise<string> {
  const native = isNativeApp();
  const refreshToken = native ? await readRefreshToken() : undefined;
  if (native && !refreshToken) throw new SessionEndedError('no stored session');
  const res = await axios.post(
    `${API_URL}/auth/refresh`,
    native ? { refreshToken } : {},
    { withCredentials: !native, timeout: REFRESH_TIMEOUT_MS },
  );
  // Before anyone gets to use the new access token: if the app is closed in
  // between, the old refresh token is all it has left.
  await keepSession(res.data);
  return res.data.accessToken as string;
}

/**
 * True when the server refused the session. A dropped connection, a server
 * that is restarting or a "too many requests" is not that: signing a waiter
 * out for it would cost them their open order.
 */
export const isSessionOver = (error: unknown): boolean =>
  error instanceof SessionEndedError ||
  (axios.isAxiosError(error) &&
    [400, 401, 403].includes(error.response?.status ?? 0));
