import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import MarketingLayout from '../../marketing/MarketingLayout';
import Faq from '../../marketing/components/Faq';
import { FAQ } from '../../marketing/data/faq';
import { usePageTitle } from '../../marketing/usePageTitle';
import {
  formatCents,
  PricingProduct,
  useCatalogPricing,
  useFounderOffer,
} from '../../features/licensing/licensingApi';
import PackageCards, {
  PRO_CODE,
  STANDARD_CODE,
} from '../../features/licensing/PackageCards';
import {
  BillingInterval,
  cyclePriceCents,
  yearlySavingCents,
} from '../../lib/monthlyPrice';

/**
 * Public price list, rendered from the LIVE catalog.
 *
 * It used to render a hardcoded three-tier table in `marketing/data/plans.ts`.
 * That file was a second source of pricing truth: an operator changing a price
 * in the superadmin panel left the public site advertising an amount checkout
 * would not honour. Reading `/v1/catalog/pricing` — the same rows checkout
 * prices from — makes that impossible.
 */

/** The licence is a package card; these are listed below the cards. */
const ADDON_KINDS = ['module', 'integration', 'capacity'] as const;
const EXTRA_KINDS = ['credit', 'service'] as const;

function ProductRow({
  product,
  interval,
}: {
  product: PricingProduct;
  interval: BillingInterval;
}) {
  const { t } = useTranslation('licensing');
  const monthly = interval === 'monthly' && product.billing === 'annual';
  const saving = yearlySavingCents(product);
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-gray-100 py-3 last:border-0">
      <div>
        <div className="font-medium text-gray-900">
          {product.name}
          {product.preorder && (
            <span className="ms-2 inline-block rounded bg-amber-50 px-1.5 py-0.5 align-middle text-xs font-medium text-amber-700">
              {t('store.preorder.badge')}
            </span>
          )}
        </div>
        {product.description && (
          <div className="text-sm text-gray-600">
            {product.description}
          </div>
        )}
      </div>
      <div className="shrink-0 text-right">
        <div className="font-semibold text-gray-900">
          {formatCents(
            cyclePriceCents(product, interval) ?? product.priceCents,
            product.currency,
          )}
        </div>
        <div className="text-xs text-gray-500">
          {product.billing === 'annual'
            ? t(monthly ? 'store.perMonth' : 'store.perYear')
            : t('store.oneTime')}
        </div>
        {product.billing === 'annual' && interval === 'annual' && saving > 0 && (
          <div className="text-xs text-emerald-700">
            {t('store.interval.saving', { amount: formatCents(saving, product.currency) })}
          </div>
        )}
      </div>
    </div>
  );
}

const PACKAGE_QUESTIONS = FAQ.filter((f) =>
  ['Ücretsiz deneme var mı, sonra ne olur?', 'Paketler nasıl fiyatlanıyor ve nasıl yenileniyor?', 'e-Fatura kesebiliyor muyum?'].includes(f.q),
);

