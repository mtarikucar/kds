'use client';

import { useState } from 'react';
import { appHref } from '@/lib/urls';
import { Container } from '@/components/ui/Container';
import { Check, ArrowRight, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useScrollReveal } from '@/hooks/useScrollReveal';
import { type CatalogProduct } from '@/lib/api';
import { type BillingInterval, cyclePriceCents } from '@/lib/monthlyPrice';

interface PricingProps {
  products?: CatalogProduct[];
}

/**
 * Public pricing — the à-la-carte catalog, read from the same endpoint
 * checkout prices from.
 *
 * This section used to render three tiers (Başlangıç ₺499/ay, Profesyonel
 * ₺1.299/ay, Kurumsal ₺2.999/ay) out of static translations, with the API only
 * overlaying a discount badge. When packages were removed in v3.3.0 the API
 * side went empty but the static side kept rendering, so the public homepage
 * went on advertising monthly plans that could no longer be bought at prices
 * that no longer existed.
 *
 * Now the numbers come from the catalog. If the API is unreachable at build
 * time the section renders the trial offer plus a contact CTA rather than a
 * remembered price — a missing price is recoverable, a wrong one is not.
 */
const KIND_ORDER = ['license', 'module', 'integration', 'capacity', 'credit'] as const;
const STANDARD_CODE = 'plan_standard';
const PRO_CODE = 'plan_pro';

