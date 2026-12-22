'use client';

import { useState, useEffect } from 'react';
import { appHref } from '@/lib/urls';
import { ChefHat, Menu, X, Phone } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { useLocale, useTranslations } from 'next-intl';
import LanguageSwitcher from './LanguageSwitcher';

/**
 * Same bar as the homepage's MarketingNav (frontend/src/marketing): these
 * pages are part of hummytummy.com, not a separate site, so the logo leads to
 * the one homepage and the colours match it.
 */
export default function Navbar() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const t = useTranslations('nav');
  const locale = useLocale();

  // Prevent body scroll when mobile menu is open
  useEffect(() => {
    document.body.style.overflow = isMenuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [isMenuOpen]);

  // `app` links live in the SPA (homepage, prices), so they are real
  // navigations; `page` links are rendered here and keep the locale prefix.
  const navLinks: ReadonlyArray<{ href: string; label: string; kind: 'app' | 'page' }> = [
    // Turkish only, because that is the only locale these exist in.
    ...(locale === 'tr'
      ? ([
          { href: '/ozellikler', label: t('modules'), kind: 'page' },
          { href: '/cozumler', label: t('sectors'), kind: 'page' },
        ] as const)
      : []),
    { href: '/qr-menu', label: t('qrMenu'), kind: 'page' },
    { href: '/fiyatlandirma', label: t('pricing'), kind: 'app' },
    { href: '/store', label: t('store'), kind: 'page' },
  ];

  const renderLink = (link: (typeof navLinks)[number], className: string) => {
    const close = () => setIsMenuOpen(false);
    return link.kind === 'page' ? (
      <Link key={link.href} href={link.href} className={className} onClick={close}>
        {link.label}
      </Link>
    ) : (
      <a key={link.href} href={appHref(link.href)} className={className} onClick={close}>
        {link.label}
      </a>
    );
  };

  const desktopLink =
    'rounded-lg px-3 py-2 text-sm font-medium text-[#6b5163] transition hover:text-[#2c1226]';
  const mobileLink =
    'block rounded-lg px-2 py-2.5 text-sm font-semibold text-[#2c1226] hover:bg-[#f9e6d5]';

  return (
    <header className="sticky top-0 z-40 bg-[#fffaf4]">
      <nav className="mx-auto flex h-16 max-w-[82rem] items-center justify-between px-5 lg:px-10">
        <a href={appHref('/')} className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#d4490a] text-white shadow-sm">
            <ChefHat className="h-5 w-5" />
          </span>
          <span className="text-xl font-bold tracking-tight text-[#2c1226]">HummyTummy</span>
        </a>

        <div className="hidden items-center gap-1 lg:flex">
          {navLinks.map((link) => renderLink(link, desktopLink))}
        </div>

        <div className="hidden items-center gap-2 lg:flex">
          <a
            href="tel:+908508407303"
            dir="ltr"
            className="hidden items-center gap-1.5 px-3 text-sm font-medium text-[#6b5163] hover:text-[#2c1226] xl:flex"
          >
            <Phone className="h-4 w-4" />
            +90 850 840 73 03
          </a>
          <LanguageSwitcher />
          <a
            href={appHref('/login')}
            className="rounded-lg px-3 py-2 text-sm font-semibold text-[#2c1226] transition hover:bg-[#f9e6d5]"
          >
            {t('signIn')}
          </a>
          <a
            href={appHref('/register')}
            className="rounded-lg bg-[#2c1226] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#4a2140]"
          >
            {t('startFree')}
          </a>
        </div>

        <button
          onClick={() => setIsMenuOpen(!isMenuOpen)}
          className="grid h-10 w-10 place-items-center rounded-lg text-[#2c1226] lg:hidden"
          aria-label={isMenuOpen ? t('closeMenu') : t('openMenu')}
          aria-expanded={isMenuOpen}
        >
          {isMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </nav>

      {isMenuOpen && (
        <div className="max-h-[75vh] space-y-1 overflow-y-auto border-t border-[#ecdccd] bg-[#fffaf4] px-5 py-4 lg:hidden">
          {navLinks.map((link) => renderLink(link, mobileLink))}
          <div className="mt-3 space-y-2 border-t border-[#ecdccd] pt-3">
            <a href="tel:+908508407303" dir="ltr" className={`flex items-center gap-2 ${mobileLink}`}>
              <Phone className="h-4 w-4 text-[#d4490a]" />
              +90 850 840 73 03
            </a>
            <LanguageSwitcher />
            <a href={appHref('/login')} className={mobileLink}>
              {t('signIn')}
            </a>
            <a
              href={appHref('/register')}
              className="block rounded-xl bg-[#d4490a] px-4 py-3 text-center text-sm font-semibold text-white transition hover:bg-[#b03a05]"
            >
              {t('startFree')}
            </a>
          </div>
        </div>
      )}
    </header>
  );
}
