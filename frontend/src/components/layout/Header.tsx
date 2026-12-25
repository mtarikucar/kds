import { HelpCircle, LogOut, RotateCcw, Store, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../../store/authStore';
import { useLogout } from '../../features/auth/authApi';
import NotificationCenter from '../NotificationCenter';
import { LANGUAGES, changeLanguage } from '../LanguageSwitcher';
import { useOnboardingContext } from '../../features/onboarding';
import HeaderSupportButton from '../../features/support/HeaderSupportButton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../../lib/utils';
import BranchPicker from './BranchPicker';
import { activeItem, useNavigation } from './navItems';
import { isNativeApp } from '../../lib/native/platform';

interface HeaderProps {
  /** The menu of the bar, on a computer. */
  nav?: ReactNode;
  titleRef?: (el: HTMLElement | null) => void;
  actionsRef?: (el: HTMLElement | null) => void;
}

/**
 * On a computer a white bar with the menu, and under it the title of the open
 * page and its main action. A phone keeps its menu at the bottom, so title and
 * bar are one row. The page fills the title and the action (see PageTitle); the
 * venue brings a name of its own and takes that second row for itself.
 */
const Header = ({ nav, titleRef, actionsRef }: HeaderProps) => {
  const { t, i18n } = useTranslation('common');
  const user = useAuthStore((state) => state.user);
  const demoMode = useAuthStore((state) => state.demoMode);
  const { mutate: logout, isPending } = useLogout();
  const { startTour } = useOnboardingContext();
  const navigate = useNavigate();
  const { items } = useNavigation();
  const current = activeItem(items, useLocation().pathname);

  return (
    <header className="relative z-30 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 max-md:border-b max-md:border-slate-200 max-md:bg-white max-md:py-1.5 sm:px-4 md:grid md:grid-cols-[minmax(0,1fr)_auto] md:gap-y-0 md:px-6">
      <div className="absolute inset-x-0 top-0 hidden h-[3.75rem] border-b border-slate-200 bg-white md:block" aria-hidden />
      {nav}

      <div className="min-w-0 flex-1 md:order-1 md:py-3 md:group-has-[[data-stage]]/shell:hidden">
        <div ref={titleRef} className="peer min-w-0" />
        {/* A page without a title of its own goes by its name in the menu. */}
        <p className="page-title hidden peer-empty:block">
          {current
            ? t(current.labelKey, { defaultValue: current.labelFallback ?? current.labelKey })
            : t('app.name')}
        </p>
      </div>

      <div className="relative flex shrink-0 items-center gap-0.5 sm:gap-1 md:h-[3.75rem]">
        <BranchPicker />

        {/* Mağaza (store hub): add-ons, hardware, orders. ADMIN/MANAGER only.
            Hidden for demo sessions: it is nothing but real-money purchases,
            which the backend 403s (DEMO_PAYMENT_BLOCKED) for the demo tenant.
            Not in the phone app either (features/nativeApp/appPages.ts). */}
        {!demoMode && !isNativeApp() && (user?.role === 'ADMIN' || user?.role === 'MANAGER') && (
          <Link
            to="/admin/store"
            aria-label={t('hummytummy.storeHub.title', { defaultValue: 'Mağaza' })}
            title={t('hummytummy.storeHub.title', { defaultValue: 'Mağaza' })}
            className="hidden h-10 w-10 place-items-center rounded-btn text-slate-700 hover:bg-slate-100 sm:grid"
          >
            <Store className="h-5 w-5" aria-hidden />
          </Link>
        )}

        {/* Talk to a person: phone, call-back, help center */}
        <HeaderSupportButton />

        <div data-tour="notifications">
          <NotificationCenter />
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t('app.account', 'Hesabım')}
            className="avatar ms-1 h-9 w-9 text-sm uppercase hover:bg-primary-200"
          >
            {user?.firstName?.[0]}
            {user?.lastName?.[0]}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <p className="px-3 pb-2 pt-1 font-semibold text-slate-900">
              {user?.firstName} {user?.lastName}
            </p>
            <DropdownMenuItem onClick={() => navigate('/profile')}>
              <User className="me-2.5 h-5 w-5" aria-hidden />
              {t('app.profile')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => startTour()}>
              <RotateCcw className="me-2.5 h-5 w-5" aria-hidden />
              {t('onboarding:mascot.restartTour')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/help')}>
              <HelpCircle className="me-2.5 h-5 w-5" aria-hidden />
              {t('onboarding:mascot.help')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <div className="flex justify-between px-1.5 py-1">
              {LANGUAGES.map((language) => (
                <button
                  key={language.code}
                  type="button"
                  title={language.name}
                  aria-label={language.name}
                  aria-pressed={i18n.language === language.code}
                  onClick={() => changeLanguage(i18n, language.code)}
                  className={cn(
                    'grid h-11 w-11 place-items-center rounded-btn text-xl hover:bg-slate-100',
                    i18n.language === language.code && 'bg-slate-100 ring-2 ring-primary-600',
                  )}
                >
                  {language.flag}
                </button>
              ))}
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => logout()} disabled={isPending}>
              <LogOut className="me-2.5 h-5 w-5" aria-hidden />
              {t('app.logout')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div
        ref={actionsRef}
        className="order-2 flex flex-wrap items-center gap-2 empty:hidden max-md:w-full max-md:[&>*]:flex-1 md:justify-end md:py-3 md:group-has-[[data-stage]]/shell:hidden [&>*]:whitespace-nowrap"
      />
    </header>
  );
};

export default Header;
