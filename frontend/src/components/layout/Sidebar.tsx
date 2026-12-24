import { Link, NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChefHat, LayoutGrid, LogOut, Sparkles, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { UserRole } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { useLogout } from '../../features/auth/authApi';
import { useEnterDemo } from '../../features/demo';
import { usePendingReservationCount } from '../../features/reservations/reservationsApi';
import { cn } from '../../lib/utils';
import { activeItem, useNavigation, type NavItem } from './navItems';

const RESERVATIONS_PATH = '/admin/reservations';

function usePendingReservations() {
  const role = useAuthStore((state) => state.user?.role);
  const { hasFeature } = useSubscription();
  // Only poll for accounts that can see the item, so waiters and the kitchen
  // never fire the request.
  const enabled =
    (role === UserRole.ADMIN || role === UserRole.MANAGER) && hasFeature('reservationSystem');
  return usePendingReservationCount({ enabled }).data?.count ?? 0;
}

function PendingBadge({ item, className }: { item: NavItem; className: string }) {
  const { t } = useTranslation('common');
  const count = usePendingReservations();
  if (item.to !== RESERVATIONS_PATH || count === 0) return null;
  return (
    <span
      className={cn(
        'grid h-6 min-w-6 place-items-center rounded-full bg-amber-300 px-1.5 text-xs font-bold text-slate-900',
        className,
      )}
      aria-label={t('navigation.pendingReservations', {
        defaultValue: '{{count}} pending',
        count,
      })}
    >
      {count}
    </span>
  );
}

const useLabels = () => {
  const { t } = useTranslation('common');
  const full = (item: NavItem) => t(item.labelKey, { defaultValue: item.labelFallback ?? item.labelKey });
  return { full, short: (item: NavItem) => (item.shortKey ? t(item.shortKey, { defaultValue: full(item) }) : full(item)) };
};

/** The docked column: the screens of a working day, and a way to all the others. */
export const Rail = ({ onOpenMenu }: { onOpenMenu: () => void }) => {
  const { t } = useTranslation('common');
  const { rail } = useNavigation();
  const { short } = useLabels();
  const elsewhere = !activeItem(rail, useLocation().pathname);
  const tile = (active: boolean) =>
    cn(
      'relative flex min-h-[3.75rem] w-full max-h-[4.75rem] flex-1 [@media(max-height:820px)]:min-h-[3.1rem] shrink-0 flex-col items-center justify-center gap-1 rounded-[1.25rem] px-0 py-1.5 text-center text-xs font-medium leading-tight transition-colors',
      active
        ? 'bg-white font-bold text-slate-900 shadow-lg [&>svg]:text-primary-600'
        : 'text-white/80 hover:bg-white/10 hover:text-white',
    );

  return (
    <div className="z-20 hidden shrink-0 py-4 ps-4 md:flex">
      <div className="flex w-[7.25rem] flex-col rounded-[1.875rem] bg-gradient-to-b from-[#3a1a32] to-slate-900 p-2.5 text-white shadow-[inset_0_1px_#ffffff26,0_26px_44px_-18px_#2c122699]">
        <Link
          to="/dashboard"
          aria-label={t('app.name')}
          className="mx-auto mb-2 mt-1 grid h-12 w-12 shrink-0 place-items-center rounded-[1.125rem] bg-primary-600 shadow-[inset_0_2px_#ffffff40]"
        >
          <ChefHat className="h-6 w-6" aria-hidden />
        </Link>
        <nav className="scrollbar-hide flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {rail.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => tile(isActive)}>
              <item.icon className="h-5 w-5" aria-hidden />
              <span className="max-w-full break-words">{short(item)}</span>
              <PendingBadge item={item} className="absolute end-2 top-1" />
            </NavLink>
          ))}
        </nav>
        <button type="button" onClick={onOpenMenu} className={cn(tile(elsewhere), 'mt-1 flex-none')}>
          <LayoutGrid className="h-5 w-5" aria-hidden />
          {t('navigation.all', 'Tümü')}
        </button>
      </div>
    </div>
  );
};

