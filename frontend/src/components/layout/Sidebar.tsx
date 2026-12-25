import { Link, NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChefHat, LayoutGrid, LogOut, Sparkles, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
        'grid h-6 min-w-6 place-items-center rounded-chip bg-amber-100 px-1.5 text-xs font-semibold text-amber-900',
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

const GAP = 4;

/**
 * As many of the items as the bar has room for, in their order. The open page
 * is always among them; what does not fit is in the full menu.
 */
function useFitting(items: NavItem[], activeTo?: string) {
  const bar = useRef<HTMLElement>(null);
  const widths = useRef(new Map<string, number>());
  const [room, setRoom] = useState(Infinity);
  const names = items.map((item) => item.to).join();
  const { i18n } = useTranslation();
  // Until every name has been measured all of them are drawn.
  const [measured, setMeasured] = useState('');
  const key = `${names}|${i18n?.language}`;

  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    if (measured !== key) {
      el.querySelectorAll<HTMLElement>('[data-to]').forEach((a) => widths.current.set(a.dataset.to!, a.offsetWidth));
      setMeasured(key);
    }
  }, [key, measured]);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setRoom(el.clientWidth));
    watch.observe(el);
    // The typeface arrives after the first measure and is a little wider.
    document.fonts?.ready.then(() => setMeasured(''));
    return () => watch.disconnect();
  }, []);

  if (measured !== key) return { bar, shown: items };
  const width = (to: string) => (widths.current.get(to) ?? 0) + GAP;
  let left = room - (activeTo ? width(activeTo) : 0);
  const shown = items.filter((item) => {
    if (item.to === activeTo) return true;
    left -= width(item.to);
    return left >= 0;
  });
  return { bar, shown };
}

/** The menu in the bar: the screens of a working day, and a way to all the others. */
export const TopNav = ({ onOpenMenu }: { onOpenMenu: () => void }) => {
  const { t } = useTranslation('common');
  const { rail } = useNavigation();
  const { short } = useLabels();
  const active = activeItem(rail, useLocation().pathname);
  const { bar, shown } = useFitting(rail, active?.to);
  const link = (on: boolean) =>
    cn(
      'flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-[0.9375rem] font-medium',
      on ? 'bg-slate-100 font-semibold text-primary-600' : 'text-slate-600 hover:text-slate-900',
    );

  return (
    <div className="relative hidden h-[3.75rem] min-w-0 items-center gap-1 md:flex">
      <Link to="/dashboard" aria-label={t('app.name')} className="me-3 flex items-center gap-2 text-lg font-semibold text-slate-900 xl:me-5">
        <ChefHat className="h-6 w-6 text-primary-600" aria-hidden />
        <span className="hidden xl:inline">{t('app.name')}</span>
      </Link>
      <nav ref={bar} aria-label={t('navigation.main', 'Ana menü')} className="flex min-w-0 flex-1 gap-1 overflow-hidden">
        {shown.map((item) => (
          <NavLink key={item.to} to={item.to} data-to={item.to} className={({ isActive }) => link(isActive)}>
            <item.icon className="h-[1.15rem] w-[1.15rem]" aria-hidden />
            {short(item)}
            <PendingBadge item={item} className="" />
          </NavLink>
        ))}
      </nav>
      <button type="button" onClick={onOpenMenu} className={link(!active)}>
        <LayoutGrid className="h-[1.15rem] w-[1.15rem]" aria-hidden />
        {t('navigation.all', 'Tümü')}
      </button>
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
      'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[0.8125rem]',
      active ? 'font-semibold text-primary-600' : 'text-slate-500',
    );

  return (
    <nav
      aria-label={t('navigation.main', 'Ana menü')}
      className="z-20 flex shrink-0 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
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
        'fixed inset-y-0 start-0 z-50 flex h-dvh w-[min(27rem,100vw)] flex-col bg-white text-slate-900 shadow-2xl transition-all duration-300 ease-out',
        // Off screen, and out of the tab order with it.
        !isOpen && 'invisible ltr:-translate-x-full rtl:translate-x-full',
      )}
    >
      <div className="flex shrink-0 items-center gap-3 px-5 pb-3 pt-5">
        <ChefHat className="h-6 w-6 text-primary-600" aria-hidden />
        <span className="text-xl font-semibold">{t('app.name')}</span>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="ms-auto grid h-11 w-11 place-items-center rounded-btn text-slate-600 hover:bg-slate-100"
          aria-label={t('app.close')}
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4">
        {sections.map((section) => (
          <div key={section.id}>
            <h2 className="mb-1 px-3 font-sans text-sm font-medium text-slate-500">
              {t(section.labelKey, { defaultValue: section.labelFallback })}
            </h2>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
              {section.visibleItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={onClose}
                  className={({ isActive }) =>
                    cn(
                      'relative flex min-h-12 items-center gap-2.5 rounded-lg px-3 py-1.5 text-[0.9375rem] font-medium leading-tight transition-colors',
                      isActive
                        ? 'bg-slate-100 font-semibold text-primary-600'
                        : 'text-slate-800 hover:bg-slate-50 [&>svg]:text-slate-500',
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

      <div className="flex shrink-0 flex-wrap gap-2 border-t border-slate-200 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {canExploreDemo && (
          <button
            type="button"
            onClick={() => {
              onClose();
              enterDemo();
            }}
            disabled={isEnteringDemo}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-btn bg-primary-50 px-4 font-semibold text-primary-700 hover:bg-primary-100 disabled:opacity-60"
          >
            <Sparkles className="h-5 w-5" aria-hidden />
            {t('demo.enter', { defaultValue: "Demo'yu keşfet" })}
          </button>
        )}
        <NavLink
          to="/profile"
          onClick={onClose}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-btn px-2 pe-4 hover:bg-slate-100"
        >
          <span className="avatar h-9 w-9 text-sm uppercase">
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
          className="flex min-h-12 items-center gap-2 rounded-btn px-4 font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-60"
        >
          <LogOut className="h-5 w-5" aria-hidden />
          {t('app.logout')}
        </button>
        {import.meta.env.VITE_APP_VERSION && (
          <p className="w-full text-center text-xs text-slate-400">
            v{import.meta.env.VITE_APP_VERSION.replace(/^(mobile-|v)/, '')}
          </p>
        )}
      </div>
    </aside>
  );
};

export default Sidebar;
