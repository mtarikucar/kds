/**
 * Browser origins of restaurants' own domains (Tenant.customDomain, ACTIVE
 * only). The QR menu served on menu.restoran.com calls the API on
 * hummytummy.com, so CORS (HTTP and the customer socket) must allow it.
 *
 * Kept in a module-level set that CustomDomainService refreshes from the
 * database, because the CORS callbacks are synchronous and are wired before
 * Nest's DI container is reachable from the gateways' decorators.
 */
let activeOrigins = new Set<string>();

export function setCustomDomainOrigins(domains: Iterable<string>): void {
  const next = new Set<string>();
  for (const d of domains) {
    if (d) next.add(`https://${d.toLowerCase()}`);
  }
  activeOrigins = next;
}

export function isCustomDomainOrigin(origin: string | undefined): boolean {
  return !!origin && activeOrigins.has(origin.toLowerCase());
}
