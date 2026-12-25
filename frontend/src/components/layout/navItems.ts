import { useMemo } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  ChefHat,
  Bike,
  UtensilsCrossed,
  Table,
  BarChart3,
  Settings,
  QrCode,
  MonitorSmartphone,
  UserCircle,
  CalendarCheck,
  UsersRound,
  Package,
  Wallet,
  Stethoscope,
  Network,
  PhoneIncoming,
  Download,
  CreditCard,
  TrendingUp,
} from 'lucide-react';
import { UserRole, PlanFeatures } from '../../types';
import { useAuthStore } from '../../store/authStore';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { isMissingInApp } from '../../features/nativeApp/appPages';
import { isNativeApp } from '../../lib/native/platform';

/**
 * The app's one navigation record: the rail, the full menu, the phone's tab
 * bar and the page title in the header all read it.
 *
 * Gating: each item carries `roles` and `gate?: { feature?, integration? }`.
 * What a person may not use is hidden, never shown to 403 on the click.
 */

export interface NavItem {
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  labelKey: string;
  labelFallback?: string;
  /** A shorter name for the narrow rail and the phone's tab bar. */
  shortKey?: string;
  roles: UserRole[];
  gate?: {
    feature?: keyof PlanFeatures;
    integration?: { domain: string; vendor?: string };
  };
}

export interface NavSection {
  id: string;
  labelKey: string;
  labelFallback: string;
  items: NavItem[];
  /** Reserved for sections that should never collapse (e.g. İşletme). */
  alwaysOpen?: boolean;
}

