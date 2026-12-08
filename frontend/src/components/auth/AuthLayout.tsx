import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChefHat, Check } from 'lucide-react';
import LanguageSwitcher from '../LanguageSwitcher';
import { RTL_LANGUAGES } from '../../i18n/config';

type AuthVariant = 'login' | 'register' | 'forgot-password';

interface AuthLayoutProps {
  children: React.ReactNode;
  variant?: AuthVariant;
}

/**
 * Shared frame for the login, register and password screens.
 *
 * Same palette as the marketing site (warm cream, stone text, one orange
 * accent): a calm brand panel on the left with what the product does, and
 * the form on the right. No mascot or floating decorations — the first
 * screen a restaurant owner sees should read as a tool they can trust.
 */
const panelCopy: Record<AuthVariant, { titleKey: string; subtitleKey: string }> = {
  login: {
    titleKey: 'auth:branding.panel.loginTitle',
    subtitleKey: 'auth:branding.panel.loginSubtitle',
  },
  register: {
    titleKey: 'auth:branding.panel.registerTitle',
    subtitleKey: 'auth:branding.panel.registerSubtitle',
  },
  'forgot-password': {
    titleKey: 'auth:branding.panel.forgotTitle',
    subtitleKey: 'auth:branding.panel.forgotSubtitle',
  },
};

const pointKeys = [
  'auth:branding.panel.point1',
  'auth:branding.panel.point2',
  'auth:branding.panel.point3',
  'auth:branding.panel.point4',
];

const Logo: React.FC<{ dark?: boolean }> = ({ dark }) => (
  <Link to="/" className="inline-flex items-center gap-2.5">
    <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f97316] text-white shadow-sm">
      <ChefHat className="h-5 w-5" />
    </span>
    <span className={`text-lg font-semibold tracking-tight ${dark ? 'text-white' : 'text-[#1c1917]'}`}>
      HummyTummy
    </span>
  </Link>
);

const AuthLayout: React.FC<AuthLayoutProps> = ({ children, variant = 'login' }) => {
  const { t, i18n } = useTranslation(['auth']);
  const isRTL = RTL_LANGUAGES.includes(i18n.language);
  const copy = panelCopy[variant];

  return (
    <div className="min-h-screen flex bg-[#faf6f0]" dir={isRTL ? 'rtl' : 'ltr'}>
      {/* Brand panel (desktop) */}
      <aside
        data-testid="auth-brand-panel"
        className="hidden lg:flex lg:w-[44%] xl:w-[42%] relative overflow-hidden bg-[#1c1917] text-white"
      >
        {/* One soft accent glow, static */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-40 -left-40 h-[28rem] w-[28rem] rounded-full bg-[#f97316]/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.04] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:48px_48px]"
        />

        <div className="relative z-10 flex w-full flex-col justify-between p-10 xl:p-14">
          <Logo dark />

          <div className="max-w-md">
            <h2 className="text-3xl xl:text-4xl font-semibold leading-tight tracking-tight">
              {t(copy.titleKey)}
            </h2>
            <p className="mt-4 text-base leading-relaxed text-stone-300">{t(copy.subtitleKey)}</p>

            <ul className="mt-10 space-y-4">
              {pointKeys.map((key) => (
                <li key={key} className="flex items-start gap-3 text-[15px] text-stone-200">
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#f97316]/15 text-[#fb923c]">
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                  {t(key)}
                </li>
              ))}
            </ul>
          </div>

          <p className="text-sm text-stone-500">&copy; {new Date().getFullYear()} HummyTummy</p>
        </div>
      </aside>

      {/* Form side */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between px-5 py-4 lg:px-8 lg:py-5">
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="ms-auto">
            <LanguageSwitcher />
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center px-4 pb-6 sm:px-6 lg:px-8">
          <div className="w-full max-w-md">
            <div className="rounded-2xl border border-[#ece2d4] bg-white p-6 shadow-sm shadow-stone-900/5 sm:p-8">
              {children}
            </div>
          </div>
        </main>

        {/* Legal footer — visible on every auth screen (login is the public
            home page at hummytummy.com → /login). Keeps a crawlable link to
            the privacy policy & terms, which Google's OAuth verification
            requires the home page to carry. */}
        <footer className="px-4 pb-5 pt-2">
          <nav className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-stone-500">
            <Link to="/privacy" className="hover:text-[#1c1917] transition-colors">
              {t('auth:register.privacyPolicy', 'Privacy Policy')}
            </Link>
            <span className="text-stone-300">•</span>
            <Link to="/terms" className="hover:text-[#1c1917] transition-colors">
              {t('auth:register.termsOfService', 'Terms of Service')}
            </Link>
            <span className="text-stone-300">•</span>
            <span>&copy; {new Date().getFullYear()} HummyTummy</span>
          </nav>
        </footer>
      </div>
    </div>
  );
};

export default AuthLayout;
