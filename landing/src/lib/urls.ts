// The POS web app lives at the apex domain (hummytummy.com in prod,
// staging.hummytummy.com in staging). These content pages are served on that
// same host by a separate Next app, so EVERY link into the POS app (homepage
// and legal texts included) must be ABSOLUTE — next-intl's <Link> would prefix
// the locale and look for the route here.
//
// NEXT_PUBLIC_SITE_URL already points at the app origin per-environment (set in
// the landing build args / compose), so we reuse it and fall back to prod.
const APP_ORIGIN = (
  process.env.NEXT_PUBLIC_SITE_URL || 'https://hummytummy.com'
).replace(/\/+$/, '');

/**
 * Build an absolute URL into the POS app from a content page.
 * `appHref('/login')` → `https://hummytummy.com/login`.
 */
export const appHref = (path: string): string =>
  `${APP_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`;
