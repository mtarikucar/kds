import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { buildPageMetadata } from '@/lib/seo';
import { appHref } from '@/lib/urls';
import { Link } from '@/i18n/routing';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/sections/Footer';
import ProductImage from './ProductImage';

/**
 * Public hardware store. Pulls the catalogue from the backend at request time
 * (server-side) so the page is fully SEO-indexable. The API returns only
 * `published` rows, no auth required.
 *
 * The Next runtime caches the fetch for 5 minutes so a sudden traffic spike
 * doesn't hammer the backend. The cache headers on the API response control
 * downstream CDN behavior; the `revalidate` here is the server-side ISR knob.
 *
 * The "Buy" CTA bridges to the SPA at /admin/store?sku=<sku>. The SPA's
 * StorePage reads that query param, auto-adds the matching product to the
 * in-memory cart, and continues to checkout. If the visitor isn't logged in
 * yet, the SPA's auth guard redirects to /login first and bounces back
 * to the store with the query param preserved.
 */

export const revalidate = 300; // 5 minutes

interface HardwareProduct {
  id: string;
  sku: string;
  category: string;
  name: string;
  brand: string | null;
  model: string | null;
  description: string | null;
  // Outright purchase price. Hardware rental was retired in July 2026 —
  // the API still returns rentalMonthlyCents, but it is always null and
  // the storefront no longer reads or renders it.
  priceCents: number;
  currency: string;
  warrantyMonths: number;
  images: string[];
  stockStatus: string;
  // Free-form compatibility / metadata. We read two keys:
  //   - gibCertified: boolean — drives the GİB rosette on ÖKC products.
  //   - sourceUrl: string    — public manufacturer/reseller URL so customers
  //                            can verify the device exists.
  compat: Record<string, unknown> | null;
  // v2.8.87: free-form specs JSON; we surface `specs.headlineSpecs` as
  // a 1-3 chip strip on the card.
  specs: Record<string, unknown> | null;
  // v2.8.87: service-only metadata; rendered as inline chips on service
  // cards (durationHours + serviceType).
  serviceMeta: Record<string, unknown> | null;
  // v2.8.87: low-stock badge ("Son N adet") uses this.
  available: number;
  // Regulatory sale tier (TR law). Drives the CTA: a fiscal yazarkasa
  // (QUOTE_ONLY) or bank POS (PARTNER_REDIRECT) must NOT show a "Satın Al"
  // button. Treat undefined as DIRECT_SALE for back-compat.
  saleMode?: 'DIRECT_SALE' | 'QUOTE_ONLY' | 'PARTNER_REDIRECT' | 'RECOMMENDED_ONLY';
  partnerRedirect?: { partnerName?: string; partnerUrl?: string; disclaimer?: string } | null;
}

async function fetchProducts(): Promise<HardwareProduct[]> {
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? process.env.BACKEND_URL ?? 'https://hummytummy.com/api';
  try {
    const res = await fetch(`${apiBase}/v1/catalog/products`, {
      next: { revalidate: 300 },
    });
    if (!res.ok) return [];
    return (await res.json()) as HardwareProduct[];
  } catch {
    // If the backend is unreachable at build / request time we render an
    // empty store rather than crash. The CDN cached version stays warm.
    return [];
  }
}

// Categories rendered in this preferred order — ÖKC first because it's the
// legally required device and the typical entry point for a new resto;
// peripherals follow.
const CATEGORY_ORDER = [
  'yazarkasa',
  'pos_terminal',
  'printer',
  'kds_screen',
  'tablet',
  'scanner',
  'caller_id',
  'cash_drawer',
  'bridge',
  'scale',
  'accessory',
  'service',
];

function formatPrice(cents: number, currency: string): string {
  return (cents / 100).toLocaleString('tr-TR', {
    style: 'currency',
    currency: currency || 'TRY',
    maximumFractionDigits: 0,
  });
}

function gibCertified(p: HardwareProduct): boolean {
  return Boolean(p.compat && (p.compat as { gibCertified?: boolean }).gibCertified === true);
}

// Regulatory tier — undefined means DIRECT_SALE (back-compat). Only chooses
// which CTA the public storefront renders; the server is authoritative.
function saleModeOf(p: HardwareProduct): NonNullable<HardwareProduct['saleMode']> {
  return p.saleMode ?? 'DIRECT_SALE';
}

// Only trust an absolute http(s) URL as a clickable outbound link.
function safePartnerUrl(p: HardwareProduct): string | null {
  const u = p.partnerRedirect?.partnerUrl;
  return typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null;
}

