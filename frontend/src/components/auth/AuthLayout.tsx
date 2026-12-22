import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChefHat } from 'lucide-react';
import LanguageSwitcher from '../LanguageSwitcher';
import { RTL_LANGUAGES } from '../../i18n/config';
import LiveRestaurant from '../../marketing/scene/LiveRestaurant';
import { SHOTS } from '../../marketing/scene/shots';
import { display } from '../../marketing/theme';

type AuthVariant = 'login' | 'register' | 'forgot-password';

interface AuthLayoutProps {
  children: React.ReactNode;
  variant?: AuthVariant;
  /** Name on the restaurant's sign (sign-up shows what the owner types). */
  sign?: string;
  /** How much of the restaurant stands, 0..1. Omit for one in full service. */
  build?: number;
}

/**
 * Shared frame for the login, register and password screens: the homepage's
 * living restaurant beside (on phones: above) the form. At sign-in it is in
 * service, by daylight or lamplight like the world outside; at sign-up it is
 * furnished step by step while the form is filled in.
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

/** The lamps come on when the room is nearly furnished. */
const LAMPS_ON = 0.75;

const AuthLayout: React.FC<AuthLayoutProps> = ({ children, variant = 'login', sign, build }) => {
  const { t, i18n } = useTranslation(['auth']);
  const isRTL = RTL_LANGUAGES.includes(i18n.language);
  const copy = panelCopy[variant];
  const [dark] = useState(() => {
    const hour = new Date().getHours();
    return hour < 7 || hour >= 18;
  });
  const night = build === undefined ? dark : build >= LAMPS_ON;

  return (
    <div className="min-h-screen bg-[#fffaf4] text-[#2c1226] lg:flex" dir={isRTL ? 'rtl' : 'ltr'}>
      <aside
        data-testid="auth-brand-panel"
        className={`sticky top-0 h-[34svh] min-h-[15rem] overflow-hidden bg-[#f7a97c] transition-colors duration-700 lg:h-[100svh] lg:flex-1 ${night ? 'text-white' : ''}`}
      >
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_30%,#ffe3c8,#f9b388_60%,#ee865c)]" />
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_35%,#7b3560,#451a47_55%,#260e2c)] transition-opacity duration-1000 ${night ? '' : 'opacity-0'}`}
        />
        {/* Lowered on wide screens so the room stands clear of the headline. */}
        <div className="absolute inset-0 lg:top-[13%]">
          <LiveRestaurant
            shot={night ? SHOTS.signIn : SHOTS.signInDay}
            sign={sign}
            build={build}
            poster={night ? 'aksam' : 'gunduz'}
          />
        </div>
        <div className="pointer-events-none relative flex h-full flex-col p-4 lg:p-10 xl:p-14">
          <div>
            <Link to="/" className="pointer-events-auto inline-flex min-h-[44px] items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#d4490a] text-white">
                <ChefHat className="h-5 w-5" />
              </span>
              <span style={display} className="text-xl font-bold tracking-tight">
                HummyTummy
              </span>
            </Link>
          </div>
          <div className="hidden max-w-xl lg:mt-8 lg:block xl:mt-10">
            <h2 style={display} className="text-[clamp(2.4rem,4vw,4rem)] font-extrabold leading-[0.98] tracking-[-0.02em]">
              {t(copy.titleKey)}
            </h2>
            <p className="mt-3 max-w-sm text-lg leading-relaxed">{t(copy.subtitleKey)}</p>
          </div>
        </div>
      </aside>

      {/* Form side; on phones it slides over the picture. */}
      <div className="relative z-10 -mt-6 flex min-h-[70svh] min-w-0 flex-col rounded-t-[1.75rem] bg-[#fffaf4] lg:mt-0 lg:min-h-screen lg:w-[34rem] lg:rounded-none">
        <header className="absolute end-3 top-3 z-20 lg:static lg:flex lg:justify-end lg:px-8 lg:py-5">
          <LanguageSwitcher />
        </header>
        <main className="flex flex-1 items-start justify-center px-5 pb-6 pt-8 sm:px-8 lg:items-center lg:px-12 lg:pt-0">
          <div className="w-full max-w-md">{children}</div>
        </main>

        {/* Legal footer — visible on every auth screen. Keeps a crawlable link
            to the privacy policy & terms, which Google's OAuth verification
            requires the home page to carry. */}
        <footer className="px-4 pb-5 pt-2">
          <nav className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[13px] text-[#6b5163]">
            <Link to="/privacy" className="hover:text-[#2c1226]">
              {t('auth:register.privacyPolicy', 'Privacy Policy')}
            </Link>
            <Link to="/terms" className="hover:text-[#2c1226]">
              {t('auth:register.termsOfService', 'Terms of Service')}
            </Link>
            <span>&copy; {new Date().getFullYear()} HummyTummy</span>
          </nav>
        </footer>
      </div>
    </div>
  );
};

export default AuthLayout;
