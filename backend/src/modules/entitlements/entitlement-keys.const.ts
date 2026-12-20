/**
 * The canonical vocabulary of entitlement keys.
 *
 * Before v3.3.0 this vocabulary was implicit and mirrored by hand in at least
 * six places (`PlanFeature` enum, `LIMIT_COLUMNS`, `FEATURE_COLUMNS`, the
 * superadmin override DTOs, the frontend `PlanFeatures` type, and a snapshot
 * spec), each with its own drift-warning comment. The à-la-carte model makes
 * grants catalog-authored — a superadmin can type any key into a
 * `MarketplaceAddOn.grants` JSON blob — so an authoritative list stops being a
 * nicety and becomes the thing the catalog validator checks against. A typo
 * like `feature.advancedReport` would otherwise validate, publish, sell, and
 * grant nothing.
 *
 * This file is the single source. It has no imports and no framework
 * dependencies so the catalog validator, the projector, the offer resolver,
 * the seed and a generated frontend union can all read the same list.
 */

/**
 * Boolean capability flags. Names are unprefixed here and carry the
 * `feature.` prefix on the wire, matching the pre-3.3 `PlanFeature` enum
 * values exactly — that identity is what lets `@RequiresFeature` be
 * re-aliased onto `@RequireEntitlement` without touching 82 call sites.
 */
export const FEATURE_KEYS = [
  /**
   * Owning an active License. Granted by the license catalog row itself and
   * by nothing else. Every `requiresLicense` product's grants are suppressed
   * by the projector while this is absent, which is what makes a lapsed
   * license darken the whole paid surface without deleting anything.
   */
  "license",
  /**
   * May use the panel at all (18 Dec 2026: no free package any more).
   * Granted by the licence (= Başlangıç), by the 14-day trial and by an ops
   * exemption override. Without it the PackageAccessGuard refuses every
   * write outside the store/billing/account allowlist and the SPA shows the
   * pick-a-package banner.
   */
  "coreAccess",

  // --- free baseline (granted to every tenant, unconditionally) ---
  "posAccess",
  "kdsIntegration",
  "customBranding",
  /** The branch hub + picker UI. Free; branch CAPACITY is the paid part. */
  "multiLocation",

  // --- paid modules ---
  "advancedReports",
  "inventoryTracking",
  "reservationSystem",
  "personnelManagement",
  "aiContentGeneration",
  "apiAccess",
  "externalDisplay",
  "prioritySupport",
  /**
   * RFID staff-card clock-in. Granted ONLY by `module_personnel_card_shift`
   * (₺4.000 one-time), which itself depends on `module_personnel` — the card
   * rail writes onto that module's Attendance rows rather than owning any.
   * requiresLicense: true, so a lapsed licence darkens it like every other
   * paid module; the ownership row and the card assignments survive.
   */
  "cardShift",
  /**
   * The restaurant's own domain (menu.restoran.com) for the QR menu and the
   * order site. Granted ONLY by `custom_domain` (yearly add-on). Each domain
   * is a Cloudflare for SaaS hostname; the first 100 are free to us, so the
   * service also caps the platform at CUSTOM_DOMAIN_LIMIT.
   */
  "customDomain",
  /**
   * A domain name bought through HummyTummy (Cloudflare Registrar). Granted
   * ONLY by `domain_registration` (yearly, depends on `custom_domain`). While
   * it is live the domain auto-renews at Cloudflare; when it lapses the
   * renewal is switched off so we never pay for a domain nobody pays for.
   */
  "registeredDomain",
  /** Granted as a side effect of buying any delivery-platform integration. */
  "deliveryIntegration",
] as const;

/**
 * Numeric caps. À-la-carte keeps exactly ONE: every other limit became
 * unlimited and free. The others are listed so the free baseline can grant
 * them as `-1` (unlimited) and so any stale `plan:*` grant that outlives the
 * migration folds harmlessly — `-1` dominates the SUM.
 */
export const LIMIT_KEYS = [
  /** 1 free, +1 per purchased `extra_branch` unit. The only priced cap. */
  "maxBranches",
  // Retired caps, granted as -1 by the free baseline.
  "maxUsers",
  "maxTables",
  "maxProducts",
  "maxCategories",
  "maxMonthlyOrders",
] as const;