function sourceUrl(p: HardwareProduct): string | null {
  const url = p.compat && (p.compat as { sourceUrl?: string }).sourceUrl;
  return typeof url === 'string' ? url : null;
}

function headlineSpecs(p: HardwareProduct): string[] {
  // Cap at 3 — anything more clutters the card. The admin chooses which
  // 3 to surface by ordering them in the specs.headlineSpecs array.
  const hs = p.specs && (p.specs as { headlineSpecs?: unknown[] }).headlineSpecs;
  if (!Array.isArray(hs)) return [];
  return hs
    .filter((s): s is string => typeof s === 'string')
    .slice(0, 3);
}

function serviceTypeChip(p: HardwareProduct): string | null {
  if (p.category !== 'service') return null;
  const meta = p.serviceMeta as { serviceType?: string } | null;
  if (!meta?.serviceType) return null;
  return meta.serviceType;
}

function durationHours(p: HardwareProduct): number | null {
  const meta = p.serviceMeta as { durationHours?: number } | null;
  return typeof meta?.durationHours === 'number' ? meta.durationHours : null;
}

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const messages = (await import(`@/i18n/messages/${locale}.json`)).default;
  return buildPageMetadata({ locale, path: '/store', meta: messages.store.meta });
}

export default async function StorePage({ params }: Props) {
  // Without setRequestLocale this page opts out of static rendering entirely,
  // which made the `revalidate = 300` above dead code — every request rebuilt
  // it server-side.
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('store');
  const products = await fetchProducts();

  // Group + sort by CATEGORY_ORDER. Unknown categories fall to the end.
  const byCategory = products.reduce<Record<string, HardwareProduct[]>>((acc, p) => {
    (acc[p.category] ||= []).push(p);
    return acc;
  }, {});
  const orderedCategories = [
    ...CATEGORY_ORDER.filter((c) => byCategory[c]),
    ...Object.keys(byCategory).filter((c) => !CATEGORY_ORDER.includes(c)),
  ];

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24">
          <div className="mb-8">
            <a href={appHref('/')} className="text-sm text-slate-500 hover:text-slate-900 transition-colors">
              ← {t('backToHome')}
            </a>
          </div>

          <div className="mb-10">
            <span className="inline-block rounded-full bg-orange-50 px-3 py-1 text-xs font-medium text-orange-700">
              {t('headerBadge')}
            </span>
            <h1 className="mt-3 text-3xl md:text-4xl font-bold text-slate-900 mb-4">
              {t('title')}
            </h1>
            <p className="text-slate-500 max-w-2xl">{t('subtitle')}</p>
          </div>

          {/* Category quick-nav. Anchor links jump to the section headers
              below; sticky on desktop so the visitor doesn't have to scroll
              back up. Server-rendered, zero client JS. */}
          {orderedCategories.length > 0 && (
            <nav
              aria-label={t('title')}
              // Navbar.tsx is h-16 mobile / h-20 desktop; match both
              // breakpoints so the sticky pills land flush with the
              // header instead of sliding under it on lg+.
              className="sticky top-16 lg:top-20 z-20 -mx-4 mb-10 border-b border-slate-200 bg-white/95 backdrop-blur px-4 py-3"
            >
              <div className="flex flex-wrap gap-2">
                {orderedCategories.map((c) => (
                  <a
                    key={c}
                    href={`#cat-${c}`}
                    className="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                    {(t as any)(`categories.${c}`) || c.replace(/_/g, ' ')}
                  </a>
                ))}
              </div>
            </nav>
          )}

          {products.length === 0 ? (
            <div className="rounded-lg border border-dashed p-16 text-center text-slate-500">
              {t('loadError')}
            </div>
          ) : (
            <>
              {/* v2.8.87: services get a dedicated section above the hardware
                  grid so buyers immediately see that installation/integration
                  is something we sell, not an afterthought tucked at the end. */}
              {byCategory['service'] && byCategory['service'].length > 0 && (
                <section id="cat-service" className="mb-16 scroll-mt-32">
                  <h2 className="mb-2 text-2xl font-semibold text-slate-900">
                    {t('services.sectionTitle')}
                  </h2>
                  <p className="mb-6 max-w-3xl text-sm text-slate-600">
                    {t('services.sectionSubtitle')}
                  </p>
                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                    {byCategory['service'].map((p) => (
                      <ServiceCard key={p.id} p={p} t={t} />
                    ))}
                  </div>
                </section>
              )}

              {orderedCategories
                .filter((c) => c !== 'service')
                .map((category) => {
                  const items = byCategory[category];
                  return (
                    <section key={category} id={`cat-${category}`} className="mb-16 scroll-mt-32">
                      <h2 className="mb-6 text-2xl font-semibold text-slate-900">
                        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                        {(t as any)(`categories.${category}`) || category.replace(/_/g, ' ')}
                      </h2>
                      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                        {items.map((p) => (
                          <HardwareCard key={p.id} p={p} t={t} />
                        ))}
                      </div>
                    </section>
                  );
                })}
            </>
          )}

          {/* BYO (bring-your-own) disclaimer. Important trust signal for
              SMBs that already have a printer / scanner — they don't have
              to re-buy hardware to use HummyTummy. */}
          <section className="mt-16 rounded-2xl border border-slate-200 bg-slate-50 p-8 md:p-10">
            <h2 className="text-2xl font-semibold text-slate-900">{t('byo.title')}</h2>
            <p className="mt-3 max-w-3xl text-slate-600">{t('byo.body')}</p>
            <Link
              href="/contact"
              className="mt-5 inline-flex items-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              {t('byo.cta')}
            </Link>
          </section>

          {/* GİB compliance footnote — required disclosure for ÖKC sales. */}
          <p className="mt-8 text-xs text-slate-500">{t('gibFootnote')}</p>
        </div>
      </main>
      <Footer />
    </>
  );
}

