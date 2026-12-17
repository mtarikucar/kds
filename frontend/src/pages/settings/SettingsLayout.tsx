import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Settings, Monitor, Plug, Webhook, Menu, X, QrCode, FileText, Palette, CalendarClock, Truck, MessageSquare, KeyRound, Clock, CalendarDays, Database } from 'lucide-react';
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
  const { t } = useTranslation('settings');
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
  // SidebarContent renders TWICE (always-mounted mobile drawer + desktop
  // sidebar). react-joyride resolves its target via the FIRST querySelector
  // match and requires it to be visible — when the drawer copy (display:none
  // on ≥lg) carried the attribute too, the admin tour's settings step hit
  // TARGET_NOT_FOUND forever. Only the desktop copy may carry the anchor.
  const SidebarContent = ({ tourAnchor = false }: { tourAnchor?: boolean }) => (
    <>
      <div className="mb-4">
        <div className="flex items-center gap-2">
          <Settings className="h-5 w-5 text-slate-600" />
          <h2 className="text-base font-heading font-semibold text-slate-900">{t('title')}</h2>
        </div>
      </div>

      <nav className="space-y-0.5" data-tour={tourAnchor ? 'settings-nav' : undefined}>
        {settingsNavItems.map((item) => {
          const isActive = location.pathname === item.to ||
            (item.to !== '/admin/settings/subscription' && location.pathname.startsWith(item.to));
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={handleNavClick}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
                isActive
                  ? 'bg-primary-50 text-primary-700 font-medium'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <item.icon className={`h-4 w-4 flex-shrink-0 ${
                isActive ? 'text-primary-600' : 'text-slate-400'
              }`} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </>
  );

  // Find current page label for mobile header
  const currentPage = settingsNavItems.find(item => location.pathname === item.to);

  return (
    <div className="h-full flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <div className="lg:hidden flex items-center justify-between p-4 border-b border-slate-200/60 bg-white">
        <div className="flex items-center gap-2">
          <Settings className="h-5 w-5 text-slate-700" />
          <span className="font-semibold text-slate-900">
            {currentPage?.label || t('title')}
          </span>
        </div>
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
        >
          <Menu className="h-6 w-6" />
        </button>
      </div>

      {/* Mobile Drawer Overlay */}
      {isMobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-40"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Mobile Drawer */}
      <div
        className={`lg:hidden fixed inset-y-0 left-0 w-80 max-w-[85vw] bg-slate-50 z-50 transform transition-transform duration-300 ease-out ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between p-4 border-b border-slate-200/60">
          <span className="font-semibold text-slate-900">{t('title')}</span>
          <button
            onClick={() => setIsMobileMenuOpen(false)}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto h-[calc(100%-60px)]">
          <SidebarContent />
        </div>
      </div>

      {/* Desktop Sidebar — the only copy carrying the tour anchor */}
      <div className="hidden lg:block w-52 bg-slate-50/50 border-r border-slate-200/60 p-4 flex-shrink-0">
        <SidebarContent tourAnchor />
      </div>

      {/* Settings Content */}
      <div className="flex-1 overflow-y-auto bg-white">
        <Outlet />
      </div>
    </div>
  );
};

export default SettingsLayout;
