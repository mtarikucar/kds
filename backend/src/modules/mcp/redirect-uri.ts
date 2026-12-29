/**
 * Where an assistant may be sent back to after the consent page.
 *
 * Allowed: https; http on the user's own computer (desktop and terminal apps);
 * an app's own scheme (cursor://...). The consent page navigates to it, so a
 * scheme the browser would run or render itself is refused.
 */
const NEVER = new Set([
  "about:",
  "blob:",
  "chrome:",
  "data:",
  "file:",
  "filesystem:",
  "ftp:",
  "javascript:",
  "vbscript:",
  "view-source:",
  "ws:",
  "wss:",
]);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const parse = (uri: unknown): URL | null => {
  if (typeof uri !== "string" || uri.length > 2048) return null;
  try {
    return new URL(uri);
  } catch {
    return null;
  }
};

const isLoopback = (u: URL) =>
  u.protocol === "http:" && LOOPBACK.has(u.hostname);

export function isAllowedRedirectUri(uri: unknown): uri is string {
  const u = parse(uri);
  if (!u || u.hash || u.username || u.password || NEVER.has(u.protocol)) {
    return false;
  }
  if (u.protocol === "http:") return isLoopback(u);
  if (u.protocol === "https:") return !!u.hostname;
  // cursor://... or com.example.app:/callback
  return /^[a-z][a-z0-9+.-]*:\/\S*$/i.test(uri as string);
}

/**
 * Exact match, except that an app on the user's own computer listens on
 * whatever port is free (RFC 8252, 7.3).
 */
export function matchesRegistered(
  uri: string,
  registered: readonly string[],
): boolean {
  if (!isAllowedRedirectUri(uri)) return false;
  if (registered.includes(uri)) return true;
  const u = parse(uri);
  if (!isLoopback(u)) return false;
  return registered.some((r) => {
    const x = parse(r);
    return (
      !!x &&
      isLoopback(x) &&
      x.hostname === u.hostname &&
      x.pathname === u.pathname &&
      x.search === u.search
    );
  });
}

/** What the consent page shows as the place the access goes to. */
export function describeRedirect(uri: string): {
  host: string;
  onThisDevice: boolean;
} {
  const u = parse(uri);
  if (!u) return { host: "", onThisDevice: false };
  if (u.protocol === "https:") return { host: u.host, onThisDevice: false };
  if (isLoopback(u)) return { host: u.hostname, onThisDevice: true };
  return { host: u.protocol.replace(/:$/, ""), onThisDevice: true };
}
