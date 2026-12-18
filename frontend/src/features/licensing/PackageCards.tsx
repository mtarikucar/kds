import { useTranslation } from "react-i18next";
import { Check, Sparkles } from "lucide-react";
import {
  BillingInterval,
  FounderOffer,
  formatCents,
  PricingProduct,
} from "./licensingApi";
import { cyclePriceCents } from "../../lib/monthlyPrice";

/**
 * Three paid packages — Başlangıç / Standart / Pro — the way Adisyo (Lite /
 * Standart / Pro) and most POS vendors sell. There is no free package: new
 * accounts get 14 days of Pro, then pick one of these.
 *
 * Underneath, Başlangıç is the `license_annual` product (POS, KDS, menu,
 * tables, QR, cash, basic reports, team), Standart adds the `plan_standard`
 * top-up (advanced reports, reservations, personnel, e-Fatura, priority
 * support) and Pro adds `plan_pro` on top (stock, delivery platforms, AI
 * studio, customer display, API). So the anniversary / renewal / auto-charge
 * logic stays the licence's, and package prices are always sums of live
 * catalog prices, never constants.
 *
 * The founder ("Kurucu") offer is no longer a separate card: it is Pro's
 * first year at a launch price, shown on the Pro card while it lasts.
 */
export const LICENCE_CODE = "license_annual";
export const STANDARD_CODE = "plan_standard";
export const PRO_CODE = "plan_pro";

const STARTER_ITEMS = [
  "pos",
  "kds",
  "menu",
  "tables",
  "qr",
  "cash",
  "reports",
  "team",
] as const;
const STANDARD_ITEMS = [
  "advancedReports",
  "reservations",
  "personnel",
  "efatura",
  "support",
] as const;
const PRO_ITEMS = [
  "inventory",
  "delivery",
  "aiStudio",
  "display",
  "api",
] as const;

export type PackageKey = "starter" | "standard" | "pro";

interface Props {
  products: PricingProduct[];
  interval: BillingInterval;
  /** The live founder offer, or null when it does not apply to this buyer. */
  founder: FounderOffer | null | undefined;
  /** Which package the tenant has paid for (panel only); null = none yet. */
  current?: PackageKey | null;
  /** Panel only: the tenant has not bought any package yet. */
  showTrialNote?: boolean;
  onSelect: (key: PackageKey) => void;
  /** Button labels differ between the public page and the panel. */
  ctaLabel: (key: PackageKey) => string;
}

function Feature({
  children,
  note,
}: {
  children: React.ReactNode;
  note?: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
      <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />
      <span>
        {children}
        {note && (
          <span className="block text-xs text-amber-700 dark:text-amber-400">
            {note}
          </span>
        )}
      </span>
    </li>
  );
}

const RANK: Record<PackageKey, number> = { starter: 0, standard: 1, pro: 2 };

