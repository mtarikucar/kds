import { Fragment } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Link } from '@/i18n/routing';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/sections/Footer';
import FoodCostCalculator from '@/components/guides/FoodCostCalculator';
import { appHref } from '@/lib/urls';
import { buildPageMetadata, siteBaseUrl } from '@/lib/seo';
import { GUIDES } from '@/content/guide-index';
import { GUIDE_CONTENT, type GuideTable } from '@/content/guides';

/** One template for the Turkish guides in content/guides.ts. */
const PAGE_LOCALE = 'tr' as const;

// Every other single-segment address stays a 404.
export const dynamicParams = false;

type Props = { params: Promise<{ locale: string; guide: string }> };

export function generateStaticParams() {
  return GUIDES.map((g) => ({ locale: PAGE_LOCALE, guide: g.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, guide } = await params;
  const content = GUIDE_CONTENT[guide];
  if (locale !== PAGE_LOCALE || !content) return {};
  return buildPageMetadata({
    locale,
    path: `/${guide}`,
    localeScope: [PAGE_LOCALE],
    meta: { title: content.metaTitle, description: content.metaDescription },
  });
}

/** **bold** and [text](/path) are all the content module uses. */
function markup(text: string) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g).map((part, i) => {
    if (part.startsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) {
      return (
        <Link key={i} href={link[2]} className="text-orange-700 underline underline-offset-2 hover:text-orange-900">
          {link[1]}
        </Link>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function Table({ head, rows }: GuideTable) {
  return (
    <div className="mb-4 overflow-x-auto rounded-xl border border-slate-200">
      <table className={`w-full text-left text-sm ${head.length > 3 ? 'min-w-[36rem]' : ''}`}>
        <thead className="bg-slate-50 text-slate-900">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-4 py-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 text-slate-600">
          {rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="px-4 py-3 font-medium text-slate-900">
                    {cell}
                  </th>
                ) : (
                  <td key={i} className="px-4 py-3">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

export default async function GuidePage({ params }: Props) {
  const { locale, guide } = await params;
  const meta = GUIDES.find((g) => g.slug === guide);
  const content = GUIDE_CONTENT[guide];
  if (locale !== PAGE_LOCALE || !meta || !content) notFound();
  setRequestLocale(locale);

  const baseUrl = siteBaseUrl();
  const url = `${baseUrl}/${PAGE_LOCALE}/${guide}`;
  const organization = {
    '@type': 'Organization',
    '@id': `${baseUrl}/#organization`,
    name: 'HummyTummy',
    url: baseUrl,
  };

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: meta.title,
      description: content.metaDescription,
      inLanguage: 'tr-TR',
      datePublished: '2026-12-24',
      dateModified: meta.updated,
      mainEntityOfPage: url,
      author: organization,
      publisher: organization,
      ...(content.sources.length
        ? {
            citation: content.sources.map((s) => ({
              '@type': 'CreativeWork',
              name: s.label,
              url: s.url,
              publisher: { '@type': 'Organization', name: s.publisher },
            })),
          }
        : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Ana sayfa', item: `${baseUrl}/` },
        { '@type': 'ListItem', position: 2, name: 'Rehber', item: `${baseUrl}/${PAGE_LOCALE}/rehber` },
        { '@type': 'ListItem', position: 3, name: meta.title, item: url },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: content.faq.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Navbar />
      <main className="min-h-screen bg-white">
        <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 md:py-20 lg:px-8">
          <nav aria-label="Konum" className="text-sm text-slate-500">
            <a href={appHref('/')} className="hover:text-slate-900">
              Ana sayfa
            </a>
            {' / '}
            <Link href="/rehber" className="hover:text-slate-900">
              Rehber
            </Link>
          </nav>

          <h1 className="mt-8 text-3xl font-bold tracking-tight text-slate-900 md:text-4xl">{meta.title}</h1>
          <p className="mt-3 text-sm text-slate-500">
            Son kontrol: <time dateTime={meta.updated}>{longDate(meta.updated)}</time>
            {content.sources.length > 0 && ' · Kaynaklar sayfanın sonunda'}
          </p>

          <div className="mt-8 flex gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
            <p className="text-lg leading-relaxed text-slate-800">{content.answer}</p>
          </div>

          {content.legal && (
            <div className="mt-6 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <p className="text-sm leading-relaxed text-slate-700">
                Bu sayfa bilgilendirme amaçlıdır, hukuki danışmanlık değildir. Mevzuat değişebilir; yukarıdaki
                tarih, kaynakların en son okunduğu gündür. Kendi durumunuz için uzmanınıza danışın.
              </p>
            </div>
          )}

          {content.sections.map((section) => (
            <section key={section.heading} className="mt-12">
              <h2 className="mb-4 text-xl font-semibold text-slate-900 md:text-2xl">{section.heading}</h2>
              {section.body?.map((para) => (
                <p key={para} className="mb-4 leading-relaxed text-slate-600">
                  {markup(para)}
                </p>
              ))}
              {section.list && (
                <ul className="mb-4 list-disc space-y-2 pl-5 leading-relaxed text-slate-600 marker:text-orange-500">
                  {section.list.map((item) => (
                    <li key={item}>{markup(item)}</li>
                  ))}
                </ul>
              )}
              {section.table && <Table {...section.table} />}
              {section.calculator && <FoodCostCalculator />}
            </section>
          ))}

          <section className="mt-14">
            <h2 className="mb-6 text-xl font-semibold text-slate-900 md:text-2xl">Sık sorulanlar</h2>
            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {content.faq.map((item) => (
                <details key={item.q} className="group py-4">
                  <summary className="flex cursor-pointer justify-between gap-4 font-medium text-slate-900 marker:content-none">
                    {item.q}
                    <span className="shrink-0 text-slate-400 transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 leading-relaxed text-slate-600">{item.a}</p>
                </details>
              ))}
            </div>
          </section>

          {content.sources.length > 0 && (
            <section className="mt-14">
              <h2 className="mb-4 text-xl font-semibold text-slate-900 md:text-2xl">Kaynaklar</h2>
              <ul className="space-y-3">
                {content.sources.map((s) => (
                  <li key={s.url} className="text-sm text-slate-500">
                    <a
                      href={s.url}
                      rel="noopener"
                      className="text-orange-700 underline underline-offset-2 hover:text-orange-900"
                    >
                      {s.label}
                    </a>
                    , {s.publisher}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="mt-14">
            <h2 className="mb-4 text-xl font-semibold text-slate-900 md:text-2xl">Devamı</h2>
            <ul className="space-y-2">
              {content.related.map((r) => (
                <li key={r.href}>
                  <Link href={r.href} className="font-medium text-orange-700 hover:text-orange-900">
                    {r.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-14 rounded-2xl bg-slate-900 p-8">
            <h2 className="mb-3 text-xl font-semibold text-white">{content.cta.title}</h2>
            <p className="mb-6 leading-relaxed text-slate-300">{content.cta.text}</p>
            <a
              href={appHref('/register')}
              className="inline-flex rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-6 py-3 font-semibold text-slate-900 transition hover:from-amber-500 hover:to-orange-500"
            >
              14 gün ücretsiz deneyin
            </a>
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
