/**
 * Validation for a restaurant's own domain (e.g. "menu.restoran.com").
 * Returns the normalised hostname or an error key the UI translates.
 */
export type DomainError =
  | "DOMAIN_INVALID"
  | "DOMAIN_PLATFORM"
  | "DOMAIN_TOO_LONG";

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const PLATFORM_SUFFIXES = ["hummytummy.com"];

export function normalizeDomain(
  input: string,
): { domain: string } | { error: DomainError } {
  let s = String(input ?? "")
    .trim()
    .toLowerCase();
  // Accept a pasted URL: strip scheme, path, port and a trailing dot.
  s = s
    .replace(/^[a-z]+:\/\//, "")
    .split(/[/?#]/)[0]
    .split(":")[0];
  s = s.replace(/\.$/, "");
  if (s.length > 253) return { error: "DOMAIN_TOO_LONG" };
  const labels = s.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) {
    return { error: "DOMAIN_INVALID" };
  }
  // The top-level label must contain a letter (rules out raw IPv4).
  if (!/[a-z]/.test(labels[labels.length - 1])) {
    return { error: "DOMAIN_INVALID" };
  }
  if (
    PLATFORM_SUFFIXES.some((p) => s === p || s.endsWith(`.${p}`)) ||
    s === "localhost"
  ) {
    return { error: "DOMAIN_PLATFORM" };
  }
  return { domain: s };
}

/** True for a bare registrable-looking domain ("restoran.com"), where many
 * DNS panels can't hold a CNAME; the UI suggests a subdomain instead. */
export function isApexLike(domain: string): boolean {
  const labels = domain.split(".");
  if (labels.length <= 2) return true;
  // restoran.com.tr style: two-letter country + common second level.
  return (
    labels.length === 3 &&
    labels[2].length === 2 &&
    ["com", "net", "org", "gen", "biz", "info", "web", "co"].includes(labels[1])
  );
}
