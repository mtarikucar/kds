import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { Inter } from 'next/font/google';
import { locales, localeConfig, type Locale } from '@/i18n/config';
import { FloatingMascot } from '@/components/FloatingMascot';
import { WebChatWidget } from '@/components/WebChatWidget';
import '../globals.css';

const inter = Inter({ subsets: ['latin', 'cyrillic'] });

type Props = {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
};

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const messages = (await import(`@/i18n/messages/${locale}.json`)).default;
  const meta = messages.metadata;

  // Honour NEXT_PUBLIC_BASE_URL so staging/preview deploys don't emit
  // canonical/og:url tags pointing at production. Fallback covers local
  // `next dev` without env wiring.
  const baseUrl =
    process.env.NEXT_PUBLIC_BASE_URL?.replace(/\/+$/, '') ||
    'https://hummytummy.com';

  return {
    title: {
      default: meta.title,
      template: `%s | HummyTummy`,
    },
    description: meta.description,
    keywords: meta.keywords,
    metadataBase: new URL(baseUrl),
    // No `alternates` and no `openGraph` here on purpose. Next merges metadata
    // by shallow override, so anything declared at this level is inherited by
    // every page that does not restate it — which is how 95 of 110 sitemap
    // URLs ended up canonicalising to the locale homepage. Pages build their
    // own via buildPageMetadata(); the layout only carries what is genuinely
    // site-wide.
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
    verification: {
      google: process.env.GOOGLE_SITE_VERIFICATION,
    },
  };
}

export default async function LocaleLayout({ children, params }: Props) {
  const { locale } = await params;

  if (!locales.includes(locale as Locale)) {
    notFound();
  }

  setRequestLocale(locale);

  const messages = await getMessages();
  const dir = localeConfig[locale as Locale]?.dir || 'ltr';

  const baseUrl =
    process.env.NEXT_PUBLIC_BASE_URL?.replace(/\/+$/, '') ||
    'https://hummytummy.com';

  // Organization + ContactPoint structured data on every page: search
  // engines and AI assistants pick the support phone/address from here,
  // so a "hummytummy telefon" query (or an AI answer citing us) surfaces
  // the real 0850 line instead of a scraped guess.
  const organizationJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'HummyTummy',
    url: baseUrl,
    logo: `${baseUrl}/logo.webp`,
    email: 'contact@hummytummy.com',
    telephone: '+90-850-840-73-03',
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Türbe Mah. 92236 Sk. İnan Apt. No: 14 İç Kapı No: 1',
      addressLocality: 'Ereğli',
      addressRegion: 'Konya',
      addressCountry: 'TR',
    },
    // areaServed names both countries the platform actually serves; the
    // supported set is SUPPORTED_COUNTRY_CODES = ['TR', 'UZ'] and each has a
    // real profile in backend country-profile.const.ts (currency, tax rates,
    // locale, timezone, receipt codepage).
    areaServed: [
      { '@type': 'Country', name: 'Türkiye' },
      { '@type': 'Country', name: 'Uzbekistan' },
    ],
    contactPoint: [
      {
        '@type': 'ContactPoint',
        telephone: '+90-850-840-73-03',
        contactType: 'customer support',
        areaServed: ['TR', 'UZ'],
        availableLanguage: ['Turkish', 'English', 'Russian', 'Uzbek', 'Arabic'],
      },
    ],
  };

  return (
    <html lang={locale} dir={dir} className={inter.className}>
      <head>
        {/* The app's own icon files, on the same host. The server in front
            answers 404 for /favicon.ico and /apple-touch-icon.png, so search
            results had no icon to show for these pages. */}
        <link rel="icon" type="image/png" sizes="192x192" href="/pwa/icon-192.png" />
        <link rel="apple-touch-icon" href="/pwa/apple-touch-icon.png" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(organizationJsonLd).replace(/</g, '\\u003c'),
          }}
        />
      </head>
      <body className="antialiased">
        <NextIntlClientProvider messages={messages}>
          {children}
          <FloatingMascot />
        </NextIntlClientProvider>
        <WebChatWidget />
      </body>
    </html>
  );
}
