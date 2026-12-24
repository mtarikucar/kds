import { Response } from "express";
import { AuthResponseDto } from "./dto/auth-response.dto";

// Refresh-token cookie. `/api/auth` path scopes it to refresh + logout;
// httpOnly blocks JS access (XSS mitigation), sameSite: strict blocks
// CSRF. Secure is on outside development.
export const REFRESH_COOKIE = "refreshToken";
const REFRESH_COOKIE_OPTS = (maxAgeMs: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/api/auth",
  maxAge: maxAgeMs,
});
// Default 30 days — service-side lifetime still governed by JWT exp.
const REFRESH_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function setRefreshCookie(res: Response, token: string) {
  res.cookie(
    REFRESH_COOKIE,
    token,
    REFRESH_COOKIE_OPTS(REFRESH_COOKIE_MAX_AGE_MS),
  );
}

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { path: "/api/auth" });
}

/**
 * Strip the refresh token from the response body so the only channel it
 * travels in is the httpOnly cookie (not readable by JS; not persisted
 * in localStorage).
 */
export function stripRefresh(
  result: AuthResponseDto,
): Omit<AuthResponseDto, "refreshToken"> {
  const { refreshToken: _r, ...rest } = result;
  return rest;
}