// v2.8.87 — extracted card components so the JSX inside StorePage stays
// scannable. Both call the same translation map; passing `t` as a prop
// instead of re-importing keeps the type narrowing of next-intl intact.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function HardwareCard({ p, t }: { p: HardwareProduct; t: any }) {
  const isOos = p.stockStatus === 'out_of_stock' || p.stockStatus === 'discontinued';
  const src = sourceUrl(p);
  const showGibBadge = gibCertified(p);
  const mode = saleModeOf(p);
  const partnerUrl = safePartnerUrl(p);
  const headline = headlineSpecs(p);
  const stockLabel =
    p.stockStatus === 'out_of_stock'
      ? t('outOfStock')
      : p.stockStatus === 'discontinued'
        ? t('discontinued')
        : p.stockStatus === 'preorder'
          ? t('preorder')
          : null;
  const showLowStock = p.available > 0 && p.available <= 5;
  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white transition-shadow hover:shadow-lg">
      {p.images?.[0] && <ProductImage src={p.images[0]} alt={p.name} />}
      <div className="flex flex-col grow p-5">
        <div className="mb-2 flex items-center gap-2 flex-wrap">
          <span className="text-xs uppercase tracking-wide text-slate-500">{p.brand}</span>
          {showGibBadge && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
              {t('gibCertified')}
            </span>
          )}
          {stockLabel && (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
              {stockLabel}
            </span>
          )}
          {showLowStock && (
            <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-orange-700">
              {t('detail.lowStock', { n: p.available })}
            </span>
          )}
        </div>
        <h3 className="mb-2 text-lg font-semibold text-slate-900">{p.name}</h3>
        {headline.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {headline.map((h, i) => (
              <span
                key={i}
                className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
              >
                {h}
              </span>
            ))}
          </div>
        )}
        {p.description && (
          <p className="mb-4 line-clamp-3 text-sm text-slate-600">{p.description}</p>
        )}
        <div className="mt-auto">
          <div className="mb-1 text-xl font-medium text-slate-900">
            {/* Teklifli cihazda eski liste fiyatı gösterilmez (Aralık 2026). */}
            {mode === 'QUOTE_ONLY' ? 'Fiyat teklifle' : formatPrice(p.priceCents, p.currency)}
          </div>
          <div className="mb-3 text-xs text-slate-500">
            {t('warrantyMonths', { months: p.warrantyMonths })}
          </div>
          {/* CTA branches by regulatory tier (TR law). A fiscal yazarkasa or
              bank POS must NOT show a "Satın Al" button on the public site —
              only DIRECT_SALE devices bridge to the in-app purchase flow. */}
          <div className="flex items-center justify-between gap-2">
            {mode === 'DIRECT_SALE' ? (
              <a
                href={appHref(`/admin/store?sku=${encodeURIComponent(p.sku)}`)}
                className={`flex-1 rounded-md px-3 py-2 text-center text-sm font-medium text-white transition-colors ${
                  isOos ? 'cursor-not-allowed bg-slate-300' : 'bg-slate-900 hover:bg-slate-800'
                }`}
                aria-disabled={isOos}
              >
                {t('buy')}
              </a>
            ) : mode === 'QUOTE_ONLY' ? (
              // Teklif formu panelde: talep admin@hummytummy.com'a düşer.
              <a
                href={appHref(`/admin/store/${encodeURIComponent(p.sku)}`)}
                className="flex-1 rounded-md bg-amber-600 px-3 py-2 text-center text-sm font-medium text-white hover:bg-amber-700"
              >
                Teklif iste
              </a>
            ) : mode === 'PARTNER_REDIRECT' ? (
              partnerUrl ? (
                <a
                  href={partnerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 rounded-md bg-indigo-600 px-3 py-2 text-center text-sm font-medium text-white hover:bg-indigo-700"
                >
                  Kuruluşa git
                </a>
              ) : (
                <Link
                  href="/contact"
                  className="flex-1 rounded-md bg-indigo-600 px-3 py-2 text-center text-sm font-medium text-white hover:bg-indigo-700"
                >
                  Bilgi Al
                </Link>
              )
            ) : (
              <span className="flex-1 rounded-md bg-slate-100 px-3 py-2 text-center text-sm font-medium text-slate-600">
                Önerilen ekipman
              </span>
            )}
            {src && (
              <a
                href={src}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-500 hover:bg-slate-50"
              >
                ↗
              </a>
            )}
          </div>
          {mode === 'QUOTE_ONLY' && (
            <p className="mt-2 text-[11px] leading-snug text-amber-700">
              {p.category === 'yazarkasa'
                ? 'Bu ürün doğrudan satışa kapalıdır; yetkili bayi/servis üzerinden teklif ve kurulum süreci başlatılır.'
                : 'Bu ürün teklifle satılır; doğrudan satışa kapalıdır. Talebinizi alır, güncel fiyat ve teslim süresiyle 1 iş günü içinde döneriz. Ödeme, teklifi onayladığınızda alınır.'}
            </p>
          )}
          {mode === 'PARTNER_REDIRECT' && (
            <p className="mt-2 text-[11px] leading-snug text-indigo-700">
              POS hizmeti HummyTummy tarafından değil, anlaşmalı banka/ödeme kuruluşu tarafından sağlanır.
            </p>
          )}
          {/* v2.8.87: Detaylar link to the new detail page. Uses
              next-intl's Link so locale prefix is preserved. */}
          <Link
            href={`/store/${p.sku}` as any}
            className="mt-2 block text-center text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            {t('viewDetails')} →
          </Link>
        </div>
      </div>
    </article>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ServiceCard({ p, t }: { p: HardwareProduct; t: any }) {
  const stype = serviceTypeChip(p);
  const hours = durationHours(p);
  const mode = saleModeOf(p);
  // Service cards are intentionally lighter — no manufacturer link,
  // no rental, no warranty months. The chips communicate everything
  // structural; clicking the card opens the detail page.
  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-gradient-to-br from-blue-50/50 to-white transition-shadow hover:shadow-lg">
      <div className="flex flex-col grow p-5">
        <div className="mb-3 flex items-center gap-2 flex-wrap">
          {stype && (
            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700">
              {t(`detail.${stype}`)}
            </span>
          )}
          {hours !== null && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
              {hours} saat
            </span>
          )}
        </div>
        <h3 className="mb-2 text-lg font-semibold text-slate-900">{p.name}</h3>
        {p.description && (
          <p className="mb-4 line-clamp-4 text-sm text-slate-600">{p.description}</p>
        )}
        <div className="mt-auto">
          <div className="mb-3 text-xl font-medium text-slate-900">
            {mode === 'QUOTE_ONLY' ? 'Fiyat teklifle' : formatPrice(p.priceCents, p.currency)}
          </div>
          <div className="flex items-center gap-2">
            {mode === 'DIRECT_SALE' ? (
              <a
                href={appHref(`/admin/store?sku=${encodeURIComponent(p.sku)}`)}
                className="flex-1 rounded-md bg-slate-900 px-3 py-2 text-center text-sm font-medium text-white hover:bg-slate-800"
              >
                {t('buy')}
              </a>
            ) : (
              <a
                href={appHref(`/admin/store/${encodeURIComponent(p.sku)}`)}
                className="flex-1 rounded-md bg-amber-600 px-3 py-2 text-center text-sm font-medium text-white hover:bg-amber-700"
              >
                Teklif iste
              </a>
            )}
          </div>
          {mode !== 'DIRECT_SALE' && (
            <p className="mt-2 text-[11px] leading-snug text-amber-700">
              Bu hizmet yerinde verilir ve teklifle fiyatlanır; 1 iş günü içinde fiyat ve tarih önerisiyle döneriz.
            </p>
          )}
          <Link
            href={`/store/${p.sku}` as any}
            className="mt-2 block text-center text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            {t('viewDetails')} →
          </Link>
        </div>
      </div>
    </article>
  );
}