export const SECTIONS: NavSection[] = [
  {
    id: 'business',
    labelKey: 'navigation.sections.business',
    labelFallback: 'İşletme',
    alwaysOpen: true,
    items: [
      {
        to: '/dashboard',
        icon: LayoutDashboard,
        labelKey: 'navigation.dashboard',
        shortKey: 'navigation.short.dashboard',
        roles: [UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER, UserRole.KITCHEN, UserRole.COURIER],
      },
      {
        to: '/pos',
        icon: ShoppingCart,
        labelKey: 'navigation.pos',
        roles: [UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER],
        // v3.0.0 — hide POS for FREE plans (post-trial fallback). The
        // route itself is also wrapped in <FeatureGate feature="posAccess">;
        // hiding the nav prevents the dead-end click.
        gate: { feature: 'posAccess' },
      },
      {
        to: '/deliveries',
        icon: Bike,
        labelKey: 'navigation.deliveries',
        roles: [UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER, UserRole.COURIER],
      },
      {
        to: '/kitchen',
        icon: ChefHat,
        labelKey: 'navigation.kitchen',
        shortKey: 'navigation.short.kitchen',
        roles: [UserRole.ADMIN, UserRole.MANAGER, UserRole.KITCHEN],
      },
      {
        to: '/admin/grow',
        icon: TrendingUp,
        labelKey: 'navigation.grow',
        labelFallback: 'İşletmenizi büyütün',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        to: '/customers',
        icon: UserCircle,
        labelKey: 'navigation.customers',
        roles: [UserRole.ADMIN, UserRole.MANAGER, UserRole.WAITER],
      },
    ],
  },
  {
    id: 'menuAndTables',
    labelKey: 'navigation.sections.menuAndTables',
    labelFallback: 'Menü & Masa',
    items: [
      {
        to: '/admin/menu',
        icon: UtensilsCrossed,
        labelKey: 'navigation.menu',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        // Salon planı (canlı harita + düzenleyici) artık Masalar sayfasının
        // içinde bir mod — ayrı /admin/floor-plan sekmesi kaldırıldı.
        to: '/admin/tables',
        icon: Table,
        labelKey: 'navigation.tables',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        to: '/admin/qr-codes',
        icon: QrCode,
        labelKey: 'navigation.qrCodes',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        to: '/admin/kiosk',
        icon: MonitorSmartphone,
        labelKey: 'navigation.kiosk',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        to: '/admin/reservations',
        icon: CalendarCheck,
        labelKey: 'navigation.reservations',
        shortKey: 'navigation.short.reservations',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
        gate: { feature: 'reservationSystem' },
      },
    ],
  },
  {
    id: 'operation',
    labelKey: 'navigation.sections.operation',
    labelFallback: 'Operasyon',
    items: [
      {
        // Ekip: merged Users + Personnel. User-account management is available
        // to all plans; the personnel surfaces (Puantaj tab, performance in the
        // users table) gate themselves inside the page on personnelManagement.
        to: '/admin/team',
        icon: UsersRound,
        labelKey: 'navigation.team',
        labelFallback: 'Ekip',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        // The station tablet's ONLY navigation entry. The sidebar is the app's
        // single navigation record; without this line the kiosk is reachable
        // only by typing the URL.
        to: '/card-shift',
        icon: CreditCard,
        labelKey: 'navigation.cardShift',
        labelFallback: 'Kartlı Vardiya',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
        gate: { feature: 'cardShift' },
      },
      {
        to: '/admin/stock',
        icon: Package,
        labelKey: 'navigation.stock',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
        gate: { feature: 'inventoryTracking' },
      },
      {
        // Analitik & Raporlar birleşik bölümü — Raporlar + Analitik tek sayfada
        // grup anahtarıyla (bkz. ReportsAnalyticsPage).
        to: '/admin/reports',
        icon: BarChart3,
        labelKey: 'navigation.reportsAnalytics',
        shortKey: 'navigation.reports',
        labelFallback: 'Analitik & Raporlar',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
        gate: { feature: 'advancedReports' },
      },
      {
        // Finans: Nakit & ÖKC + Muhasebe + Fiş Kurtarma tek çatı (FinancePage).
        // Gate yok — kasa + fatura kesme yasal çekirdek, her planda.
        to: '/admin/finance',
        icon: Wallet,
        labelKey: 'navigation.finance',
        labelFallback: 'Finans',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      // Analitik: artık Raporlar ile birleşti (/admin/reports) — ayrı nav yok.
      // Paket Siparişleri: folded into the POS screen's "Paket Siparişleri"
      // panel — no separate nav entry.
      // Faturalar is now the "Faturalar" tab inside Muhasebe — no separate nav.
    ],
  },
  // 'Şubeler' left the sidebar (2026-07-22): switching lives on the
  // full-screen /branch-select (navbar "Şube değiştir" button), and the
  // device/network hub (/admin/branches) is linked from that screen.
  // 'Sistem Sağlığı' moved into the Ayarlar & Erişim group below.
  // 'Pazaryeri' moved out of the sidebar → top-bar "Mağaza" icon (Header.tsx)
  // → consolidated /admin/store hub (add-ons + hardware + orders tabs).
  {
    id: 'planAndAccess',
    labelKey: 'navigation.sections.planAndAccess',
    labelFallback: 'Ayarlar & Erişim',
    items: [
      {
        // Branch SWITCHING left the sidebar, but /admin/branches is also the
        // device + local-network hub — and it is NOT multiLocation-gated, so a
        // single-location tenant provisions its devices/bridges here. Keep a
        // device-focused entry (the multi-branch "Şubeleri Yönet" link on
        // /branch-select can't be reached by single-branch tenants).
        to: '/admin/branches',
        icon: Network,
        labelKey: 'navigation.devicesNetwork',
        labelFallback: 'Şube & cihazlar',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        to: '/admin/health',
        icon: Stethoscope,
        labelKey: 'navigation.health',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        to: '/admin/plan',
        icon: CreditCard,
        labelKey: 'navigation.planAndAccess',
        labelFallback: 'Plan & Erişim',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        // v3.0.6: Desktop app promoted from a buried Settings sub-tab to a
        // first-class sidebar destination (standalone /admin/desktop), sitting
        // next to Plan & Erişim. Webhooks moved the other way → Settings tab.
        to: '/admin/desktop',
        icon: Download,
        labelKey: 'navigation.desktopApp',
        labelFallback: 'Masaüstü Uygulaması',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        to: '/admin/settings',
        icon: Settings,
        labelKey: 'navigation.settings',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
      },
      {
        to: '/admin/caller-feed',
        icon: PhoneIncoming,
        labelKey: 'navigation.callerFeed',
        roles: [UserRole.ADMIN, UserRole.MANAGER],
        gate: { integration: { domain: 'caller' } },
      },
    ],
  },
];

/** What the rail keeps in reach, in order. Everything else is one tap away in the full menu. */
const RAIL = [
  '/dashboard',
  '/pos',
  '/kitchen',
  '/deliveries',
  '/admin/menu',
  '/admin/tables',
  '/admin/reservations',
  '/admin/reports',
  '/customers',
  '/admin/stock',
  '/admin/settings',
];
/** For whom the deliveries screen is daily work; everyone else finds it in the full menu. */
const DELIVERY_ROLES: string[] = [UserRole.COURIER, UserRole.WAITER];
const TAB_BAR_SIZE = 4;

export interface VisibleSection extends NavSection {
  visibleItems: NavItem[];
}

/** The navigation this person can use, already filtered by role and plan. */
export function useNavigation() {
  const role = useAuthStore((state) => state.user?.role);
  const { hasFeature, hasIntegration } = useSubscription();

  return useMemo(() => {
    const native = isNativeApp();
    const visible = (item: NavItem) =>
      !!role &&
      item.roles.includes(role as UserRole) &&
      (!native || !isMissingInApp(item.to)) &&
      (!item.gate?.feature || hasFeature(item.gate.feature)) &&
      (!item.gate?.integration ||
        hasIntegration(item.gate.integration.domain, item.gate.integration.vendor));

    const sections: VisibleSection[] = SECTIONS.map((section) => ({
      ...section,
      visibleItems: section.items.filter(visible),
    })).filter((section) => section.visibleItems.length > 0);
    const items = sections.flatMap((section) => section.visibleItems);
    const rail = RAIL.filter((to) => to !== '/deliveries' || DELIVERY_ROLES.includes(role ?? ''))
      .map((to) => items.find((item) => item.to === to))
      .filter((item): item is NavItem => !!item);

    return { sections, items, rail, tabs: rail.slice(0, TAB_BAR_SIZE) };
  }, [role, hasFeature, hasIntegration]);
}

/** The item whose page, or a page below it, is open. */
export const activeItem = (items: NavItem[], pathname: string) =>
  items.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));
