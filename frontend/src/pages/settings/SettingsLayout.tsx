import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Settings, Monitor, Plug, Webhook, ChevronsUpDown, X, QrCode, FileText, Palette, CalendarClock, Truck, MessageSquare, KeyRound, Clock, CalendarDays, Database, Sparkles } from 'lucide-react';
import { useSubscription } from '../../contexts/SubscriptionContext';
import type { PlanFeatures } from '../../types';

interface SettingsNavItem {
  to: string;
  icon: typeof Settings;
  label: string;
  // v2.8.91: gate sub-nav items the same way the top-level Sidebar
  // gates its sections. Hide-not-403: if the tenant doesn't have the
  // feature/integration the item disappears from the nav. Direct URL
  // entry is still wrapped in <FeatureGate /> in App.tsx so the user
  // sees an UpsellCard instead of an empty page.
  gate?: {
    feature?: keyof PlanFeatures;
    integration?: { domain: string; vendor?: string };
    /**
     * How `feature` and `integration` combine when BOTH are set.
     * `'all'` (default) requires both — unchanged pre-existing
     * behavior for every other gated item. `'any'` shows the item
     * when EITHER is granted — used for delivery, where a plan
     * feature and the purchasable add-on unlock the same page.
     */
    mode?: 'all' | 'any';
  };
}

