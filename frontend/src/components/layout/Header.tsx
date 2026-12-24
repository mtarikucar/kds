import { ChefHat, LogOut, User, Menu, Store } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../../store/authStore';
import { useLogout } from '../../features/auth/authApi';
import Button from '../ui/Button';
import NotificationCenter from '../NotificationCenter';
import LanguageSwitcher from '../LanguageSwitcher';
import { MascotButton } from '../../features/onboarding';
import HeaderSupportButton from '../../features/support/HeaderSupportButton';
import BranchPicker from './BranchPicker';
import { useUiStore } from '../../store/uiStore';

interface HeaderProps {
  onMenuClick: () => void;
}

const Header = ({ onMenuClick }: HeaderProps) => {
  const { t } = useTranslation('common');
  const user = useAuthStore((state) => state.user);
  const demoMode = useAuthStore((state) => state.demoMode);
  const { mutate: logout, isPending } = useLogout();
  const isSidebarCollapsed = useUiStore((state) => state.isSidebarCollapsed);

  return (
    <header className="bg-white border-b border-slate-200/60 px-3 sm:px-4 md:px-6 lg:px-8 py-3 md:py-4 sticky top-0 z-30">
      <div className="flex items-center justify-between gap-2">
        {/* Next to the menu button the logo wraps out of sight where there is no room for it. */}
        <div className="flex items-center gap-0.5 sm:gap-2 md:gap-4 min-w-9 md:min-w-0 flex-1 max-md:h-9 max-md:flex-wrap max-md:overflow-hidden">
          {/* Hamburger menu button - visible only on mobile */}
          <button
            onClick={onMenuClick}
            className="md:hidden flex-shrink-0 text-slate-500 hover:text-slate-700 hover:bg-slate-100 p-2 rounded-lg transition-all duration-150"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* The brand is on screen once: in the sidebar whenever it is docked
              and expanded, else here. Next to all the buttons a small screen has
              room for the logo only. */}
          <h1
            className={`text-2xl font-heading font-bold text-slate-900 truncate ${
              isSidebarCollapsed ? '' : 'md:hidden'
            }`}
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#d4490a] text-white xl:hidden">
              <ChefHat className="h-5 w-5" aria-hidden />
            </span>
            <span className="max-xl:sr-only">{t('app.name')}</span>
          </h1>
        </div>

        {/* Where it gets tight the name of the branch gives way, not the logout button. */}
        <div className="flex min-w-0 items-center gap-0.5 sm:gap-2 lg:gap-3 [&>*:not(:first-child)]:shrink-0">
          {/* v2.8.88: branch picker (UI-only this PR; hides when not
              multi-branch). Sits left of LanguageSwitcher so it's
              prominent on desktop. */}
          <BranchPicker />

          {/* Language Switcher */}
          <LanguageSwitcher />

          {/* Mağaza (store hub) — add-ons + hardware + orders. ADMIN/MANAGER
              only; moved here from the sidebar so it's reachable anywhere.
              Hidden entirely for demo-tenant sessions — the store hub is
              nothing but real-money purchases, which the backend 403s
              (DEMO_PAYMENT_BLOCKED) for the shared demo tenant. */}
          {!demoMode && (user?.role === 'ADMIN' || user?.role === 'MANAGER') && (
            <Link
              to="/admin/store"
              aria-label={t('hummytummy.storeHub.title', { defaultValue: 'Mağaza' })}
              title={t('hummytummy.storeHub.title', { defaultValue: 'Mağaza' })}
              className="flex items-center justify-center text-slate-500 hover:text-slate-700 hover:bg-slate-100 p-2 rounded-lg transition-all duration-150"
            >
              <Store className="h-5 w-5" />
            </Link>
          )}

          {/* Talk to a person: phone, call-back, help center */}
          <HeaderSupportButton />

          {/* Notification Center */}
          <div data-tour="notifications">
            <NotificationCenter />
          </div>

          {/* Mascot Button - hidden on very small screens, and next to the docked
              sidebar of a tablet, to preserve logout */}
          <div className="hidden sm:block md:hidden lg:block">
            <MascotButton />
          </div>

          {/* User Profile */}
          <Link
            to="/profile"
            className="flex items-center gap-3 hover:bg-slate-50 px-1 sm:px-2 lg:px-3 py-2 rounded-lg transition-all duration-150 border border-transparent hover:border-slate-200 shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary-500/10 to-primary-500/5 ring-1 ring-primary-500/20 flex items-center justify-center flex-shrink-0">
              <User className="h-4 w-4 text-primary-600" />
            </div>
            {/* Name + role only from xl up. The sidebar is docked (256px) from md
                on, so a tablet's header has 500-770px to work with, and this
                block plus the logout label push the cluster past the right
                edge, where the shell clips it and the logout button becomes
                unclickable. */}
            <div className="hidden xl:block">
              <p className="text-sm font-medium text-slate-900">
                {user?.firstName} {user?.lastName}
              </p>
              <p className="text-xs text-slate-500 capitalize">
                {user?.role.replace('_', ' ')}
              </p>
            </div>
          </Link>

          {/* Desktop logout button (with label) */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => logout()}
            isLoading={isPending}
            className="hidden xl:flex text-slate-600 hover:text-slate-900"
          >
            <LogOut className="h-4 w-4 mr-2" />
            {t('app.logout')}
          </Button>

          {/* Mobile/tablet logout button - icon only */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => logout()}
            isLoading={isPending}
            className="xl:hidden p-2"
            aria-label={t('app.logout')}
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
};

export default Header;
