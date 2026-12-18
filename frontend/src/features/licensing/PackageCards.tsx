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
 * Three package cards — Ücretsiz / Lisans / Kurucu Paket — shown above the
 * à-la-carte list, both in the panel store and on the public price list.
 *
 * Competitors (Adisyo: Lite / Standart / Pro; Menulux: packages + "teklif al")
 * lead with a handful of packages and push single modules below them. Our
 * catalog is à-la-carte underneath, so these cards are a presentation of
 * existing products, not new SKUs: "Lisans" is `license_annual`, "Kurucu" is
 * the founder coupon's bundle. Prices come from the live catalog and from
 * /v1/catalog/founder-offer, never from constants here.
 */
export const LICENCE_CODE = "license_annual";
const FREE_ITEMS = [
  "pos",
  "kds",
  "menu",
  "tables",
  "qr",
  "cash",
  "reports",
  "team",
] as const;

export type PackageKey = "free" | "licence" | "founder";

interface Props {
  products: PricingProduct[];
  interval: BillingInterval;
  founder: FounderOffer | null | undefined;
  /** Which package the tenant is on now (panel only). */
  current?: PackageKey | null;
  /** Panel: the founder card cannot be bought (licence already running, monthly locked…). */
  founderDisabled?: boolean;
  onSelect: (key: PackageKey) => void;
  /** Button labels differ between the public page and the panel. */
  ctaLabel: (key: PackageKey) => string;
}

function Feature({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
      <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />
      <span>{children}</span>
    </li>
  );
}

