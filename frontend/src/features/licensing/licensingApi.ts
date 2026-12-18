import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';
import { formatCurrency } from '../../lib/utils';

/** Prefixed entitlement keys, exactly as the engine folds them. */
export interface EntitlementSet {
  features: Record<string, boolean>;
  limits: Record<string, number>;
  integrations: Record<string, string[]>;
  computedAt: string;
}

export type BillingInterval = 'annual' | 'monthly';

export type LicenseStatus = 'none' | 'active' | 'grace' | 'expired';

export interface LicenseState {
  status: LicenseStatus;
  /** The immutable anniversary anchor, or null before the first licence. */
  anchorAt: string | null;
  anniversaryAt: string | null;
  daysRemaining: number | null;
}

export interface OwnedProduct {
  code: string;
  name: string;
  kind: string;
  quantity: number;
  pendingQuantity: number | null;
  status: string;
  periodEnd: string | null;
  /** What was actually charged — the prorated slice, not the list price. */
  chargedCents: number | null;
  /** What this line costs at renewal: a whole year × quantity (founder price when it applies). */
  renewalCents: number;
  currency: string;
  origin: string;
}

export interface Offer {
  code: string;
  name: string;
  kind: string;
  annualPriceCents: number;
  /** Monthly list price (null when the product cannot be paid monthly). */
  monthlyPriceCents?: number | null;
  /** Interval `proratedCents` was priced in — the tenant's current one. */
  billingInterval?: BillingInterval;
  /** What it costs TODAY, day-prorated to this tenant's anniversary. */
  proratedCents: number;
  currency: string;
  periodEnd: string | null;
}

export interface RenewalSummary {
  cycleId: string;
  anniversaryAt: string;
  graceEndsAt: string;
  totalCents: number;
  currency: string;
  daysLeft: number;
  /** Priced at the founder (KURUCU) renewal price. */
  founderPrice?: boolean;
  /** Interval the open renewal buys. */
  billingInterval?: BillingInterval;
}

export interface BillingIntervalState {
  /** Interval of the running period; mid-period purchases use it. */
  interval: BillingInterval;
  /** A switch that takes effect at the next renewal. */
  pendingInterval: BillingInterval | null;
  /** Interval the next renewal will be in (pending ?? current). */
  nextInterval: BillingInterval;
}

export interface LicensingSnapshot {
  entitlements: EntitlementSet;
  license: LicenseState;
  credits: Record<string, number>;
  owned: OwnedProduct[];
  renewal: RenewalSummary | null;
  /** The 14-day Pro trial a new restaurant gets; null/absent once it ended. */
  trial?: { endsAt: string; daysLeft: number } | null;
  /** Absent on older backends — treat as yearly. */
  billing?: BillingIntervalState;
  /** Grant key → the cheapest product that provides it, priced for today. */
  offers: Record<string, Offer>;
  /**
   * Product code → whether it can be bought right now, decided by the SAME
   * function the pre-payment guard uses.
   *
   * The store used to decide this itself, by looking for an ownership row.
   * Anything granted without one — a comp, an operator override, every feature
   * the demo tenant holds — therefore showed a Buy button that checkout
   * refuses, and since a rejected line fails the whole cart, the customer
   * could not buy the product they actually wanted either.
   */
  purchasability: Record<
    string,
    {
      ok: boolean;
      reason?: string;
      message?: string;
      /** A pre-order product the named coupon's bundle may still carry. */
      preorderCoupon?: string;
    }
  >;
}

export const licensingKeys = {
  me: () => ['licensing', 'me'] as const,
  pricing: () => ['licensing', 'pricing'] as const,
};

/**
 * ONE request for everything the shell needs: entitlements, licence state,
 * credit balances, owned products, the open renewal, and the current price of
 * every purchasable capability.
 *
 * It replaces three separate calls the app used to make on every page load,
 * but the reason it exists is not the round trips — it is that the upsell
 * price and the checkout price now come from the same catalog read. The old
 * frontend derived upsell copy from a hardcoded feature→plan table that
 * nothing kept in sync with what the customer would actually be charged.
 */
export function useLicensing() {
  return useQuery({
    queryKey: licensingKeys.me(),
    queryFn: async () => {
      const { data } = await api.get<LicensingSnapshot>('/v1/me/licensing');
      return data;
    },
    // Short enough that a purchase shows up promptly, long enough that a
    // navigation-heavy session does not re-fetch on every screen. Any mutation
    // that changes entitlement invalidates this key explicitly.
    staleTime: 30_000,
  });
}

