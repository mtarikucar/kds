'use client';

import { Link } from '@/i18n/routing';
import { useLocale, useTranslations } from 'next-intl';
import { ChefHat, Phone } from 'lucide-react';
import { appHref } from '@/lib/urls';
import { GUIDES, OTHER_GUIDES } from '@/content/guide-index';

/** Internal page (locale-aware <Link>) or an absolute URL (<a>). */
type FooterLink = { label: string; href: string };

function LinkColumn({ title, links }: { title: string; links: FooterLink[] }) {
  const className = 'text-sm text-[#6b5163] transition hover:text-[#2c1226]';
  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold text-[#2c1226]">{title}</h3>
      <ul className="space-y-2">
        {links.map((link) => (
          <li key={link.href}>
            {link.href.startsWith('/') ? (
              <Link href={link.href} className={className}>
                {link.label}
              </Link>
            ) : (
              <a href={link.href} className={className}>
                {link.label}
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Footer() {
  const t = useTranslations('footer');
  // The contact page already carries these three labels in every locale.
  const legal = useTranslations('contact.sections.legal.links');
  const locale = useLocale();
  const isTr = locale === 'tr';

  // Turkish-only pages 404 in other locales, so they are linked from tr alone.
  const productLinks: FooterLink[] = [
    ...(isTr ? [{ label: t('links.features'), href: '/ozellikler' }] : []),
    { label: t('links.pricing'), href: appHref('/fiyatlandirma') },
    { label: t('links.qrMenu'), href: '/qr-menu' },
    { label: t('links.cloudKitchen'), href: '/bulut-mutfak' },
    { label: t('links.shop'), href: '/store' },
  ];

  // Both portals are bilingual on tr/en; any other locale gets Turkish, their
  // default.
  const docsLocale = locale === 'en' ? 'en' : 'tr';
  const supportLinks: FooterLink[] = [
    { label: t('links.helpCenter'), href: `https://help.hummytummy.com/${docsLocale}` },
    { label: t('links.documentation'), href: `https://developer.hummytummy.com/${docsLocale}` },
    { label: t('links.contact'), href: '/contact' },
  ];

  const guideLinks: FooterLink[] = [
    ...[...GUIDES, ...OTHER_GUIDES].map((g) => ({ label: g.title, href: `/${g.slug}` })),
    { label: 'Bütün rehberler', href: '/rehber' },
  ];

  // One copy of each legal text exists, in the app.
  const legalLinks: FooterLink[] = [
    { label: t('links.privacy'), href: appHref('/privacy') },
    { label: t('links.terms'), href: appHref('/terms') },
    { label: legal('kvkk'), href: appHref('/legal/kvkk') },
    { label: legal('distanceSales'), href: appHref('/legal/distance-sales') },
    { label: legal('refundPolicy'), href: appHref('/legal/refund-policy') },
  ];

  return (
    <footer className="border-t border-[#ecdccd] bg-[#fdf0e3]">
      <div
        className={`mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:grid-cols-2 ${isTr ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}
      >
        <div className="max-w-xs">
          <a href={appHref('/')} className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#d4490a] text-white">
              <ChefHat className="h-4 w-4" />
            </span>
            <span className="font-semibold text-[#2c1226]">HummyTummy</span>
          </a>
          <p className="mt-3 text-sm leading-relaxed text-[#6b5163]">{t('description')}</p>
          <p className="mt-4 text-sm text-[#6b5163]">{t('address')}</p>
          <a
            href="tel:+908508407303"
            className="mt-2 flex items-center gap-2 text-sm text-[#6b5163] hover:text-[#2c1226]"
          >
            <Phone className="h-4 w-4 shrink-0 text-[#d4490a]" />
            <span dir="ltr">{t('phone')}</span>
          </a>
        </div>

        <LinkColumn title={t('product')} links={productLinks} />
        {isTr && <LinkColumn title="Rehber" links={guideLinks} />}
        <LinkColumn title={t('support')} links={supportLinks} />
        <LinkColumn title={t('legal')} links={legalLinks} />
      </div>
      <div className="border-t border-[#ecdccd] py-5 text-center text-xs text-[#806b7a]">
        &copy; {new Date().getFullYear()} {t('copyright')}
      </div>
    </footer>
  );
}
