import { describe, it, expect } from 'vitest';
import { isTenantWidePath, isAuthCredentialPath } from './api';

/**
 * Guards the frontend's client-side branch-scope gate. The interceptor sends
 * X-Branch-Id on every branch-scoped request and rejects it client-side when
 * no branch is resolved; tenant-level paths must be classified as "tenant-wide"
 * so they fly without a branch. The regression that prompted this: '/menu/*'
 * collided with the '/me' prefix under a naive substring match.
 */
describe('isTenantWidePath', () => {
  it('classifies account / tenant-level paths as tenant-wide', () => {
    for (const url of [
      '/auth/login',
      '/billing/portal',
      '/branches',
      '/branches/abc',
      '/users/me',
      '/users/me/profile',
      '/v1/entitlements/me',
      '/superadmin/tenants',
      // bare create route: api.post('/subscriptions') — the whole controller
      // is class-level @SkipBranchScope, so the base path must fly too.
      '/subscriptions',
      '/subscriptions/plans',
      '/subscriptions/current',
      '/subscriptions/effective-features',
      '/subscriptions/usage/snapshot',
      '/subscriptions/tenant/invoices',
      '/subscriptions/abc/cancel',
      '/invoices/INV-1/download',
      // pos-settings is class-level @SkipBranchScope on the backend
      // (one settings row per tenant) — it must fly without X-Branch-Id.
      '/pos-settings',
      // The public tenant list drives the registration "select restaurant"
      // dropdown — it is fetched UNAUTHENTICATED (no branch resolved), so it
      // must fly without X-Branch-Id or the interceptor rejects it and the
      // dropdown is stuck disabled.
      '/tenants/public',
      // The PayTR card page is opened logged out (no branch resolved).
      '/v1/payments/paytr/sessions/abc',
      '/v1/payments/paytr/sessions/abc/submit',
      // Public price list, fetched logged out.
      '/v1/catalog/pricing',
      // Asked for on the branch selection page, before any branch is chosen,
      // and for the branch one is leaving.
      '/v1/town-maps',
    ]) {
      expect(isTenantWidePath(url), url).toBe(true);
    }
  });

  it('classifies branch-scoped paths as NOT tenant-wide (must carry X-Branch-Id)', () => {
    for (const url of [
      '/menu/categories', // regression: '/menu' must NOT match the '/me' prefix
      '/menu/categories/abc',
      '/menu/products',
      '/menu/products/1/images',
      '/orders',
      '/tables',
      // '/tenants/settings' is NOT public/tenant-wide here — it loads post-auth
      // once a branch is resolved, so the bare '/tenants/public' exemption must
      // not accidentally widen to all of /tenants.
      '/tenants/settings',
    ]) {
      expect(isTenantWidePath(url), url).toBe(false);
    }
  });

  // The dine-in "pick a table" modal is reached from the PUBLIC QR menu, where
  // nobody is logged in and no branch is resolved. Without this exemption the
  // request interceptor rejects the call before it is ever sent — no network
  // entry at all — and the modal shows "Failed to load tables" for every guest
  // of every restaurant, which is exactly what shipped. The route is @Public
  // and tenant-wide on the backend.
  it('lets the public table list fly without a branch', () => {
    expect(isTenantWidePath('/tables/public/3cdd093f-1fb3-4676-b767-d56bd41f6c1a')).toBe(true);
  });

  it('does not widen the branch-scoped table routes', () => {
    for (const url of ['/tables', '/tables/123', '/tables/123/status', '/tables/publications']) {
      expect(isTenantWidePath(url), url).toBe(false);
    }
  });

  // The public /legal/* pages (KVKK, mesafeli satış, iade) are opened by
  // anonymous visitors from the footer and the checkout links; with no branch
  // resolved the interceptor rejected the fetch and the page said
  // "Belge yüklenemedi".
  it('lets the public legal documents fly without a branch', () => {
    expect(isTenantWidePath('/legal/documents/KVKK/current')).toBe(true);
    expect(isTenantWidePath('/legal/documents/DISTANCE_SALES/current?locale=tr')).toBe(true);
  });

  it('strips the query string before matching', () => {
    expect(isTenantWidePath('/subscriptions/plans?cycle=YEARLY')).toBe(true);
    expect(isTenantWidePath('/menu/categories?foo=bar')).toBe(false);
  });

  it('returns false for an undefined url', () => {
    expect(isTenantWidePath(undefined)).toBe(false);
  });
});

/**
 * Guards the response interceptor's "don't treat a bad credential as an expired
 * session" rule. A 401 from the @Public auth endpoints must reject straight
 * through (so the login form's "Invalid email or password" toast shows) rather
 * than firing /auth/refresh and hard-reloading to /login — which wiped the
 * toast and looked like a mysterious "logs in but bounces back to login".
 */
describe('isAuthCredentialPath', () => {
  it('matches the @Public credential endpoints (a 401 here = bad input, not expiry)', () => {
    for (const url of [
      '/auth/login',
      '/auth/register',
      '/auth/google',
      '/auth/apple',
      '/auth/forgot-password',
      '/auth/reset-password',
      '/auth/verify-email',
      '/auth/refresh',
      // full absolute form (axios may hand us baseURL + path)
      'https://hummytummy.com/api/auth/login',
      '/auth/login?foo=bar',
    ]) {
      expect(isAuthCredentialPath(url), url).toBe(true);
    }
  });

  it('does NOT match authenticated auth routes — a 401 there IS an expired session', () => {
    for (const url of [
      '/auth/logout',
      '/auth/profile',
      '/auth/complete-profile',
      '/auth/change-password',
      '/auth/resend-verification',
      '/auth/demo-session',
      // unrelated data routes
      '/orders',
      '/menu/categories',
      undefined,
    ]) {
      expect(isAuthCredentialPath(url), String(url)).toBe(false);
    }
  });
});