const PricingPage = () => {
  const { t, i18n } = useTranslation(['pricing', 'licensing', 'common']);
  usePageTitle();
  const { data: products, isLoading } = useCatalogPricing();
  const { data: founder } = useFounderOffer();
  const navigate = useNavigate();
  const [interval, setBillingInterval] = useState<BillingInterval>('annual');

  const { addons, soon, extras } = useMemo(() => {
    const list = products ?? [];
    return {
      addons: list.filter(
        (p) =>
          (ADDON_KINDS as readonly string[]).includes(p.kind) &&
          !p.preorder &&
          p.code !== PRO_CODE &&
          p.code !== STANDARD_CODE,
      ),
      soon: list.filter((p) => p.kind !== 'license' && p.preorder),
      extras: list.filter(
        (p) => (EXTRA_KINDS as readonly string[]).includes(p.kind) && !p.preorder,
      ),
    };
  }, [products]);

  return (
    <MarketingLayout>
      <div className="mx-auto max-w-5xl px-4 py-12">
        <header className="text-center">
          <h1 className="text-3xl font-bold text-gray-900">
            {t('common:pricing.title')}
          </h1>
          <p className="mt-3 text-gray-600">
            {t('common:pricing.subtitle')}
          </p>
        </header>

        {isLoading ? (
          <p className="mt-10 text-center text-sm text-gray-500">
            {t('common:loading')}
          </p>
        ) : (
          <div className="mt-10 space-y-8">
            <div className="flex flex-col items-center gap-2 text-center">
              <div
                role="radiogroup"
                aria-label={t('licensing:store.interval.label')}
                className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5"
              >
                {(['annual', 'monthly'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={interval === value}
                    onClick={() => setBillingInterval(value)}
                    className={`rounded-md px-4 py-1.5 text-sm font-medium ${
                      interval === value
                        ? 'bg-white text-gray-900 shadow-sm'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    {t(`licensing:store.interval.${value}`)}
                    {value === 'annual' && (
                      <span className="ml-1.5 text-xs text-emerald-700">
                        {t('licensing:store.interval.savingGeneric')}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {interval === 'monthly' && (
                <p className="max-w-xl text-xs text-gray-600">
                  {t('licensing:store.interval.monthlyNote')}
                </p>
              )}
            </div>
            {/* Başlangıç / Standart / Pro, the way Adisyo (Lite / Standart / Pro)
                leads; add-ons such as SMS or Caller ID come after. */}
            <PackageCards
              products={products ?? []}
              interval={interval}
              founder={founder}
              onSelect={() => navigate('/register')}
              ctaLabel={(key) => t(`licensing:packages.publicCta.${key}`)}
            />

            {addons.length > 0 && (
              <section className="rounded-2xl border border-gray-200 p-6">
                <h2 className="text-lg font-semibold text-gray-900">
                  {t('licensing:store.addonsTitle')}
                </h2>
                <p className="mb-2 text-sm text-gray-600">
                  {t('common:pricing.licenceNote')}
                </p>
                <div>
                  {addons.map((p) => (
                    <ProductRow key={p.code} product={p} interval={interval} />
                  ))}
                </div>
              </section>
            )}

            {soon.length > 0 && (
              <section className="rounded-2xl border border-gray-200 p-6">
                <h2 className="text-lg font-semibold text-gray-900">
                  {t('licensing:store.soonTitle')}
                </h2>
                <p className="mb-2 text-sm text-gray-600">
                  {t('licensing:store.soonHint')}
                </p>
                <div>
                  {soon.map((p) => (
                    <ProductRow key={p.code} product={p} interval={interval} />
                  ))}
                </div>
              </section>
            )}

            {extras.length > 0 && (
              <details className="rounded-2xl border border-gray-200 p-6">
                <summary className="cursor-pointer text-lg font-semibold text-gray-900">
                  {t('licensing:store.extrasTitle')}
                </summary>
                <div className="mt-2">
                  {extras.map((p) => (
                    <ProductRow key={p.code} product={p} interval={interval} />
                  ))}
                </div>
              </details>
            )}
          </div>
        )}

        <div className="mt-10 text-center">
          <Link
            to="/register"
            className="inline-flex rounded-xl bg-blue-600 px-6 py-3 font-medium text-white hover:bg-blue-700"
          >
            {t('common:pricing.cta')}
          </Link>
          <p className="mt-2 text-xs text-gray-500">{t('common:pricing.kdvNote')}</p>
        </div>

        {/* The questions are written in Turkish only. */}
        {i18n.language?.startsWith('tr') && (
          <section className="mt-14">
            <h2 className="text-2xl font-bold text-gray-900">Paketler hakkında sorular</h2>
            <Faq items={PACKAGE_QUESTIONS} />
          </section>
        )}
      </div>
    </MarketingLayout>
  );
};

export default PricingPage;
