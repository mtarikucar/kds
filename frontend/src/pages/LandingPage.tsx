import { useEffect } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  ChefHat,
  ClipboardList,
  Phone,
  PlayCircle,
  QrCode,
  Store,
  Upload,
  UserPlus,
  Utensils,
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { display } from "../marketing/theme";
import MarketingLayout from "../marketing/MarketingLayout";
import Section from "../marketing/components/Section";
import IntegrationChips from "../marketing/components/IntegrationChips";
import Faq from "../marketing/components/Faq";
import CtaBand from "../marketing/components/CtaBand";
import CallbackForm from "../marketing/components/CallbackForm";
import {
  HeroMock,
  KdsMock,
  PosMock,
  QrPhoneMock,
  TablesMock,
} from "../marketing/components/ProductMocks";
import { FAQ } from "../marketing/data/faq";

/**
 * Public homepage at `/`, rebuilt 2026-12-18 around one job: a restaurant
 * owner should understand in five seconds what this is, that it is free to
 * try for 14 days, and what to click next (open an account, or try the demo without
 * one). Product visuals are HTML mocks (ProductMocks) instead of mixed
 * 3D/photo/screenshot imagery; copy speaks the owner's language, not ours.
 * Honesty rules from the landing spec still apply: no invented customer
 * counts, no logos of customers we don't have, integrations labelled as
 * pre-registration while approvals are pending.
 */

const STEPS = [
  {
    icon: UserPlus,
    title: "14 gün ücretsiz deneyin",
    desc: "İşletme adı, telefon, e-posta. Kredi kartı istemiyoruz; deneme boyunca her şey açık.",
  },
  {
    icon: Upload,
    title: "Menünüzü ekleyin",
    desc: "Menünüzün fotoğrafını yükleyin, ürünleri biz çıkaralım (ilk aktarım ücretsiz). İsterseniz örnek menüyle başlayın.",
  },
  {
    icon: ClipboardList,
    title: "İlk siparişi alın",
    desc: "Masa sayınızı yazın, QR kodlar hazır. Deneme siparişi verin, mutfak ekranına düştüğünü görün.",
  },
];

const FEATURES = [
  {
    icon: Utensils,
    title: "Adisyon (POS)",
    desc: "Garson masadan, kasiyer tezgâhtan sipariş girer. Bölünmüş hesap, ikram, indirim ve kapanış birkaç dokunuşla.",
    mock: <PosMock className="w-full max-w-xs" />,
  },
  {
    icon: ChefHat,
    title: "Mutfak ekranı",
    desc: "Siparişler kâğıt fiş yerine mutfaktaki tablete düşer; bekleme süresi görünür, hazır olan sipariş garson ekranında görünür.",
    mock: <KdsMock className="w-full max-w-xs" />,
  },
  {
    icon: QrCode,
    title: "QR menü ve masadan sipariş",
    desc: "Misafir masadaki kodu okutur, menüye bakar, sipariş verir. Her masanın kodu kendiliğinden oluşur.",
    mock: <QrPhoneMock />,
  },
  {
    icon: Store,
    title: "Masa planı",
    desc: "Hangi masa dolu, hangisi boş tek bakışta görün. Masa birleştirme ve masadan ödeme dahil.",
    mock: <TablesMock className="w-full max-w-xs" />,
  },
];

const TRIAL = [
  "Pro'nun bütün özellikleri 14 gün açık",
  "Kredi kartı ya da taahhüt yok",
  "Sınırsız ürün, masa ve çalışan",
  "Deneme bitince verileriniz silinmez",
];
const PACKAGES = [
  "Başlangıç: adisyon, mutfak ekranı, QR menü, masa planı",
  "Standart: + gelişmiş raporlar, rezervasyon, personel",
  "Pro: + stok, paket servis platformları, yapay zekâ",
  "Ek şube, SMS, Çağrı-ID: ihtiyaç olunca",
];

