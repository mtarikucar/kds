import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { formatCents, useCatalogPricing, useFounderOffer } from "../../features/licensing/licensingApi";
import { LICENCE_CODE, PRO_CODE, STANDARD_CODE } from "../../features/licensing/PackageCards";
import { display } from "../theme";

/**
 * The three packages at a glance. Prices come from the live catalogue, the
 * rows checkout charges; when it cannot be reached the cards stand without a
 * price rather than with a wrong one.
 */
const PACKAGES = [
  {
    name: "Başlangıç",
    codes: [LICENCE_CODE],
    lead: "Salonu çalıştıran her şey",
    items: ["Adisyon ve kasa", "Mutfak ekranı", "QR menü", "3D masa planı"],
    look: "bg-[#ffe3c8] text-[#2c1226]",
  },
  {
    name: "Standart",
    codes: [LICENCE_CODE, STANDARD_CODE],
    lead: "Ekibi ve rakamları büyüyenlere",
    items: ["Başlangıç’taki her şey", "Gelişmiş raporlar", "Rezervasyon", "Personel ve e-Fatura bağlantısı"],
    look: "bg-[#0c5458] text-white",
  },
  {
    name: "Pro",
    codes: [LICENCE_CODE, STANDARD_CODE, PRO_CODE],
    lead: "14 günlük denemede açık olan paket",
    items: ["Standart’taki her şey", "Stok takibi", "Paket servis platformları (ön kayıt)", "Yapay zekâ menü stüdyosu"],
    look: "bg-[#2c1226] text-white",
  },
];

const short = (cents: number, currency = "TRY") =>
  formatCents(cents, currency).replace(/[.,]00$/, "");

/** `validUntil` is exclusive, so the last day is the instant before it. */
const lastDay = (validUntil: string) =>
  new Date(new Date(validUntil).getTime() - 1).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Istanbul",
  });

export default function Packages() {
  const { data: products } = useCatalogPricing();
  // Null once the offer is over or full; the card then shows the list price.
  const { data: founder } = useFounderOffer();
  const priceOf = (codes: string[]) => {
    const rows = codes.map((c) => products?.find((p) => p.code === c));
    if (rows.some((r) => !r)) return null;
    const total = rows.reduce((sum, r) => sum + r!.priceCents, 0);
    return short(total, rows[0]!.currency);
  };
  return (
    <div className="mt-10 grid gap-4 lg:grid-cols-3">
      {PACKAGES.map((p) => {
        const price = priceOf(p.codes);
        const offer =
          price && founder && founder.remaining > 0 && p.codes.includes(PRO_CODE) ? founder : null;
        return (
          <article key={p.name} className={`flex flex-col rounded-3xl p-7 ${p.look}`}>
            <h3 style={display} className="text-3xl font-bold">
              {p.name}
            </h3>
            <p className="mt-1">{p.lead}</p>
            {price && (
              <p className="mt-6">
                <span style={display} className="text-5xl font-extrabold tabular-nums tracking-tight">
                  {offer ? short(offer.bundleCents) : price}
                </span>{" "}
                / {offer ? "ilk yıl" : "yıl"}
              </p>
            )}
            {offer && (
              <p data-testid="home-founder" className="mt-2">
                <s>{price}</s> Kurucu fiyatı, KURUCU koduyla: ilk {offer.maxRedemptions} işletmeye,{" "}
                {lastDay(offer.validUntil)} gününe kadar, yıllık ödemede.
                {offer.renewalBundleCents ? ` İkinci yıl ${short(offer.renewalBundleCents)}.` : ""}
              </p>
            )}
            <ul className="mt-6 space-y-2.5">
              {p.items.map((i) => (
                <li key={i} className="flex gap-2.5">
                  <Check className="mt-0.5 h-5 w-5 shrink-0" /> {i}
                </li>
              ))}
            </ul>
          </article>
        );
      })}
      <p className="lg:col-span-3">
        KDV dahil. Aylık ödeme ve ekler için{" "}
        <Link to="/fiyatlandirma" className="font-semibold underline decoration-2 underline-offset-4">
          bütün fiyatlar
        </Link>
        . Paketi 14 günlük deneme sürerken ya da bitince seçersiniz.
      </p>
    </div>
  );
}
