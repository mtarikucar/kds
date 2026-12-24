import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/sections/Footer';
import { appHref } from '@/lib/urls';
import { buildPageMetadata, siteBaseUrl } from '@/lib/seo';
import { GUIDES, OTHER_GUIDES } from '@/content/guide-index';

/** Turkish-only: the list of the Turkish guides. */
const PAGE_LOCALE = 'tr' as const;
const PATH = '/rehber';
const ALL = [...GUIDES, ...OTHER_GUIDES];

type Props = { params: Promise<{ locale: string }> };

export function generateStaticParams() {
  return [{ locale: PAGE_LOCALE }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (locale !== PAGE_LOCALE) return {};
  return buildPageMetadata({
    locale,
    path: PATH,
    localeScope: [PAGE_LOCALE],
    meta: {
      title: 'Restoran ve Kafe Rehberi: Mevzuat, Maliyet, Program Seçimi',
      description:
        'Restoran ve kafe işletenler için kaynaklı, tarihli cevaplar: alerjen ve kalori zorunluluğu, kuver yasağı, e-Adisyon, yemek maliyeti, adisyon programı seçimi.',
    },
  });
}

export default async function GuidesPage({ params }: Props) {
  const { locale } = await params;
  if (locale !== PAGE_LOCALE) notFound();
  setRequestLocale(locale);

  const baseUrl = siteBaseUrl();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Restoran ve kafe rehberi',
    inLanguage: 'tr-TR',
    url: `${baseUrl}/${PAGE_LOCALE}${PATH}`,
    hasPart: ALL.map((g) => ({
      '@type': 'Article',
      headline: g.title,
      url: `${baseUrl}/${PAGE_LOCALE}/${g.slug}`,
      dateModified: g.updated,
    })),
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Navbar />
      <main className="min-h-screen bg-white">
        <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 md:py-20 lg:px-8">
          <a href={appHref('/')} className="text-sm text-slate-500 hover:text-slate-900">
            ← Ana sayfa
          </a>
          <h1 className="mt-8 text-3xl font-bold tracking-tight text-slate-900 md:text-4xl">
            Restoran ve kafe rehberi
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-slate-600">
            İşletmecilerin en çok sorduğu sorular, önce cevabı sonra ayrıntısıyla. Mevzuat sayfaları resmî metne
            bağlantı verir ve en son ne zaman kontrol edildiğini yazar.
          </p>
          <ul className="mt-10 divide-y divide-slate-200 border-y border-slate-200">
            {ALL.map((g) => (
              <li key={g.slug} className="py-6">
                <h2 className="text-lg font-semibold">
                  <Link href={`/${g.slug}`} className="text-slate-900 hover:text-orange-700">
                    {g.title}
                  </Link>
                </h2>
                <p className="mt-1 leading-relaxed text-slate-600">{g.summary}</p>
              </li>
            ))}
          </ul>
        </div>
      </main>
      <Footer />
    </>
  );
}
