import { Suspense, lazy, useEffect } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowRight, Phone } from "lucide-react";
import { useInView } from "react-intersection-observer";
import { useAuthStore } from "../store/authStore";
import { display } from "../marketing/theme";
import MarketingLayout from "../marketing/MarketingLayout";
import IntegrationChips from "../marketing/components/IntegrationChips";
import Faq from "../marketing/components/Faq";
import CallbackForm from "../marketing/components/CallbackForm";
import DayStory from "../marketing/home/DayStory";
import Packages from "../marketing/home/Packages";
import { FAQ } from "../marketing/data/faq";
import eveningStill from "../marketing/scene/stills/evening.webp";

const VenueBuilder = lazy(() => import("../marketing/home/VenueBuilder"));

/**
 * Public homepage at `/`, rebuilt 2026-12-22 around one claim: you can run
 * your place like a game. Every rival shows a picture of a till; here the
 * visitor runs a small restaurant (DayStory), then draws their own with the
 * product's real quick setup (VenueBuilder).
 *
 * Honesty rules still apply: no invented customer counts, sample data is
 * called sample data, prices come from the live catalogue, and integrations
 * waiting for approval are labelled as pre-registration.
 */
const wrap = "mx-auto w-full max-w-[82rem] px-5 lg:px-10";
const heading = "text-[clamp(2.1rem,5vw,4rem)] font-extrabold leading-none tracking-[-0.02em]";

export default function LandingPage() {
  const isAuthenticated = useAuthStore((s) => !!s.accessToken);
  const { ref: builderRef, inView: builderNear } = useInView({ triggerOnce: true, rootMargin: "600px 0px" });

  useEffect(() => {
    document.title = "HummyTummy — Adisyon, Mutfak Ekranı ve QR Menü · 14 Gün Ücretsiz";
  }, []);

  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  return (
    <MarketingLayout>
      <DayStory />

      <section ref={builderRef} className="bg-[#0c5458] py-16 text-white sm:py-24">
        <div className={wrap}>
          <h2 style={display} className={heading}>
            Şimdi sizin mekanınızı kuralım
          </h2>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed">
            Hesabınızdaki hızlı kurulum da böyle çalışır: türü, masa sayısını ve katları söylersiniz, planı biz
            çizeriz. Sonra masaları sürükleyip yerine koyarsınız.
          </p>
          <div className="min-h-[34rem]">
            {builderNear && (
              <Suspense fallback={null}>
                <VenueBuilder />
              </Suspense>
            )}
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-24">
        <div className={wrap}>
          <h2 style={display} className={heading}>
            Üç paket, tek sistem
          </h2>
          <Packages />
        </div>
      </section>

      <section className="bg-[#ffd9bd] py-16 sm:py-24">
        <div className={`${wrap} grid items-center gap-10 lg:grid-cols-2 lg:gap-16`}>
          <div>
            <h2 style={display} className={heading}>
              Kurulumu birlikte yapalım
            </h2>
            <p className="mt-4 max-w-lg text-lg leading-relaxed">
              Menünüzü girmek, masaları ve mutfak ekranını hazırlamak için telefonda yanınızdayız. Ücret almıyoruz.
            </p>
            <a
              href="tel:+908508407303"
              style={display}
              className="mt-6 inline-flex min-h-[44px] items-center gap-3 text-3xl font-bold hover:underline"
            >
              <Phone className="h-7 w-7" /> 0850 840 73 03
            </a>
          </div>
          <CallbackForm />
        </div>
      </section>

      <section className="py-16 sm:py-24">
        <div className={`${wrap} grid gap-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16`}>
          <div>
            <h2 style={display} className="text-4xl font-bold tracking-tight">
              Paket servis ve fatura
            </h2>
            <IntegrationChips />
          </div>
          <div>
            <h2 style={display} className="text-4xl font-bold tracking-tight">
              Sıkça sorulan sorular
            </h2>
            <Faq items={FAQ} />
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#260e2c] text-white">
        <img
          src={eveningStill}
          alt=""
          loading="lazy"
          className="absolute bottom-0 right-0 h-[19rem] w-full object-cover lg:h-full lg:w-[74%] lg:object-contain lg:object-right"
        />
        <div className={`${wrap} relative flex min-h-[40rem] flex-col items-start pt-16 lg:min-h-[38rem] lg:justify-center lg:py-16`}>
          <h2 style={display} className={`${heading} max-w-md`}>
            Bu akşam servise hazır olun
          </h2>
          <p className="mt-4 max-w-sm text-lg leading-relaxed">
            14 gün bütün özellikler açık. Kredi kartı istemiyoruz, deneme bitince verileriniz silinmez.
          </p>
          <Link
            to="/register"
            className="mt-8 inline-flex min-h-[56px] items-center gap-2 rounded-2xl bg-[#ffd23f] px-8 text-lg font-semibold text-[#2c1226] transition hover:bg-white"
          >
            Hesabımı aç <ArrowRight className="h-5 w-5" />
          </Link>
        </div>
      </section>
    </MarketingLayout>
  );
}