export interface PricingProduct {
  code: string;
  name: string;
  description: string | null;
  kind: string;
  billing: string;
  priceCents: number;
  /** Monthly list price for annual products; null otherwise. */
  monthlyPriceCents?: number | null;
  currency: string;
  creditKind: string | null;
  creditUnits: number | null;
  requiresLicense: boolean;
  /** Catalog codes that must be owned (ACTIVE) or in the same cart. */
  deps: string[];
  sortOrder: number;
  /** Listed but not deliverable yet: a free pre-order, not a sale. */
  preorder?: boolean;
}

export interface InvoiceLine {
  lineNo: number;
  kind: string;
  code: string;
  name: string;
  qty: number;
  unitCents: number;
  subtotalCents: number;
  periodStart: string | null;
  periodEnd: string | null;
}

export interface TenantInvoice {
  id: string;
  invoiceNumber: string;
  status: string;
  kind: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  issuedAt: string;
  lines: InvoiceLine[];
}

/**
 * Itemized invoices for the à-la-carte world.
 *
 * Reads `tenant_invoices`, not the legacy `invoices` archive — the two coexist
 * deliberately (that table holds tax records behind a NOT NULL subscriptionId)
 * and only one of them describes a purchase anybody can still make.
 */
export function useTenantInvoices() {
  return useQuery({
    queryKey: ['licensing', 'invoices'] as const,
    queryFn: async () => {
      const { data } = await api.get<{ invoices: TenantInvoice[] }>(
        '/v1/me/invoices',
      );
      return data.invoices;
    },
    staleTime: 60_000,
  });
}

/** Public price list — the same rows checkout prices from. */
export function useCatalogPricing() {
  return useQuery({
    queryKey: licensingKeys.pricing(),
    queryFn: async () => {
      const { data } = await api.get<{ products: PricingProduct[] }>(
        '/v1/catalog/pricing',
      );
      return data.products;
    },
    staleTime: 5 * 60_000,
  });
}

/** The founder ("Kurucu") package, while it can still be bought. */
export interface FounderOffer {
  code: string;
  bundleCodes: string[];
  bundleCents: number;
  extras: Record<string, number>;
  renewalBundleCents: number | null;
  validUntil: string;
  maxRedemptions: number;
  remaining: number;
}

/** `GET /v1/catalog/founder-offer` — null once it is over or full. */
export function useFounderOffer() {
  return useQuery({
    queryKey: ['licensing', 'founder-offer'] as const,
    queryFn: async () => {
      const { data } = await api.get<{ offer: FounderOffer | null }>(
        '/v1/catalog/founder-offer',
      );
      return data?.offer ?? null;
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Kuruş → "₺1.254,66". */
export function formatCents(cents: number, currency = 'TRY'): string {
  return formatCurrency(cents / 100, currency);
}

/** Stored card + auto-renew state (`GET /v1/billing/auto-renew`). */
export interface AutoRenewSummary {
  autoRenew: boolean;
  billingInterval: BillingInterval;
  /** Switch waiting for the next renewal, if any. */
  pendingBillingInterval?: BillingInterval | null;
  /** When the next renewal starts and which interval it buys. */
  nextRenewal?: { at: string; interval: BillingInterval } | null;
  card: {
    last4: string | null;
    brand: string | null;
    bank: string | null;
    expMonth: string | null;
    expYear: string | null;
    savedAt: string | null;
    requireCvv: boolean;
  } | null;
  nextCharge: {
    renewalCycleId: string;
    chargeAt: string;
    anniversaryAt: string;
    amountCents: number;
    currency: string;
    billingInterval?: BillingInterval;
  } | null;
}

const autoRenewKey = ['licensing', 'auto-renew'] as const;

export function useAutoRenew(enabled = true) {
  return useQuery({
    queryKey: autoRenewKey,
    queryFn: async () => {
      const { data } = await api.get<AutoRenewSummary>('/v1/billing/auto-renew');
      return data;
    },
    enabled,
    staleTime: 60_000,
  });
}

export function useSetAutoRenew() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (autoRenew: boolean) => {
      const { data } = await api.patch<AutoRenewSummary>('/v1/billing/auto-renew', {
        autoRenew,
      });
      return data;
    },
    onSuccess: (data) => qc.setQueryData(autoRenewKey, data),
  });
}

/**
 * Switch yearly ↔ monthly. The switch never touches the running period: it
 * applies at the next renewal, and an untouched open renewal is re-priced.
 */
export function useSetBillingInterval() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (billingInterval: BillingInterval) => {
      const { data } = await api.patch<AutoRenewSummary>('/v1/billing/interval', {
        billingInterval,
      });
      return data;
    },
    onSuccess: (data) => {
      qc.setQueryData(autoRenewKey, data);
      void qc.invalidateQueries({ queryKey: licensingKeys.me() });
    },
  });
}

export function useRemoveStoredCard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.delete<AutoRenewSummary>('/v1/billing/card');
      return data;
    },
    onSuccess: (data) => qc.setQueryData(autoRenewKey, data),
  });
}