function formatTry(cents: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export default function Pricing({ products }: PricingProps) {
  const t = useTranslations('pricing');
  const sectionRef = useScrollReveal<HTMLElement>();

  // Başlangıç / Standart / Pro (18 Dec model, no free package). Başlangıç is
  // the licence product, Standart adds the `plan_standard` top-up and Pro adds
  // `plan_pro` on top, so every price still comes from the catalog.
  const licence = products?.find((p) => p.kind === 'license');
  const standard = products?.find((p) => p.code === STANDARD_CODE);
  const pro = products?.find((p) => p.code === PRO_CODE);
  const paid = (products ?? []).filter(
    (p) => p.kind !== 'license' && p.code !== PRO_CODE && p.code !== STANDARD_CODE,
  );

  const grouped = KIND_ORDER.filter((k) => k !== 'license')
    .map((kind) => ({ kind, items: paid.filter((p) => p.kind === kind) }))
    .filter((g) => g.items.length > 0);

  const trialFeatures = t.raw('trial.features') as string[];

  // Annual products can also be paid monthly (yearly / 12 × 1.2, rounded to
  // 10 TL — the same helper checkout prices from, mirrored).
  const [interval, setBillingInterval] = useState<BillingInterval>('annual');
  const monthly = interval === 'monthly';
  const priceOf = (p: CatalogProduct) => cyclePriceCents(p, interval) ?? p.priceCents;
  const per = (p: CatalogProduct) =>
    p.billing === 'annual' ? (monthly ? t('perMonth') : t('perYear')) : t('oneTime');

  return (
    <section ref={sectionRef} id="pricing" className="section-padding relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-b from-slate-50 via-white to-slate-50" />

      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div
          className="gradient-orb"
          style={{
            top: '-80px',
            right: '25%',
            width: '400px',
            height: '400px',
            background: 'radial-gradient(circle, rgba(249, 115, 22, 0.08) 0%, transparent 70%)',
            filter: 'blur(100px)',
          }}
        />
        <div
          className="gradient-orb"
          style={{
            bottom: '80px',
            left: '25%',
            width: '350px',
            height: '350px',
            background: 'radial-gradient(circle, rgba(107, 33, 168, 0.06) 0%, transparent 70%)',
            filter: 'blur(80px)',
          }}
        />
      </div>

      <Container className="relative">
        <div data-animate="slide-up" className="text-center max-w-3xl mx-auto mb-16">
          <span className="inline-block text-sm font-semibold text-orange-500 mb-4 uppercase tracking-wider">
            {t('badge')}
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-slate-900 tracking-tight mb-4">
            {t('title')}
          </h2>
          <p className="text-lg text-slate-600">{t('subtitle')}</p>
        </div>

        {/* The trial comes first because it is the offer: every Pro feature
            for 14 days with no card, then the package that fits. */}
        <div
          data-animate="slide-up"
          className="max-w-6xl mx-auto mb-8 rounded-3xl border-2 border-green-500 bg-white p-8 shadow-xl shadow-green-500/10"
        >
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-green-500/10 px-3 py-1 text-sm font-semibold text-green-700">
                <Sparkles className="h-4 w-4" />
                {t('trial.badge')}
              </div>
              <h3 className="text-2xl font-bold text-slate-900">{t('trial.name')}</h3>
              <p className="mt-1 text-slate-600">{t('trial.description')}</p>
            </div>
            <a
              href={appHref('/register')}
              className="hover-lift inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-green-500 to-emerald-500 px-6 py-3.5 font-semibold text-white shadow-lg shadow-green-500/25"
            >
              {t('trial.cta')}
              <ArrowRight className="h-4 w-4" />
            </a>
          </div>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {trialFeatures.map((feature) => (
              <li key={feature} className="flex items-center gap-2 text-sm">
                <Check className="h-5 w-5 flex-shrink-0 text-green-500" />
                <span className="text-slate-600">{feature}</span>
              </li>
            ))}
          </ul>
        </div>

        {(products?.length ?? 0) > 0 && (
          <div data-animate="slide-up" className="mx-auto mb-8 flex max-w-6xl flex-col items-center gap-2 text-center">
            <div
              role="radiogroup"
              aria-label={t('interval.label')}
              className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm"
            >
              {(['annual', 'monthly'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={interval === value}
                  onClick={() => setBillingInterval(value)}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                    interval === value
                      ? 'bg-orange-500 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t(`interval.${value}`)}
                  {value === 'annual' && (
                    <span
                      className={`ml-1.5 text-xs ${interval === value ? 'text-white/90' : 'text-green-600'}`}
                    >
                      {t('interval.savingGeneric')}
                    </span>
                  )}
                </button>
              ))}
            </div>
            {monthly && <p className="max-w-2xl text-sm text-slate-500">{t('monthlyNote')}</p>}
          </div>
        )}

        {/* Başlangıç, Standart and Pro, side by side. */}
        {licence && (
          <div data-animate="slide-up" className="mx-auto mb-12 grid max-w-6xl gap-6 md:grid-cols-3">
            <div className="flex flex-col rounded-3xl border border-slate-200 bg-white p-8 shadow-xl shadow-slate-200/50">
              <h3 className="text-2xl font-bold text-slate-900">{t('starter.name')}</h3>
              <p className="mt-1 text-sm text-slate-500">{t('starter.tagline')}</p>
              <div className="mt-4">
                <span className="text-4xl font-bold text-slate-900">
                  {formatTry(priceOf(licence))}
                </span>
                <span className="text-slate-500">{per(licence)}</span>
              </div>
              <ul className="mt-6 flex-1 space-y-3">
                {(t.raw('starter.features') as string[]).map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm">
                    <Check className="mt-0.5 h-5 w-5 flex-shrink-0 text-green-500" />
                    <span className="text-slate-600">{f}</span>
                  </li>
                ))}
              </ul>
              <a
                href={appHref('/register')}
                className="mt-8 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-6 py-3 font-semibold text-slate-900 hover:bg-slate-50"
              >
                {t('starter.cta')}
              </a>
            </div>
            {standard && (
              <div className="flex flex-col rounded-3xl border border-slate-200 bg-white p-8 shadow-xl shadow-slate-200/50">
                <h3 className="text-2xl font-bold text-slate-900">{t('standard.name')}</h3>
                <p className="mt-1 text-sm text-slate-500">{t('standard.tagline')}</p>
                <div className="mt-4">
                  <span className="text-4xl font-bold text-slate-900">
                    {formatTry(priceOf(licence) + priceOf(standard))}
                  </span>
                  <span className="text-slate-500">{per(licence)}</span>
                </div>
                <ul className="mt-6 flex-1 space-y-3">
                  {(t.raw('standard.features') as string[]).map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm">
                      <Check className="mt-0.5 h-5 w-5 flex-shrink-0 text-green-500" />
                      <span className="text-slate-600">{f}</span>
                    </li>
                  ))}
                </ul>
                <a
                  href={appHref('/register')}
                  className="mt-8 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-6 py-3 font-semibold text-slate-900 hover:bg-slate-50"
                >
                  {t('standard.cta')}
                </a>
              </div>
            )}
            {standard && pro && (
              <div className="relative flex flex-col rounded-3xl border-2 border-orange-500 bg-white p-8 shadow-xl shadow-orange-500/10">
                <span className="absolute -top-3 left-8 inline-flex items-center gap-1 rounded-full bg-orange-500 px-3 py-1 text-xs font-semibold text-white">
                  <Sparkles className="h-3.5 w-3.5" />
                  {t('pro.badge')}
                </span>
                <h3 className="text-2xl font-bold text-slate-900">{t('pro.name')}</h3>
                <p className="mt-1 text-sm text-slate-500">{t('pro.tagline')}</p>
                <div className="mt-4">
                  <span className="text-4xl font-bold text-orange-500">
                    {formatTry(priceOf(licence) + priceOf(standard) + priceOf(pro))}
                  </span>
                  <span className="text-slate-500">{per(licence)}</span>
                </div>
                <ul className="mt-6 flex-1 space-y-3">
                  {(t.raw('pro.features') as string[]).map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm">
                      <Check className="mt-0.5 h-5 w-5 flex-shrink-0 text-green-500" />
                      <span className="text-slate-600">{f}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-xs text-amber-700">{t('pro.deliveryNote')}</p>
                <a
                  href={appHref('/register')}
                  className="hover-lift mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-6 py-3 font-semibold text-white shadow-lg shadow-orange-500/25"
                >
                  {t('pro.cta')}
                  <ArrowRight className="h-4 w-4" />
                </a>
              </div>
            )}
          </div>
        )}

        {/* Everything else, priced per product. */}
        {grouped.length > 0 ? (
          <div className="max-w-6xl mx-auto space-y-8">
            {grouped.map((group) => (
              <div key={group.kind} data-animate="slide-up">
                <h3 className="mb-4 text-lg font-semibold text-slate-900">
                  {t(`kind.${group.kind}`)}
                </h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {group.items.map((product) => (
                    <div
                      key={product.code}
                      className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-lg shadow-slate-200/40"
                    >
                      <h4 className="font-semibold text-slate-900">
                        {product.name}
                        {product.preorder && (
                          <span className="ms-2 inline-block rounded bg-amber-50 px-1.5 py-0.5 align-middle text-xs font-medium text-amber-700">
                            {t('preorder')}
                          </span>
                        )}
                      </h4>
                      {product.description && (
                        <p className="mt-1 flex-1 text-sm text-slate-500">
                          {product.description}
                        </p>
                      )}
                      <div className="mt-4">
                        <span className="text-2xl font-bold text-slate-900">
                          {formatTry(priceOf(product))}
                        </span>
                        <span className="text-sm text-slate-500">{per(product)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mx-auto max-w-xl text-center text-slate-500">
            {t('catalogUnavailable')}
          </p>
        )}

        <p
          data-animate="fade"
          style={{ '--delay': '0.6s' } as React.CSSProperties}
          className="text-center text-sm text-slate-500 mt-12"
        >
          {t('prorationNote')}
        </p>
      </Container>
    </section>
  );
}