const PackageCards = ({
  products,
  interval,
  founder,
  current,
  founderDisabled,
  onSelect,
  ctaLabel,
}: Props) => {
  const { t } = useTranslation(["licensing", "common"]);
  const byCode = new Map(products.map((p) => [p.code, p]));
  const licence = byCode.get(LICENCE_CODE);
  const monthly = interval === "monthly";
  const licenceCents = licence
    ? (cyclePriceCents(licence, interval) ?? licence.priceCents)
    : null;

  // The founder bundle's list value: the yearly list price of its parts.
  const founderList = founder
    ? founder.bundleCodes.reduce(
        (sum, c) => sum + (byCode.get(c)?.priceCents ?? 0),
        0,
      )
    : 0;
  const founderExtras = founder
    ? Object.entries(founder.extras)
        .map(([code, cents]) => ({ product: byCode.get(code), cents }))
        .filter(
          (e): e is { product: PricingProduct; cents: number } => !!e.product,
        )
    : [];
  const showFounder = !!founder && founderList > 0;

  const card = (
    key: PackageKey,
    highlighted: boolean,
    body: React.ReactNode,
  ) => {
    const isCurrent = current === key;
    const disabled = isCurrent || (key === "founder" && founderDisabled);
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
        <button
          type="button"
          data-testid={`package-${key}-cta`}
          disabled={disabled}
          onClick={() => onSelect(key)}
          className={`mt-5 w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-default ${
            isCurrent
              ? "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
              : highlighted
                ? "bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50"
                : "border border-gray-300 text-gray-900 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-800"
          }`}
        >
          {isCurrent ? t("licensing:packages.current") : ctaLabel(key)}
        </button>
      </div>
    );
  };

  return (
    <div
      className={`grid gap-4 ${showFounder ? "md:grid-cols-3" : "md:grid-cols-2"}`}
    >
      {card(
        "free",
        false,
        <>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            {t("licensing:packages.free.title")}
          </h3>
          <p className="mt-1 text-sm text-gray-500">
            {t("licensing:packages.free.tagline")}
          </p>
          <div className="mt-4 text-3xl font-bold text-gray-900 dark:text-gray-100">
            {formatCents(0)}
          </div>
          <div className="text-xs text-gray-500">
            {t("licensing:packages.free.forever")}
          </div>
          <ul className="mt-4 space-y-2">
            {FREE_ITEMS.map((k) => (
              <Feature key={k}>
                {t(`common:pricing.freeCore.items.${k}`)}
              </Feature>
            ))}
            <Feature>{t("licensing:packages.free.unlimited")}</Feature>
          </ul>
        </>,
      )}

      {licence &&
        licenceCents !== null &&
        card(
          "licence",
          !showFounder,
          <>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {t("licensing:packages.licence.title")}
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              {t("licensing:packages.licence.tagline")}
            </p>
            <div className="mt-4 text-3xl font-bold text-gray-900 dark:text-gray-100">
              {formatCents(licenceCents, licence.currency)}
              <span className="ms-1 text-base font-medium text-gray-500">
                {t(
                  monthly
                    ? "licensing:store.perMonth"
                    : "licensing:store.perYear",
                )}
              </span>
            </div>
            <div className="text-xs text-gray-500">
              {t("licensing:packages.kdv")}
            </div>
            <ul className="mt-4 space-y-2">
              <Feature>
                {t("licensing:packages.licence.everythingFree")}
              </Feature>
              <Feature>{t("licensing:packages.licence.support")}</Feature>
              <Feature>{t("licensing:packages.licence.efatura")}</Feature>
              <Feature>{t("licensing:packages.licence.updates")}</Feature>
              <Feature>{t("licensing:packages.licence.unlocks")}</Feature>
            </ul>
          </>,
        )}

      {showFounder &&
        founder &&
        card(
          "founder",
          true,
          <>
            <span className="absolute -top-3 start-5 inline-flex items-center gap-1 rounded-full bg-primary-600 px-3 py-0.5 text-xs font-semibold text-white">
              <Sparkles size={12} />
              {t("licensing:packages.founder.badge")}
            </span>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {t("licensing:packages.founder.title")}
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              {t("licensing:packages.founder.tagline", {
                count: founder.maxRedemptions,
                date: new Date(
                  new Date(founder.validUntil).getTime() - 1,
                ).toLocaleDateString("tr-TR", {
                  day: "numeric",
                  month: "long",
                }),
              })}
            </p>
            <div className="mt-4 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-gray-900 dark:text-gray-100">
                {formatCents(founder.bundleCents)}
              </span>
              <span className="text-base font-medium text-gray-500">
                {t("licensing:store.perYear")}
              </span>
            </div>
            <div className="text-xs text-gray-500">
              <span className="line-through">{formatCents(founderList)}</span>{" "}
              {t("licensing:packages.founder.yearlyOnly")}
            </div>
            <ul className="mt-4 space-y-2">
              <Feature>{t("licensing:packages.founder.licence")}</Feature>
              {founder.bundleCodes
                .filter((c) => c !== LICENCE_CODE)
                .map((c) => (
                  <Feature key={c}>
                    {byCode.get(c)?.name ?? c}
                    {byCode.get(c)?.preorder && (
                      <span className="block text-xs text-amber-700 dark:text-amber-400">
                        {t("licensing:packages.founder.preorderPart")}
                      </span>
                    )}
                  </Feature>
                ))}
              {founderExtras.map((e) => (
                <Feature key={e.product.code}>
                  {t("licensing:packages.founder.extra", {
                    name: e.product.name,
                    price: formatCents(e.cents),
                    list: formatCents(e.product.priceCents),
                  })}
                </Feature>
              ))}
            </ul>
            <p className="mt-3 text-xs text-gray-500">
              {founder.renewalBundleCents
                ? t("licensing:packages.founder.renewal", {
                    amount: formatCents(founder.renewalBundleCents),
                  })
                : null}{" "}
              {t("licensing:packages.founder.remaining", {
                count: founder.remaining,
              })}
            </p>
            {founderDisabled && monthly && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                {t("licensing:store.coupon.coupon_yearly_only")}
              </p>
            )}
          </>,
        )}
    </div>
  );
};

export default PackageCards;