/** The phone's bar: what a thumb needs during service. */
export const TabBar = ({ onOpenMenu }: { onOpenMenu: () => void }) => {
  const { t } = useTranslation('common');
  const { tabs } = useNavigation();
  const { short } = useLabels();
  const elsewhere = !activeItem(tabs, useLocation().pathname);
  const tab = (active: boolean) =>
    cn(
      'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-xs font-medium',
      active ? 'bg-white font-bold text-slate-900 [&>svg]:text-primary-600' : 'text-white/80',
    );

  return (
    <nav
      aria-label={t('navigation.main', 'Ana menü')}
      className="z-20 mx-2 mb-[max(0.5rem,env(safe-area-inset-bottom))] flex shrink-0 gap-1 rounded-[1.625rem] bg-gradient-to-b from-[#3a1a32] to-slate-900 p-1.5 shadow-xl md:hidden"
    >
      {tabs.map((item) => (
        <NavLink key={item.to} to={item.to} className={({ isActive }) => tab(isActive)}>
          <item.icon className="h-5 w-5" aria-hidden />
          <span className="max-w-full truncate">{short(item)}</span>
        </NavLink>
      ))}
      <button type="button" onClick={onOpenMenu} className={tab(elsewhere)}>
        <LayoutGrid className="h-5 w-5" aria-hidden />
        <span className="max-w-full truncate">{t('navigation.all', 'Tümü')}</span>
      </button>
    </nav>
  );
};

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Everything there is, grouped. A drawer at every width. */
const Sidebar = ({ isOpen, onClose }: SidebarProps) => {
  const { t } = useTranslation('common');
  const user = useAuthStore((state) => state.user);
  const demoMode = useAuthStore((state) => state.demoMode);
  const { sections } = useNavigation();
  const { full } = useLabels();
  const { mutate: logout, isPending: isLoggingOut } = useLogout();
  const { enterDemo, isPending: isEnteringDemo } = useEnterDemo();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // "Explore the demo" is offered to owners/managers (the accounts that get the
  // full app) and hidden once already in demo (the banner owns the exit there).
  const canExploreDemo =
    !demoMode && (user?.role === UserRole.ADMIN || user?.role === UserRole.MANAGER);

  return (
    <aside
      className={cn(
        'fixed inset-y-0 start-0 z-50 flex h-dvh w-[min(27rem,100vw)] flex-col bg-gradient-to-b from-[#3a1a32] to-slate-900 text-white shadow-2xl transition-all duration-300 ease-out sm:rounded-e-[2rem]',
        // Off screen, and out of the tab order with it.
        !isOpen && 'invisible ltr:-translate-x-full rtl:translate-x-full',
      )}
    >
      <div className="flex shrink-0 items-center gap-3 px-5 pb-3 pt-5">
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-primary-600 shadow-[inset_0_2px_#ffffff40]">
          <ChefHat className="h-6 w-6" aria-hidden />
        </span>
        <span className="font-heading text-2xl font-extrabold">{t('app.name')}</span>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="ms-auto grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20"
          aria-label={t('app.close')}
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4">
        {sections.map((section) => (
          <div key={section.id}>
            <h2 className="mb-2 px-2 text-base font-bold text-white/70">
              {t(section.labelKey, { defaultValue: section.labelFallback })}
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {section.visibleItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={onClose}
                  className={({ isActive }) =>
                    cn(
                      'relative flex min-h-14 items-center gap-2.5 rounded-[1.25rem] px-3.5 py-2 text-sm font-medium leading-tight transition-colors',
                      isActive
                        ? 'bg-white font-bold text-slate-900 [&>svg]:text-primary-600'
                        : 'bg-white/[.07] hover:bg-white/15',
                    )
                  }
                >
                  <item.icon className="h-5 w-5 shrink-0" aria-hidden />
                  <span className="min-w-0 break-words">{full(item)}</span>
                  <PendingBadge item={item} className="ms-auto" />
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="flex shrink-0 flex-wrap gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {canExploreDemo && (
          <button
            type="button"
            onClick={() => {
              onClose();
              enterDemo();
            }}
            disabled={isEnteringDemo}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-amber-300 px-4 font-semibold text-slate-900 hover:bg-amber-200 disabled:opacity-60"
          >
            <Sparkles className="h-5 w-5" aria-hidden />
            {t('demo.enter', { defaultValue: "Demo'yu keşfet" })}
          </button>
        )}
        <NavLink
          to="/profile"
          onClick={onClose}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-white/10 px-2 pe-4 hover:bg-white/20"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-300 font-heading font-extrabold uppercase text-slate-900">
            {user?.firstName?.[0]}
            {user?.lastName?.[0]}
          </span>
          <span className="truncate font-medium">
            {user?.firstName} {user?.lastName}
          </span>
        </NavLink>
        <button
          type="button"
          onClick={() => {
            onClose();
            logout();
          }}
          disabled={isLoggingOut}
          className="flex min-h-12 items-center gap-2 rounded-full bg-white/10 px-4 font-medium hover:bg-white/20 disabled:opacity-60"
        >
          <LogOut className="h-5 w-5" aria-hidden />
          {t('app.logout')}
        </button>
        {import.meta.env.VITE_APP_VERSION && (
          <p className="w-full text-center text-xs text-white/60">
            v{import.meta.env.VITE_APP_VERSION.replace('v', '')}
          </p>
        )}
      </div>
    </aside>
  );
};

export default Sidebar;