const SettingsLayout = () => {
  const { t } = useTranslation(['settings', 'common']);
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { hasFeature, hasIntegration } = useSubscription();

  const allSettingsNavItems: SettingsNavItem[] = [
    // v3.0.5: "Abonelik" tab removed — it duplicated the top-level Plan &
    // Erişim page (/admin/plan). Billing detail (invoices / cancel) is reached
    // from there via /subscription/manage.
    { to: '/admin/settings/pos', icon: Monitor, label: t('pos') },
    { to: '/admin/settings/qr-menu', icon: QrCode, label: t('nav.qrMenu') },
    { to: '/admin/settings/reports', icon: FileText, label: t('nav.reports') },
    {
      to: '/admin/settings/branding',
      icon: Palette,
      label: t('nav.branding'),
      gate: { feature: 'customBranding' },
    },
    {
      to: '/admin/settings/integrations',
      icon: Plug,
      label: t('integrationsLabel'),
      gate: { feature: 'apiAccess' },
    },
    {
      // v3.0.6: Webhooks moved here from a top-level sidebar item — it's an
      // enterprise/developer feature (apiAccess-gated), so it belongs in
      // Settings next to Integrations rather than the main nav. Desktop app
      // went the other way (Settings tab → standalone /admin/desktop sidebar).
      to: '/admin/settings/webhooks',
      icon: Webhook,
      label: t('webhooks'),
      gate: { feature: 'apiAccess' },
    },
    {
      // Phase 7: Partner Display API keys — same "API & Integrations" grouping
      // as Integrations/Webhooks, gated on the externalDisplay plan feature.
      to: '/admin/settings/partner-keys',
      icon: KeyRound,
      label: t('nav.partnerKeys'),
      gate: { feature: 'externalDisplay' },
    },
    {
      to: '/admin/settings/reservations',
      icon: CalendarClock,
      label: t('nav.reservations'),
      gate: { feature: 'reservationSystem' },
    },
    {
      // Moved out of the Ekip/Personnel page — shift templates + weekly
      // schedule are branch-configuration, so they live in Settings
      // (branch-scoped via the active-branch selector).
      to: '/admin/settings/shifts',
      icon: Clock,
      label: t('nav.shifts', 'Vardiya Şablonları'),
      gate: { feature: 'personnelManagement' },
    },
    {
      to: '/admin/settings/schedule',
      icon: CalendarDays,
      label: t('nav.schedule', 'Program'),
      gate: { feature: 'personnelManagement' },
    },
    {
      to: '/admin/settings/sms',
      icon: MessageSquare,
      label: t('nav.sms'),
      gate: { integration: { domain: 'sms' } },
    },
    {
      to: '/admin/settings/online-orders',
      icon: Truck,
      label: t('nav.onlineOrders'),
      // Delivery access = plan feature OR the delivery add-on grant —
      // an add-on-only (BASIC) tenant must see this item too.
      gate: {
        feature: 'deliveryIntegration',
        integration: { domain: 'delivery' },
        mode: 'any',
      },
    },
    { to: '/admin/settings/assistants', icon: Sparkles, label: t('nav.assistants') },
    { to: '/admin/settings/account', icon: Database, label: t('nav.accountData') },
  ];

  const settingsNavItems = allSettingsNavItems.filter((item) => {
    if (!item.gate) return true;
    const { feature, integration, mode = 'all' } = item.gate;
    const featurePasses = feature ? hasFeature(feature) : undefined;
    const integrationPasses = integration
      ? hasIntegration(integration.domain, integration.vendor)
      : undefined;
    // `mode: 'any'` (both feature + integration set) shows the item when
    // EITHER passes; default 'all' requires every present gate to pass —
    // unchanged behavior for every item that only sets one of the two.
    if (mode === 'any' && feature && integration) {
      return Boolean(featurePasses) || Boolean(integrationPasses);
    }
    if (feature && !featurePasses) return false;
    if (integration && !integrationPasses) return false;
    return true;
  });

  const handleNavClick = () => {
    setIsMobileMenuOpen(false);
  };

  // `tourAnchor`: whether this copy carries data-tour="settings-nav".
  // SettingsNav renders TWICE (always-mounted mobile drawer + desktop
  // sidebar). react-joyride resolves its target via the FIRST querySelector
  // match and requires it to be visible — when the drawer copy (display:none
  // on ≥lg) carried the attribute too, the admin tour's settings step hit
  // TARGET_NOT_FOUND forever. Only the desktop copy may carry the anchor.
  const SettingsNav = ({ tourAnchor = false }: { tourAnchor?: boolean }) => (
    <nav className="space-y-1" data-tour={tourAnchor ? 'settings-nav' : undefined}>
      {settingsNavItems.map((item) => {
        const isActive = location.pathname === item.to || location.pathname.startsWith(item.to);
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={handleNavClick}
            className={`flex min-h-11 items-center gap-3 rounded-btn px-4 text-sm font-semibold transition-colors ${
              isActive ? 'bg-primary-100 text-primary-800' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <item.icon className={`h-5 w-5 flex-shrink-0 ${isActive ? 'text-primary-400' : 'text-slate-500'}`} />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  // Find current page label for mobile header
  const currentPage = settingsNavItems.find(item => location.pathname === item.to);
  const CurrentIcon = currentPage?.icon ?? Settings;

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
      {/* The open section, and the way to the others, on a narrow screen */}
      <button
        type="button"
        onClick={() => setIsMobileMenuOpen(true)}
        className="sheet flex min-h-12 shrink-0 items-center justify-between gap-3 px-4 font-semibold text-slate-900 lg:hidden"
      >
        <span className="flex items-center gap-3">
          <CurrentIcon className="h-5 w-5 text-slate-500" />
          {currentPage?.label || t('title')}
        </span>
        <ChevronsUpDown className="h-5 w-5 text-slate-500" />
      </button>

      {/* Mobile Drawer Overlay */}
      {isMobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-slate-900/60 z-40"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Mobile Drawer */}
      <div
        className={`lg:hidden fixed inset-y-0 left-0 w-80 max-w-[85vw] rounded-r-3xl bg-white z-50 transform transition-transform duration-300 ease-out ${
          isMobileMenuOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between p-4">
          <span className="font-heading text-xl font-extrabold text-slate-900">{t('title')}</span>
          <button
            type="button"
            aria-label={t('common:app.close')}
            onClick={() => setIsMobileMenuOpen(false)}
            className="rounded-btn p-2 text-slate-600 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="h-[calc(100%-72px)] overflow-y-auto px-3 pb-4">
          <SettingsNav />
        </div>
      </div>

      {/* Desktop list — the only copy carrying the tour anchor */}
      <div className="sheet sticky top-0 hidden w-60 shrink-0 p-2 lg:block">
        <SettingsNav tourAnchor />
      </div>

      {/* Settings Content */}
      <div className="min-w-0 flex-1">
        <Outlet />
      </div>
    </div>
  );
};

export default SettingsLayout;