/**
 * Integration domains. Values are vendor-id arrays, UNIONed across grants.
 *
 * Every domain here MUST be grantable by a published product — a domain no
 * product sells is a permanently-locked capability, and the code that gates on
 * it looks correct while denying every tenant forever. `accounting` was
 * exactly that: nothing granted it, the backend route it guarded was
 * re-pointed at `fiscal` after 403'ing for everyone, and a finance counter
 * went on reading it long after. `catalog-coverage.spec.ts` now fails if a
 * domain drifts out of the catalog.
 */
export const INTEGRATION_KEYS = [
  "delivery",
  "fiscal",
  "caller",
  "sms",
] as const;

/**
 * Prepaid consumption balances. Deliberately NOT entitlements — the engine's
 * `classify()` returns null for this prefix, so `credit.*` never reaches the
 * fold. Balances are read live inside the advisory-locked claim transaction
 * because a 30s-stale balance during a burst is a real money bug.
 *
 * Vocabulary matches `AiGenerationUsage.kind` so the P4 ledger migration is a
 * row-for-row copy rather than a value remap.
 */
export const CREDIT_KINDS = ["PHOTO", "VIDEO", "MODEL3D", "SMS"] as const;

/**
 * Catalog code of the singleton annual Licence product.
 *
 * Lives here, in the neutral vocabulary, rather than in the marketplace: the
 * entitlement guard and its offer resolver both need it, and importing it from
 * the marketplace would put a cycle between the two modules (marketplace
 * already imports this file).
 */
export const LICENSE_PRODUCT_CODE = "license_annual";

export type FeatureKey = (typeof FEATURE_KEYS)[number];
export type LimitKey = (typeof LIMIT_KEYS)[number];
export type IntegrationKey = (typeof INTEGRATION_KEYS)[number];
export type CreditKind = (typeof CREDIT_KINDS)[number];

const FEATURE_SET: ReadonlySet<string> = new Set(FEATURE_KEYS);
const LIMIT_SET: ReadonlySet<string> = new Set(LIMIT_KEYS);
const INTEGRATION_SET: ReadonlySet<string> = new Set(INTEGRATION_KEYS);
const CREDIT_SET: ReadonlySet<string> = new Set(CREDIT_KINDS);

export const featureKey = (name: FeatureKey): string => `feature.${name}`;
export const limitKey = (name: LimitKey): string => `limit.${name}`;
export const integrationKey = (name: IntegrationKey): string =>
  `integration.${name}`;

export function isCreditKind(value: unknown): value is CreditKind {
  return typeof value === "string" && CREDIT_SET.has(value);
}

/**
 * Is this a grant key the system actually reads?
 *
 * The catalog validator's whole job. Pre-3.3 the catalog shipped
 * `limit.kdsScreens`, `limit.kdsStations` and `limit.tablets` — three keys no
 * enforcement code has ever read — plus `limit.branches`, which was a typo
 * for `limit.maxBranches` that silently sold tenants a branch cap increase
 * they never received (fixed in 20260722130000_fix_extra_branch_grant).
 * Rejecting unknown keys at write time is what stops the next one.
 */
export function isKnownGrantKey(key: string): boolean {
  const dot = key.indexOf(".");
  if (dot <= 0) return false;
  const prefix = key.slice(0, dot);
  const name = key.slice(dot + 1);
  if (prefix === "feature") return FEATURE_SET.has(name);
  if (prefix === "limit") return LIMIT_SET.has(name);
  if (prefix === "integration") return INTEGRATION_SET.has(name);
  if (prefix === "credit") return CREDIT_SET.has(name);
  return false;
}

/** Every valid grant key, for admin pickers and error messages. */
export function allGrantKeys(): string[] {
  return [
    ...FEATURE_KEYS.map((k) => `feature.${k}`),
    ...LIMIT_KEYS.map((k) => `limit.${k}`),
    ...INTEGRATION_KEYS.map((k) => `integration.${k}`),
    ...CREDIT_KINDS.map((k) => `credit.${k}`),
  ];
}
