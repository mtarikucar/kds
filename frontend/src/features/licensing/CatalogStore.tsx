import { useEffect, useMemo, useState } from 'react';
import api from '../../lib/api';
import { useTranslation } from 'react-i18next';
import { Check, Lock, Minus, Plus, ShoppingCart } from 'lucide-react';
import { useEntitlements } from '../../contexts/SubscriptionContext';
import {
  BillingInterval,
  formatCents,
  PricingProduct,
  useCatalogPricing,
  useFounderOffer,
} from './licensingApi';
import PackageCards, { PackageKey, PRO_CODE, STANDARD_CODE } from './PackageCards';
import { cyclePriceCents, yearlySavingCents } from '../../lib/monthlyPrice';
import { usePurchaseAddOnViaCheckout } from '../marketplace/marketplaceApi';
import CheckoutConsent, { useConsentComplete } from '../legal/CheckoutConsent';
import Button from '../../components/ui/Button';

/** Display order of the catalog sections. */
const KIND_ORDER = [
  'license',
  'module',
  'integration',
  'capacity',
  'credit',
  'service',
] as const;

/** Kinds listed as add-ons under the package cards. The licence is a card. */
const LIST_KINDS = ['module', 'integration', 'capacity'] as const;
/** Bought rarely, after a module: folded under one "Kontör ve hizmetler". */
const EXTRA_KINDS = new Set(['credit', 'service']);

/** Kinds you can hold more than one of, so they get a quantity stepper. */
const COUNTABLE_KINDS = new Set(['capacity', 'credit']);

const LICENCE_CODE = 'license_annual';

/**
 * Semt is in the delivery bundle's future, not in the catalog.
 *
 * It has no `marketplace_addons` row, no price and nothing to tick: a
 * published zero-price row would punch straight through purchase()'s payment
 * gate (catalog-validation.ts:242-250). So the storefront advertises it as a
 * static, unbuyable line — no button, no checkbox, no network call.
 */
const SemtComingSoonRow = () => {
  const { t } = useTranslation(['licensing', 'common']);
  return (
    <li
      data-testid="semt-coming-soon"
      className="flex items-start justify-between gap-4 px-4 py-3"
    >
      <div>
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
          {t('licensing:store.semt.title')}
        </p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
          {t('licensing:store.semt.description')}
        </p>
      </div>
      <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700 ring-1 ring-inset ring-sky-200/60 dark:bg-sky-950/40 dark:text-sky-300">
        {t('licensing:store.semt.badge')}
      </span>
    </li>
  );
};

/**
 * The à-la-carte storefront, built as a bill rather than a wall of cards.
 *
 * Products are sold individually, and buying them one card at a time meant one
 * checkout — one consent, one card entry, one PayTR round trip — per product,
 * with the running cost never shown anywhere. A tenant kitting out a new
 * restaurant wants the licence, two modules and a credit pack, and wants to
 * know what that comes to before they commit. So: tick what you want, watch the
 * total, pay once.
 *
 * Every line shows two numbers, because either alone misleads. The prorated
 * price is what this tenant pays TODAY — a mid-year purchase runs only to the
 * anniversary — and the annual price is what it costs at renewal. Both come
 * from the licensing snapshot, the same catalog read checkout prices from, so
 * the total on screen is the total charged.
 */
interface CouponQuote {
  totalCents: number;
  /** Next renewal of this basket, at the coupon's renewal price. */
  renewalCents?: number;
  couponCode?: string;
  warnings: Array<{ code: string; ref: string }>;
}

function initialCoupon(): string {
  try {
    return (
      new URLSearchParams(window.location.search).get('kupon') ?? ''
    )
      .trim()
      .toUpperCase();
  } catch {
    return '';
  }
}