const PackageCards = ({
  products,
  interval,
  founder,
  current,
  showTrialNote,
  onSelect,
  ctaLabel,
}: Props) => {
  const { t } = useTranslation(["licensing", "common"]);
  const byCode = new Map(products.map((p) => [p.code, p]));
  const licence = byCode.get(LICENCE_CODE);
  const standard = byCode.get(STANDARD_CODE);
  const pro = byCode.get(PRO_CODE);
  const monthly = interval === "monthly";
  const cycle = (p: PricingProduct | undefined) =>
    p ? (cyclePriceCents(p, interval) ?? p.priceCents) : 0;

  const starterCents = licence ? cycle(licence) : null;
  const standardTopUpCents = standard ? cycle(standard) : null;
  const proTopUpCents = pro ? cycle(pro) : null;
  const standardCents =
    starterCents !== null && standardTopUpCents !== null
      ? starterCents + standardTopUpCents
      : null;
  const proCents =
    standardCents !== null && proTopUpCents !== null
      ? standardCents + proTopUpCents
      : null;
  // A paying tenant only pays the top-ups above what it already owns.
  const owned = current ? RANK[current] : -1;
  const priceFor = (key: PackageKey, full: number) => {
    if (owned < 0) return full;
    let cents = 0;
    if (RANK[key] >= 1 && owned < 1) cents += standardTopUpCents ?? 0;
    if (RANK[key] >= 2 && owned < 2) cents += proTopUpCents ?? 0;
    return cents;
  };
  const upgrading = owned >= 0;

  // Founder price applies to a yearly first purchase of the whole Pro bundle.
  const founderLive =
    !!founder &&
    !monthly &&
    !upgrading &&
    founder.bundleCodes.includes(PRO_CODE) &&
    founder.remaining > 0;

  const perLabel = t(
    monthly ? "licensing:store.perMonth" : "licensing:store.perYear",
  );

  const card = (
    key: PackageKey,
    highlighted: boolean,
    body: React.ReactNode,
  ) => {
    const isCurrent = current === key;
    const below = !!current && RANK[key] < RANK[current];
    return (
      <div
        data-testid={`package-${key}`}
        className={`relative flex flex-col rounded-2xl border p-5 ${
          highlighted
            ? "border-2 border-primary-500 shadow-md dark:border-primary-400"
            : "border-gray-200 dark:border-gray-800"
        } bg-white dark:bg-gray-900`}
      >
        {body}
        <div className="flex-1" />
        <button
          type="button"
          data-testid={`package-${key}-cta`}
          disabled={isCurrent || below}
          onClick={() => onSelect(key)}
          className={`mt-5 w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-default ${
            isCurrent || below
              ? "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
              : highlighted
                ? "bg-primary-600 text-white hover:bg-primary-700"
                : "border border-gray-300 text-gray-900 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-800"
          }`}
        >
          {isCurrent
            ? t("licensing:packages.current")
            : below
              ? t("licensing:packages.included")
              : ctaLabel(key)}
        </button>
      </div>
    );
  };

  const price = (cents: number, currency?: string) => (
    // Wraps the "/yıl" suffix under the amount on narrow cards instead of
    // letting it run past the card edge.
    <div className="mt-4 flex flex-wrap items-baseline gap-x-1 text-2xl font-bold text-gray-900 xl:text-3xl dark:text-gray-100">
      <span className="whitespace-nowrap">{formatCents(cents, currency)}</span>
      <span className="whitespace-nowrap text-base font-medium text-gray-500">
        {perLabel}
      </span>
    </div>
  );

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {licence &&
        starterCents !== null &&
        card(
          "starter",
          false,
          <>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {t("licensing:packages.starter.title")}
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              {t("licensing:packages.starter.tagline")}
            </p>
            {price(starterCents, licence.currency)}
            <div className="text-xs text-gray-500">
              {t("licensing:packages.kdv")}
            </div>
            <ul className="mt-4 space-y-2">
              {STARTER_ITEMS.map((k) => (
                <Feature key={k}>
                  {t(`common:pricing.freeCore.items.${k}`)}
                </Feature>
              ))}
              <Feature>{t("licensing:packages.starter.unlimited")}</Feature>
            </ul>
          </>,
        )}

      {licence &&
        standard &&
        standardCents !== null &&
        card(
          "standard",
          false,
          <>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {t("licensing:packages.standard.title")}
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              {t("licensing:packages.standard.tagline")}
            </p>
            {price(priceFor("standard", standardCents), licence.currency)}
            <div className="text-xs text-gray-500">
              {upgrading && owned < 1
                ? t("licensing:packages.standard.upgradeLine")
                : t("licensing:packages.kdv")}
            </div>
            <ul className="mt-4 space-y-2">
              <Feature>{t("licensing:packages.standard.everythingStarter")}</Feature>
              {STANDARD_ITEMS.map((k) => (
                <Feature key={k}>
                  {t(`licensing:packages.standard.items.${k}`)}
                </Feature>
              ))}
            </ul>
          </>,
        )}

      {pro &&
        proCents !== null &&
        proTopUpCents !== null &&
        card(
          "pro",
          true,
          <>
            <span className="absolute -top-3 start-5 inline-flex items-center gap-1 rounded-full bg-primary-600 px-3 py-0.5 text-xs font-semibold text-white">
              <Sparkles size={12} />
              {founderLive
                ? t("licensing:packages.pro.founderBadge")
                : t("licensing:packages.pro.badge")}
            </span>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {t("licensing:packages.pro.title")}
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              {t("licensing:packages.pro.tagline")}
            </p>
            {founderLive && founder ? (
              <>
                {price(founder.bundleCents, pro.currency)}
                <div
                  data-testid="package-pro-founder"
                  className="text-xs text-gray-500"
                >
                  <span className="line-through">{formatCents(proCents)}</span>{" "}
                  {t("licensing:packages.pro.founderLine", {
                    count: founder.maxRedemptions,
                    date: new Date(
                      new Date(founder.validUntil).getTime() - 1,
                    ).toLocaleDateString("tr-TR", {
                      day: "numeric",
                      month: "long",
                    }),
                  })}
                </div>
              </>
            ) : upgrading ? (
              <>
                {price(priceFor("pro", proCents), pro.currency)}
                <div className="text-xs text-gray-500">
                  {t("licensing:packages.pro.upgradeLine")}
                </div>
              </>
            ) : (
              <>
                {price(proCents, pro.currency)}
                <div className="text-xs text-gray-500">
                  {t("licensing:packages.kdv")}
                </div>
              </>
            )}
            <ul className="mt-4 space-y-2">
              <Feature>{t("licensing:packages.pro.everythingStandard")}</Feature>
              {PRO_ITEMS.map((k) => (
                <Feature
                  key={k}
                  note={
                    k === "delivery"
                      ? t("licensing:packages.pro.deliveryNote")
                      : undefined
                  }
                >
                  {t(`licensing:packages.pro.items.${k}`)}
                </Feature>
              ))}
            </ul>
            {founderLive && founder && (
              <p className="mt-3 text-xs text-gray-500">
                {founder.renewalBundleCents
                  ? t("licensing:packages.pro.founderRenewal", {
                      amount: formatCents(founder.renewalBundleCents),
                    })
                  : null}{" "}
                {t("licensing:packages.pro.founderRemaining", {
                  count: founder.remaining,
                })}
              </p>
            )}
            {(showTrialNote ?? !current) && (
              <p className="mt-3 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {t("licensing:packages.pro.trial")}
              </p>
            )}
          </>,
        )}
    </div>
  );
};

export default PackageCards;