export default function LandingPage() {
  const isAuthenticated = useAuthStore((s) => !!s.accessToken);

  useEffect(() => {
    document.title =
      "HummyTummy — Adisyon, Mutfak Ekranı ve QR Menü · 14 Gün Ücretsiz";
  }, []);

  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  return (
    <MarketingLayout>
      {/* Hero: what it is, for whom, the free trial, two next steps. */}
      <section className="relative mx-auto max-w-6xl px-5 pb-10 pt-12 sm:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_.9fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-[#f5c9a3] bg-[#fff3e8] px-3 py-1 text-xs font-semibold text-[#b45309]">
              Kafe ve restoranlar için
            </p>
            <h1
              style={display}
              className="mt-5 text-[clamp(2.4rem,5.6vw,4.4rem)] font-semibold leading-[1.02] tracking-tight text-[#1c1917]"
            >
              Adisyon, mutfak ekranı ve QR menü{" "}
              <span className="text-[#ea580c]">tek sistemde.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-[#57534e]">
              Masadan, tezgâhtan ve QR menüden gelen siparişleri tek ekrandan
              yönetin. 14 gün ücretsiz deneyin; tablet, telefon ya da
              bilgisayarınızda hemen çalışır.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                to="/register"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#f97316] px-7 py-4 text-base font-semibold text-white shadow-sm transition hover:bg-[#ea580c]"
              >
                14 gün ücretsiz dene <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/demo"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#d6cbbd] bg-white px-7 py-4 text-base font-semibold text-[#1c1917] transition hover:bg-[#f5f0e8]"
              >
                <PlayCircle className="h-5 w-5" /> Kayıt olmadan demoyu dene
              </Link>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#57534e]">
              {["Kredi kartı gerekmez", "Kurulum ücreti yok", "Telefonla Türkçe destek"].map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-[#f97316]" /> {t}
                </li>
              ))}
            </ul>
          </div>
          <HeroMock />
        </div>
      </section>

      {/* How to start */}
      <Section
        eyebrow="Nasıl başlarım?"
        title="Üç adımda ilk siparişinizi alın"
        subtitle="Kurulum için teknik bilgi gerekmez. Takılırsanız telefonla birlikte yaparız."
      >
        <ol className="mt-10 grid gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li
              key={s.title}
              className="relative rounded-2xl border border-[#ece2d4] bg-white p-6"
            >
              <span className="absolute right-5 top-5 text-sm font-semibold text-[#d6cbbd]">
                {i + 1}
              </span>
              <s.icon className="h-7 w-7 text-[#f97316]" />
              <h3 className="mt-4 text-lg font-semibold text-[#1c1917]">
                {s.title}
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-[#57534e]">
                {s.desc}
              </p>
            </li>
          ))}
        </ol>
      </Section>

      {/* Core product */}
      <Section
        eyebrow="Neler var?"
        title="Restoranı çalıştıran dört ekran"
        subtitle="Hepsi her pakette var ve birbirine bağlı: adisyona giren sipariş mutfağa, mutfakta hazır olan garsona gider."
      >
        <div className="mt-10 grid gap-5 md:grid-cols-2">
          {FEATURES.map((f) => (
            <article
              key={f.title}
              className="flex flex-col overflow-hidden rounded-2xl border border-[#ece2d4] bg-white"
            >
              <div className="p-6">
                <h3 className="flex items-center gap-2 text-lg font-semibold text-[#1c1917]">
                  <f.icon className="h-5 w-5 text-[#f97316]" /> {f.title}
                </h3>
                <p className="mt-2 text-[15px] leading-relaxed text-[#57534e]">
                  {f.desc}
                </p>
              </div>
              <div className="mt-auto flex justify-center bg-[#faf6f0] px-6 py-8">
                {f.mock}
              </div>
            </article>
          ))}
        </div>
        <p className="mt-8 text-center text-[15px] text-[#57534e]">
          Rezervasyon, kiosk, müşteri ekranı, sadakat ve daha fazlası:{" "}
          <Link to="/ozellikler" className="font-semibold text-[#ea580c] hover:underline">
            tüm özellikler
          </Link>
        </p>
      </Section>

      {/* Trial, then packages, plainly */}
      <Section
        eyebrow="Fiyat"
        title="14 gün ücretsiz deneyin, sonra size uyan paketi seçin"
        subtitle="Üç paket var: Başlangıç, Standart ve Pro. Aylık ya da yıllık ödersiniz; ekleri ihtiyaç olunca alırsınız."
      >
        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border-2 border-[#f97316] bg-white p-6">
            <p className="text-sm font-semibold uppercase tracking-wider text-[#ea580c]">
              14 gün ücretsiz
            </p>
            <ul className="mt-4 space-y-2.5">
              {TRIAL.map((t) => (
                <li key={t} className="flex items-center gap-2 text-[#1c1917]">
                  <Check className="h-4 w-4 text-[#f97316]" /> {t}
                </li>
              ))}
            </ul>
            <Link
              to="/register"
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#f97316] px-6 py-3 font-semibold text-white transition hover:bg-[#ea580c]"
            >
              14 gün ücretsiz dene
            </Link>
          </div>
          <div className="rounded-2xl border border-[#ece2d4] bg-white p-6">
            <p className="text-sm font-semibold uppercase tracking-wider text-[#78716c]">
              Sonra paketler
            </p>
            <ul className="mt-4 space-y-2.5">
              {PACKAGES.map((t) => (
                <li key={t} className="flex items-center gap-2 text-[#1c1917]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#a8a29e]" /> {t}
                </li>
              ))}
            </ul>
            <Link
              to="/fiyatlandirma"
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#d6cbbd] px-6 py-3 font-semibold text-[#1c1917] transition hover:bg-[#f5f0e8]"
            >
              Fiyatları görün
            </Link>
          </div>
        </div>
      </Section>

      {/* Integrations (honest labels come from the catalog) */}
      <Section
        eyebrow="Entegrasyonlar"
        title="Paket servis ve fatura tek yerde"
      >
        <IntegrationChips />
      </Section>

      {/* A human to help */}
      <Section>
        <div className="grid items-center gap-10 rounded-3xl bg-[#fff3e8] p-8 sm:p-12 lg:grid-cols-2">
          <div>
            <h2
              style={display}
              className="text-3xl font-semibold tracking-tight text-[#1c1917] sm:text-4xl"
            >
              Kurulumu birlikte yapalım
            </h2>
            <p className="mt-4 text-[17px] leading-relaxed text-[#57534e]">
              Menünüzü girmek, masaları ve mutfak ekranını hazırlamak için
              telefonda yanınızdayız. Ücret almıyoruz.
            </p>
            <a
              href="tel:+908508407303"
              className="mt-6 inline-flex items-center gap-2 text-lg font-semibold text-[#1c1917] hover:underline"
            >
              <Phone className="h-5 w-5 text-[#f97316]" /> 0850 840 73 03
            </a>
          </div>
          <CallbackForm />
        </div>
      </Section>

      <Section eyebrow="SSS" title="Sıkça sorulan sorular">
        <Faq items={FAQ} />
      </Section>

      <CtaBand />
    </MarketingLayout>
  );
}