const CatalogStore = ({ focusCode }: { focusCode?: string }) => {
  const { t } = useTranslation(['licensing', 'common']);
  const { data: products, isLoading } = useCatalogPricing();
  const { data: founderOffer } = useFounderOffer();
  const { license, snapshot } = useEntitlements();
  const purchase = usePurchaseAddOnViaCheckout();
  const [busy, setBusy] = useState(false);
  // code → quantity. Absent means unticked.
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [acceptedDocs, setAcceptedDocs] = useState<string[]>([]);
  // Products the tenant left a free pre-order for in this session.
  const [preordered, setPreordered] = useState<Record<string, 'sending' | 'done' | 'error'>>({});
  const leavePreorder = async (code: string) => {
    setPreordered((prev) => ({ ...prev, [code]: 'sending' }));
    try {
      await api.post('/contact/preorder', { addOnCode: code });
      setPreordered((prev) => ({ ...prev, [code]: 'done' }));
    } catch {
      setPreordered((prev) => ({ ...prev, [code]: 'error' }));
    }
  };
  const consentGiven = useConsentComplete(acceptedDocs);

  // Yearly or monthly. The interval is tenant-wide: once a licence runs, every
  // purchase is in the running period's interval (the server refuses a
  // mismatch) and switching happens on the Licence page, at the next renewal.
  // Only a first purchase picks freely.
  const currentInterval: BillingInterval = snapshot?.billing?.interval ?? 'annual';
  const intervalLocked = license.status === 'active' || license.status === 'grace';
  const [pickedInterval, setPickedInterval] = useState<BillingInterval>('annual');
  const interval: BillingInterval = intervalLocked ? currentInterval : pickedInterval;
  const renewalInterval: BillingInterval = intervalLocked
    ? (snapshot?.billing?.nextInterval ?? currentInterval)
    : interval;

  /**
   * Can this product be bought — the SERVER's answer, not ours.
   *
   * The store used to ask "is there an ownership row?", which is a different
   * question from the one checkout asks ("is this already covered by your
   * entitlements?"). Anything granted without a row — a comp, an operator
   * override, the whole demo tenant — was offered for sale and then refused at
   * checkout with ADDON_ALREADY_GRANTED, taking the rest of the basket with
   * it, because one rejected line fails the cart.
   */
  const blockedReason = (code: string): string | null => {
    const verdict = snapshot?.purchasability?.[code];
    return verdict && !verdict.ok ? (verdict.reason ?? 'BLOCKED') : null;
  };

  // Offers are keyed by GRANT key, not by product code, so index them by code
  // once rather than guessing which key a product happens to grant.
  // Offers were priced in the tenant's current interval; when the customer
  // picks the other one (first purchase only) they no longer apply.
  const offerByCode = useMemo(() => {
    const map = new Map<string, { proratedCents: number; periodEnd: string | null }>();
    for (const offer of Object.values(snapshot?.offers ?? {})) {
      if ((offer.billingInterval ?? 'annual') !== interval) continue;
      map.set(offer.code, {
        proratedCents: offer.proratedCents,
        periodEnd: offer.periodEnd,
      });
    }
    return map;
  }, [snapshot, interval]);

  const byCode = useMemo(() => {
    const map = new Map<string, PricingProduct>();
    for (const product of products ?? []) map.set(product.code, product);
    return map;
  }, [products]);

  const grouped = useMemo(() => {
    const by = new Map<string, PricingProduct[]>();
    for (const product of products ?? []) {
      if (!by.has(product.kind)) by.set(product.kind, []);
      by.get(product.kind)!.push(product);
    }
    return by;
  }, [products]);

  const isSoon = (product: PricingProduct) =>
    snapshot?.purchasability?.[product.code]?.reason === 'ADDON_PREORDER_ONLY' ||
    !!product.preorder;
  const listGroups = new Map<string, PricingProduct[]>();
  const soonProducts: PricingProduct[] = [];
  const extraProducts: PricingProduct[] = [];
  for (const kind of KIND_ORDER) {
    if (kind === 'license') continue;
    for (const product of grouped.get(kind) ?? []) {
      // Standart and Pro are sold through their package cards, never as rows.
      if (product.code === PRO_CODE || product.code === STANDARD_CODE) continue;
      if (isSoon(product)) soonProducts.push(product);
      else if (EXTRA_KINDS.has(kind)) extraProducts.push(product);
      else {
        if (!listGroups.has(kind)) listGroups.set(kind, []);
        listGroups.get(kind)!.push(product);
      }
    }
  }

  // Arriving from an upsell ("buy Personnel to continue") should land with that
  // line already ticked — the customer already said what they wanted.
  useEffect(() => {
    if (!focusCode || !byCode.has(focusCode) || blockedReason(focusCode)) return;
    setPicked((prev) => (focusCode in prev ? prev : { ...prev, [focusCode]: 1 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusCode, byCode, snapshot]);

  // Grace counts as having a licence: the capability is live and buying a
  // second one is refused. Only 'none' and 'expired' need one added.
  const needsLicence = license.status === 'none' || license.status === 'expired';

  /** List price of one cycle in the chosen interval (one-time: the price). */
  const cycleCents = (product: PricingProduct) =>
    cyclePriceCents(product, interval) ?? product.priceCents;

  /** Today's price for one unit — prorated when the engine priced it. */
  const unitCents = (product: PricingProduct) =>
    offerByCode.get(product.code)?.proratedCents ?? cycleCents(product);

  const pickedLines = useMemo(
    () =>
      Object.entries(picked)
        .map(([code, qty]) => ({ product: byCode.get(code), qty }))
        .filter((l): l is { product: PricingProduct; qty: number } => !!l.product),
    [picked, byCode],
  );

  // The licence rides along when something on the bill needs one: the server
  // rejects a licence-gated line without it, and letting the customer discover
  // that at the payment page would be hostile. Shown as a real line, never a
  // surprise on the receipt.
  const licenceAutoAdded =
    needsLicence &&
    !(LICENCE_CODE in picked) &&
    pickedLines.some((l) => l.product.requiresLicense);

  // Codes that SATISFY a dependency: ACTIVE ownership only. purchase()'s dep
  // check is ACTIVE-only (tenant-marketplace.service.ts:229-242), so treating
  // a past_due parent as "owned" would leave the prerequisite off the bill and
  // the whole cart would 409 at intent.
  const activeOwnedCodes = useMemo(
    () =>
      new Set(
        (snapshot?.owned ?? [])
          .filter((o) => o.status === 'active')
          .map((o) => o.code),
      ),
    [snapshot],
  );

  /** Transitively collect the prerequisites of every ticked line. */
  const depAutoAdded = useMemo(() => {
    const out = new Map<string, PricingProduct>();
    const seen = new Set<string>();
    const walk = (code: string) => {
      if (seen.has(code)) return;
      seen.add(code);
      for (const dep of byCode.get(code)?.deps ?? []) {
        if (activeOwnedCodes.has(dep) || dep in picked || out.has(dep)) {
          walk(dep);
          continue;
        }
        const depProduct = byCode.get(dep);
        // Putting a line the server calls unpurchasable into the cart makes
        // the server reject the ENTIRE cart. Such a row is shown blocked
        // instead (see dependencyBlocked below) and never auto-added.
        if (!depProduct || blockedReason(dep)) continue;
        out.set(dep, depProduct);
        walk(dep);
      }
    };
    for (const code of Object.keys(picked)) walk(code);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, byCode, activeOwnedCodes, snapshot]);

  /**
   * The dependency this product needs but cannot get — neither actively owned
   * nor purchasable. Returning the dep CODE (not a boolean) lets the row name
   * it in the message.
   */
  const dependencyBlocked = (product: PricingProduct): string | null => {
    for (const dep of product.deps ?? []) {
      if (activeOwnedCodes.has(dep) || dep in picked) continue;
      if (!byCode.has(dep) || blockedReason(dep)) return dep;
    }
    return null;
  };

  const licenceProduct = byCode.get(LICENCE_CODE);
  const billLines = useMemo(() => {
    const lines = [...pickedLines];
    // Reading order on the receipt: licence → parent module → what was ticked.
    for (const product of [...depAutoAdded.values()].reverse()) {
      lines.unshift({ product, qty: 1 });
    }
    if (licenceAutoAdded && licenceProduct) {
      lines.unshift({ product: licenceProduct, qty: 1 });
    }
    return lines;
  }, [pickedLines, depAutoAdded, licenceAutoAdded, licenceProduct]);

  const listTotalCents = billLines.reduce(
    (sum, l) => sum + unitCents(l.product) * l.qty,
    0,
  );

  // Launch coupon. The SERVER prices it (POST /v1/checkout/quote, the same
  // pricer checkout charges from); the store only shows that answer. A link
  // like /admin/license?kupon=KURUCU arrives with the code already applied.
  const [couponInput, setCouponInput] = useState(() => initialCoupon());
  const [coupon, setCoupon] = useState(() => initialCoupon());
  const cartItems = billLines.map((l) => ({
    type: 'addon' as const,
    code: l.product.code,
    qty: l.qty,
  }));
  const cartKey = JSON.stringify(cartItems);
  const [couponQuote, setCouponQuote] = useState<{
    isFetching: boolean;
    data?: CouponQuote;
  }>({ isFetching: false });
  useEffect(() => {
    if (!coupon || cartItems.length === 0) {
      setCouponQuote({ isFetching: false });
      return;
    }
    let cancelled = false;
    setCouponQuote({ isFetching: true });
    api
      .post<CouponQuote>('/v1/checkout/quote', {
        items: cartItems,
        couponCode: coupon,
        billingInterval: interval,
      })
      .then((r) => !cancelled && setCouponQuote({ isFetching: false, data: r.data }))
      .catch(() => !cancelled && setCouponQuote({ isFetching: false }));
    return () => {
      cancelled = true;
    };
    // cartKey stands in for cartItems, which is a new array every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coupon, cartKey, interval]);
  // A pre-order line only rides in on its coupon's bundle; take it off the
  // bill when that coupon goes, or checkout refuses the whole cart.
  useEffect(() => {
    setPicked((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const code of Object.keys(prev)) {
        const verdict = snapshot?.purchasability?.[code];
        if (verdict?.reason !== 'ADDON_PREORDER_ONLY') continue;
        if (verdict.preorderCoupon && verdict.preorderCoupon === coupon) continue;
        delete next[code];
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [coupon, snapshot]);
  const couponApplied = !!coupon && !!couponQuote.data?.couponCode;
  const couponWarning = coupon
    ? couponQuote.data?.warnings.find((w) => w.code.startsWith('coupon_'))
    : undefined;
  const totalCents = couponApplied ? couponQuote.data!.totalCents : listTotalCents;
  // What the same basket costs at the next renewal: a whole cycle, no
  // proration. With the founder coupon the server prices it (the bundle
  // renews once at the founder price); otherwise it is the list price.
  const listRenewalCents = billLines.reduce((sum, l) => {
    const cycle = cyclePriceCents(l.product, renewalInterval);
    return cycle === null ? sum : sum + cycle * l.qty;
  }, 0);
  // What paying yearly saves on this basket, for the toggle.
  const yearlySaving = billLines.reduce(
    (sum, l) => sum + yearlySavingCents(l.product) * l.qty,
    0,
  );
  const monthly = interval === 'monthly';
  const renewalCents =
    couponApplied && couponQuote.data!.renewalCents !== undefined
      ? couponQuote.data!.renewalCents
      : listRenewalCents;

  const toggle = (product: PricingProduct) =>
    setPicked((prev) => {
      const next = { ...prev };
      if (product.code in next) delete next[product.code];
      else next[product.code] = 1;
      return next;
    });

  const setQty = (code: string, qty: number) =>
    setPicked((prev) => ({ ...prev, [code]: Math.max(1, Math.min(99, qty)) }));

  const extrasOpen = extraProducts.some(
    (p) => p.code === focusCode || p.code in picked,
  );

  // The coupon box stays folded unless a code is in play: most buyers never
  // have one, and an empty "Kupon kodu" field reads as "you are missing a
  // discount". The founder package applies its own code from its card.
  const [couponOpen, setCouponOpen] = useState(() => !!initialCoupon());

  const scrollToBill = () =>
    document
      .getElementById('catalog-bill')
      ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });

  // Founder price = Pro's first year, yearly only, for a business buying its
  // first licence.
  const founderBlocked =
    !needsLicence || (intervalLocked && currentInterval === 'monthly');
  const ownsLive = (code: string) =>
    (snapshot?.owned ?? []).some(
      (o) => o.code === code && (o.status === 'active' || o.status === 'past_due'),
    );
  // null = nothing bought yet (on the trial, or the trial ran out).
  const currentPackage: PackageKey | null = needsLicence
    ? null
    : ownsLive(PRO_CODE)
      ? 'pro'
      : ownsLive(STANDARD_CODE)
        ? 'standard'
        : 'starter';
  const trial = snapshot?.trial ?? null;

  const selectPackage = (key: PackageKey) => {
    const want: string[] = [];
    if (needsLicence) want.push(LICENCE_CODE);
    if (key !== 'starter' && !ownsLive(STANDARD_CODE)) want.push(STANDARD_CODE);
    if (key === 'pro') want.push(PRO_CODE);
    setPicked((prev) => {
      const next: Record<string, number> = { ...prev };
      for (const code of [LICENCE_CODE, STANDARD_CODE, PRO_CODE]) delete next[code];
      for (const code of want) next[code] = 1;
      return next;
    });
    if (key === 'pro' && founderOffer && !founderBlocked && interval === 'annual') {
      setCoupon(founderOffer.code);
      setCouponInput(founderOffer.code);
      setCouponOpen(true);
    } else if (founderOffer && coupon === founderOffer.code) {
      setCoupon('');
      setCouponInput('');
    }
    scrollToBill();
  };

  const pay = async () => {
    if (billLines.length === 0 || !consentGiven) return;
    setBusy(true);
    try {
      await purchase.mutateAsync({
        items: billLines.map((l) => ({
          type: 'addon' as const,
          code: l.product.code,
          qty: l.qty,
        })),
        acceptedDocumentIds: acceptedDocs,
        ...(couponApplied ? { couponCode: coupon } : {}),
        billingInterval: interval,
      });
    } finally {
      setBusy(false);
    }
  };

  const renderRow = (product: PricingProduct) => {
                // Credits and extra branches are bought repeatedly; a module is
                // owned once, so owning it takes it off the menu.
                const repeatable = COUNTABLE_KINDS.has(product.kind);
                const rawBlocked = blockedReason(product.code);
                // Listed but not deliverable yet. Not for sale on its own; the
                // founder bundle may still carry it while its coupon is on.
                const isPreorder = rawBlocked === 'ADDON_PREORDER_ONLY';
                const preorderCoupon =
                  snapshot?.purchasability?.[product.code]?.preorderCoupon;
                const preorderInBundle =
                  isPreorder && !!preorderCoupon && coupon === preorderCoupon;
                const blocked = isPreorder ? null : rawBlocked;
                // A blocked line is unbuyable for a reason the server named.
                // `LICENSE_REQUIRED` is not one of them here: the store adds
                // the licence itself, so those stay tickable.
                const isOwned = !!blocked && blocked !== 'LICENSE_REQUIRED';
                const depBlocked = dependencyBlocked(product);
                const unbuyable =
                  isOwned || !!depBlocked || (isPreorder && !preorderInBundle);
                const isLicenceAuto =
                  product.code === LICENCE_CODE && licenceAutoAdded;
                const checked = product.code in picked || isLicenceAuto;
                const qty = picked[product.code] ?? 1;
                const today = unitCents(product);
                const cycle = cycleCents(product);
                const prorated = product.billing === 'annual' && today !== cycle;
                const offer = offerByCode.get(product.code);

                return (
                  <li
                    key={product.code}
                    id={`product-${product.code}`}
                    className={
                      focusCode === product.code
                        ? 'bg-blue-50/60 dark:bg-blue-950/30'
                        : undefined
                    }
                  >
                    <label
                      className={`flex items-start gap-3 p-3 sm:p-4 ${
                        unbuyable || isLicenceAuto
                          ? 'cursor-default'
                          : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500 disabled:opacity-60"
                        checked={isOwned || checked}
                        disabled={unbuyable || isLicenceAuto}
                        onChange={() => {
                          // `disabled` stops a real click, but a dispatched
                          // change event is not gated by the DOM the same
                          // way — without this guard a line the server would
                          // refuse (owned, max-quantity, or an unmet
                          // dependency) could still be forced into the cart.
                          if (unbuyable || isLicenceAuto) return;
                          toggle(product);
                        }}
                        aria-label={product.name}
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium text-gray-900 dark:text-gray-100">
                            {product.name}
                          </span>
                          {isOwned && (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                              <Check size={12} />
                              {blocked === 'ADDON_MAX_QUANTITY'
                                ? t('licensing:store.maxReached')
                                : t('licensing:store.owned')}
                            </span>
                          )}
                          {isPreorder && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                              {t('licensing:store.preorder.badge')}
                            </span>
                          )}
                          {isLicenceAuto && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                              <Lock size={12} />
                              {t('licensing:store.licenceAuto')}
                            </span>
                          )}
                        </div>
                        {product.description && (
                          <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">
                            {product.description}
                          </p>
                        )}
                        {isPreorder && (
                          <span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">
                            {preorderInBundle
                              ? t('licensing:store.preorder.inBundle')
                              : t('licensing:store.preorder.note')}
                          </span>
                        )}
                        {isPreorder && !preorderInBundle && (
                          <button
                            type="button"
                            data-testid={`preorder-${product.code}`}
                            onClick={(e) => {
                              e.preventDefault();
                              if (preordered[product.code] === 'done') return;
                              void leavePreorder(product.code);
                            }}
                            disabled={
                              preordered[product.code] === 'sending' ||
                              preordered[product.code] === 'done'
                            }
                            className="mt-2 rounded-md border border-amber-300 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-60 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/40"
                          >
                            {preordered[product.code] === 'done'
                              ? t('licensing:store.preorder.done')
                              : preordered[product.code] === 'error'
                                ? t('licensing:store.preorder.retry')
                                : t('licensing:store.preorder.cta')}
                          </button>
                        )}
                        {depBlocked && (
                          <span className="block text-xs text-amber-600 dark:text-amber-400">
                            {t('licensing:store.blocked.dependencyUnavailable', {
                              dep: byCode.get(depBlocked)?.name ?? depBlocked,
                            })}
                          </span>
                        )}
                        {checked && repeatable && !isOwned && (
                          <div
                            className="mt-2 inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-gray-700"
                            // The stepper lives inside the row's <label>; without
                            // this the browser forwards its clicks to the
                            // checkbox and every +/- also unticks the line.
                            onClick={(e) => e.preventDefault()}
                          >
                            <button
                              type="button"
                              onClick={() => setQty(product.code, qty - 1)}
                              disabled={qty <= 1}
                              aria-label={t('licensing:store.decrease')}
                              className="px-2 py-1 text-gray-600 disabled:opacity-40 dark:text-gray-400"
                            >
                              <Minus size={14} />
                            </button>
                            <span className="min-w-[2ch] text-center text-sm tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => setQty(product.code, qty + 1)}
                              aria-label={t('licensing:store.increase')}
                              className="px-2 py-1 text-gray-600 dark:text-gray-400"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="shrink-0 text-end">
                        <div className="font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                          {formatCents(today, product.currency)}
                        </div>
                        <div className="text-xs text-gray-500">
                          {prorated
                            ? t(
                                monthly
                                  ? 'licensing:store.thenPerMonth'
                                  : 'licensing:store.thenPerYear',
                                monthly
                                  ? { monthly: formatCents(cycle, product.currency) }
                                  : { annual: formatCents(cycle, product.currency) },
                              )
                            : product.billing === 'annual'
                              ? t(
                                  monthly
                                    ? 'licensing:store.perMonth'
                                    : 'licensing:store.perYear',
                                )
                              : t('licensing:store.oneTime')}
                        </div>
                        {prorated && offer?.periodEnd && (
                          <div className="text-xs text-gray-400">
                            {t('licensing:store.untilDate', {
                              date: new Date(offer.periodEnd).toLocaleDateString('tr-TR'),
                            })}
                          </div>
                        )}
                      </div>
                    </label>
                  </li>
                );
  };

  if (isLoading) {
    return <div className="p-6 text-sm text-gray-500">{t('common:loading')}</div>;
  }

  if (grouped.size === 0) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-gray-500">{t('licensing:store.empty')}</p>
        {/* Second render site, and not optional: a tenant whose filtered
            catalog is empty takes this branch and would otherwise never see
            that Semt is coming. */}
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-900">
          <SemtComingSoonRow />
        </ul>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      {/* ── The checklist ───────────────────────────────────────────── */}
      <div className="space-y-6">
        <div className="space-y-1">
          <div
            role="radiogroup"
            aria-label={t('licensing:store.interval.label')}
            className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-800"
          >
            {(['annual', 'monthly'] as const).map((value) => {
              const active = interval === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`interval-${value}`}
                  disabled={intervalLocked && !active}
                  onClick={() => !intervalLocked && setPickedInterval(value)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-gray-100'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400'
                  }`}
                >
                  {t(`licensing:store.interval.${value}`)}
                  {value === 'annual' && (
                    <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                      {yearlySaving > 0
                        ? t('licensing:store.interval.saving', {
                            amount: formatCents(yearlySaving),
                          })
                        : t('licensing:store.interval.savingGeneric')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {intervalLocked && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {t('licensing:store.interval.locked')}
            </p>
          )}
          {monthly && (
            <p
              data-testid="monthly-note"
              className="text-xs text-gray-600 dark:text-gray-400"
            >
              {t('licensing:store.interval.monthlyNote')}
            </p>
          )}
        </div>

        {trial && (
          <p
            data-testid="pro-trial-note"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            {t('licensing:packages.trialRunning', { count: trial.daysLeft })}
          </p>
        )}
        {!trial && needsLicence && (
          <p
            data-testid="trial-ended-note"
            className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
          >
            {t('licensing:packages.trialEnded')}
          </p>
        )}
        {currentPackage !== 'pro' && (products?.length ?? 0) > 0 && (
          <PackageCards
            products={products ?? []}
            interval={interval}
            founder={founderBlocked ? null : founderOffer}
            current={currentPackage}
            onSelect={selectPackage}
            ctaLabel={(key) => t(`licensing:packages.cta.${key}`)}
          />
        )}
        {currentPackage === 'pro' && (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            {t('licensing:packages.activeNote')}
          </p>
        )}

        <div>
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
            {t('licensing:store.addonsTitle')}
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {t('licensing:store.checklistHint')}
          </p>
        </div>

        {/* Said once, here, rather than on each gated row. Repeated per line it
            was noise — it appeared on products the tenant already owns, and it
            kept promising to add a licence that was already on the bill. When
            it becomes relevant the licence shows up as a real line, labelled. */}
        {needsLicence && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            {t('licensing:store.licenceFirst')}
          </p>
        )}

        {LIST_KINDS.filter((k) => (listGroups.get(k)?.length ?? 0) > 0 || k === 'integration').map((kind) => (
          <section key={kind}>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
              {t(`licensing:store.kind.${kind}`)}
            </h2>
            <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-900">
              {kind === 'integration' && <SemtComingSoonRow />}
              {(listGroups.get(kind) ?? []).map(renderRow)}
            </ul>
          </section>
        ))}

        {/* Not deliverable yet. Kept apart so the buyable list above reads as
            "what I can have today", the way competitors list only what ships. */}
        {soonProducts.length > 0 && (
          <section data-testid="catalog-soon">
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
              {t('licensing:store.soonTitle')}
            </h2>
            <p className="mb-2 text-xs text-gray-500">{t('licensing:store.soonHint')}</p>
            <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-900">
              {soonProducts.map(renderRow)}
            </ul>
          </section>
        )}

        {/* Credits and one-off services are bought rarely and only after a
            module; folded so they do not compete with the packages. */}
        {extraProducts.length > 0 && (
          <details
            className="group rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
            open={extrasOpen}
          >
            <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium text-gray-700 dark:text-gray-300">
              {t('licensing:store.extrasTitle')}
            </summary>
            <ul className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-800 dark:border-gray-800">
              {extraProducts.map(renderRow)}
            </ul>
          </details>
        )}

        {/* On a phone the bill sits below the whole catalog, so ticking a line
            gives no feedback until you scroll past every section. Mirrors the POS
            sticky cart bar (components/pos/StickyCartBar): running total always
            visible, one tap to act. Hidden at lg, where the bill is beside the
            list and already in view. */}
        {billLines.length > 0 && (
          // sticky to the page's own scroll box, not fixed to the viewport:
          // between 768px and 1023px `lg:hidden` still renders this bar while
          // the sidebar is already docked at 256px, so a viewport-fixed bar put
          // its running total and its "N seçildi" label behind the sidebar.
          // It sits at the end of the tall catalog column so it has somewhere
          // to travel — a sticky box whose containing block is no taller than
          // itself never actually sticks.
          <div className="sticky bottom-0 z-40 border-t border-gray-200 bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md dark:border-gray-800 dark:bg-gray-900/95 lg:hidden">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs text-gray-500">
                  {t('licensing:store.selectedCount', { count: billLines.length })}
                </div>
                <div className="text-lg font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                  {formatCents(totalCents)}
                </div>
              </div>
              <Button
                onClick={() => {
                  // Consent lives in the bill. Sending them there beats a
                  // disabled button with no explanation of what to do about it.
                  if (!consentGiven) {
                    document
                      .getElementById('catalog-bill')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    return;
                  }
                  void pay();
                }}
                disabled={busy}
                className="shrink-0"
              >
                <ShoppingCart size={16} className="mr-1" />
                {consentGiven
                  ? t('licensing:store.pay')
                  : t('licensing:store.reviewBill')}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* ── The bill ────────────────────────────────────────────────── */}
      <aside
        id="catalog-bill"
        className="space-y-4 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 lg:sticky lg:top-6"
      >
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          {t('licensing:store.billTitle')}
        </h2>

        {billLines.length === 0 ? (
          <p className="text-sm text-gray-500">{t('licensing:store.billEmpty')}</p>
        ) : (
          <ul className="space-y-2">
            {billLines.map((line) => (
              <li
                key={line.product.code}
                className="flex items-start justify-between gap-3 text-sm"
              >
                <span className="min-w-0 text-gray-700 dark:text-gray-300">
                  {line.product.name}
                  {line.qty > 1 && (
                    <span className="text-gray-500"> ×{line.qty}</span>
                  )}
                  {line.product.code === LICENCE_CODE && licenceAutoAdded && (
                    <span className="block text-xs text-amber-600 dark:text-amber-400">
                      {t('licensing:store.licenceAuto')}
                    </span>
                  )}
                  {depAutoAdded.has(line.product.code) && (
                    <span className="block text-xs text-amber-600 dark:text-amber-400">
                      {t('licensing:store.depAutoAddedNote')}
                    </span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums text-gray-900 dark:text-gray-100">
                  {formatCents(unitCents(line.product) * line.qty, line.product.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}

        {!couponOpen && !coupon ? (
          <button
            type="button"
            onClick={() => setCouponOpen(true)}
            className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            {t('licensing:store.coupon.have')}
          </button>
        ) : (
        <div className="space-y-2 border-t border-gray-200 pt-3 dark:border-gray-800">
          <label
            htmlFor="catalog-coupon"
            className="block text-xs font-semibold text-gray-900 dark:text-gray-100"
          >
            {t('licensing:store.coupon.label')}
          </label>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setCoupon(couponInput.trim().toUpperCase());
            }}
          >
            <input
              id="catalog-coupon"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value)}
              placeholder={t('licensing:store.coupon.placeholder')}
              autoComplete="off"
              className="min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1.5 text-sm uppercase dark:border-gray-700 dark:bg-gray-900"
            />
            {coupon ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCoupon('');
                  setCouponInput('');
                }}
              >
                {t('licensing:store.coupon.remove')}
              </Button>
            ) : (
              <Button type="submit" variant="outline" disabled={!couponInput.trim()}>
                {t('licensing:store.coupon.apply')}
              </Button>
            )}
          </form>
          {coupon && couponQuote.isFetching && (
            <p className="text-xs text-gray-500">{t('licensing:store.coupon.checking')}</p>
          )}
          {couponApplied && (
            <div className="flex items-center justify-between text-sm text-green-700 dark:text-green-400">
              <span>{t('licensing:store.coupon.applied', { code: coupon })}</span>
              <span className="tabular-nums">
                −{formatCents(listTotalCents - totalCents)}
              </span>
            </div>
          )}
          {couponWarning && !couponQuote.isFetching && (
            <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
              {t(`licensing:store.coupon.${couponWarning.code}`)}
            </p>
          )}
        </div>
        )}

        <div className="border-t border-gray-200 pt-3 dark:border-gray-800">
          <div className="flex items-center justify-between">
            <span className="font-medium text-gray-900 dark:text-gray-100">
              {t('licensing:store.total')}
            </span>
            <span className="text-lg font-semibold tabular-nums text-gray-900 dark:text-gray-100">
              {formatCents(totalCents)}
            </span>
          </div>
          {renewalCents > 0 && (
            // Today's figure is prorated to the anniversary, so it is smaller
            // than the recurring cost. Saying only the small number would set
            // the wrong expectation for next year.
            <p className="mt-1 text-xs text-gray-500">
              {t(
                couponApplied
                  ? 'licensing:store.renewalNoteCoupon'
                  : renewalInterval === 'monthly'
                    ? 'licensing:store.renewalNoteMonthly'
                    : 'licensing:store.renewalNote',
                { amount: formatCents(renewalCents) },
              )}
            </p>
          )}
        </div>

        <div className="border-t border-gray-200 pt-3 dark:border-gray-800">
          <h3 className="mb-2 text-xs font-semibold text-gray-900 dark:text-gray-100">
            {t('licensing:consent.title')}
          </h3>
          <CheckoutConsent accepted={acceptedDocs} onChange={setAcceptedDocs} />
        </div>

        <Button
          onClick={pay}
          disabled={billLines.length === 0 || !consentGiven || busy}
          title={
            billLines.length === 0
              ? t('licensing:store.billEmpty')
              : consentGiven
                ? undefined
                : t('licensing:consent.required')
          }
          className="w-full"
        >
          <ShoppingCart size={16} className="mr-1" />
          {busy
            ? t('licensing:store.paying')
            : t('licensing:store.payTotal', { amount: formatCents(totalCents) })}
        </Button>
      </aside>


      {/* Clears the fixed bar so the last row is never trapped under it. */}
    </div>
  );
};

export default CatalogStore;
