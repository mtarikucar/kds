import { useState, useEffect, useMemo, Suspense } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
// Code-split routes use lazyWithReload (not React.lazy) so an open tab
// recovers from a deploy that replaced the hashed chunk files: a stale-chunk
// import 404 triggers a one-shot reload onto the fresh index.html instead of
// a white screen. See utils/lazyWithReload.ts.
import { lazyWithReload } from "./utils/lazyWithReload";
import LoginPage from "./pages/auth/LoginPage";
import RegisterPage from "./pages/auth/RegisterPage";
import ForgotPasswordPage from "./pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "./pages/auth/ResetPasswordPage";
import VerifyEmailPage from "./pages/auth/VerifyEmailPage";

// SuperAdmin Pages (lazy-loaded)
const SuperAdminLoginPage = lazyWithReload(
  () => import("./pages/superadmin/SuperAdminLoginPage"),
);
const SuperAdmin2FAPage = lazyWithReload(
  () => import("./pages/superadmin/SuperAdmin2FAPage"),
);
const SuperAdminDashboardPage = lazyWithReload(
  () => import("./pages/superadmin/SuperAdminDashboardPage"),
);
const TenantsPage = lazyWithReload(
  () => import("./pages/superadmin/TenantsPage"),
);
const TenantDetailPage = lazyWithReload(
  () => import("./pages/superadmin/TenantDetailPage"),
);
const AllUsersPage = lazyWithReload(
  () => import("./pages/superadmin/AllUsersPage"),
);
const AuditLogsPage = lazyWithReload(
  () => import("./pages/superadmin/AuditLogsPage"),
);
const SuperAdminSettingsPage = lazyWithReload(
  () => import("./pages/superadmin/SuperAdminSettingsPage"),
);
const MarketplaceAdminPage = lazyWithReload(
  () => import("./pages/superadmin/MarketplaceAdminPage"),
);
const LegalDocumentsPage = lazyWithReload(
  () => import("./pages/superadmin/LegalDocumentsPage"),
);
const Print3dProductionPage = lazyWithReload(
  () => import("./pages/superadmin/Print3dProductionPage"),
);
import {
  SuperAdminLayout,
  SuperAdminProtectedRoute,
} from "./features/superadmin/components";

// (The marketing panel moved to the separate kds-marketing project.)
import ProfilePage from "./pages/profile/ProfilePage";
import FAQPage from "./pages/help/FAQPage";
import CustomersPage from "./pages/customers/CustomersPage";
import DeliveriesPage from "./pages/deliveries/DeliveriesPage";
import KioskPage from "./pages/kiosk/KioskPage";
import KioskSetupPage from "./pages/kiosk/KioskSetupPage";
import CustomerDetailPage from "./pages/customers/CustomerDetailPage";

// QR Menu Pages (lazy-loaded - customer-facing)
const QRMenuPage = lazyWithReload(() => import("./pages/qr-menu/QRMenuPage"));
const MenuBoardPage = lazyWithReload(() => import("./pages/menu-board/MenuBoardPage"));
const CartPage = lazyWithReload(() => import("./pages/qr-menu/CartPage"));
const OrderTrackingPage = lazyWithReload(
  () => import("./pages/qr-menu/OrderTrackingPage"),
);
const QrPaymentResultPage = lazyWithReload(
  () => import("./pages/qr-menu/QrPaymentResultPage"),
);
// Public PayTR Direkt API card page; reached from the checkout paymentLink.
const PaytrPaymentPage = lazyWithReload(
  () => import("./features/payments/paytr/PaytrPaymentPage"),
);
const LoyaltyPage = lazyWithReload(() => import("./pages/qr-menu/LoyaltyPage"));
const SubdomainQRMenuPage = lazyWithReload(
  () => import("./pages/qr-menu/SubdomainQRMenuPage"),
);
const SubdomainCartPage = lazyWithReload(
  () => import("./pages/qr-menu/SubdomainCartPage"),
);
const SubdomainOrdersPage = lazyWithReload(
  () => import("./pages/qr-menu/SubdomainOrdersPage"),
);
const SubdomainLoyaltyPage = lazyWithReload(
  () => import("./pages/qr-menu/SubdomainLoyaltyPage"),
);

import PortedRouteRedirect from "./marketing/PortedRouteRedirect";
import { FirstPaint } from "./prerender/firstPaint";

const LandingPage = lazyWithReload(() => import("./pages/LandingPage"));
const PricingPage = lazyWithReload(
  () => import("./pages/marketing/PricingPage"),
);
const IntegrationsPage = lazyWithReload(
  () => import("./pages/marketing/IntegrationsPage"),
);
const CorporatePage = lazyWithReload(
  () => import("./pages/marketing/CorporatePage"),
);
const PublicReservationPage = lazyWithReload(
  () => import("./pages/reservations/PublicReservationPage"),
);
const CustomerDisplayPage = lazyWithReload(
  () => import("./pages/customer-display/CustomerDisplayPage"),
);
const ReservationLookupPage = lazyWithReload(
  () => import("./pages/reservations/ReservationLookupPage"),
);
const TermsOfServicePage = lazyWithReload(
  () => import("./pages/legal/TermsOfServicePage"),
);
const PrivacyPolicyPage = lazyWithReload(
  () => import("./pages/legal/PrivacyPolicyPage"),
);
// Subscription checkout consent links to these three; without
// matching routes the new-tab open lands on the Next.js landing
// app, gets a locale prefix from next-intl, and 404s.
const KvkkPage = lazyWithReload(() => import("./pages/legal/KvkkPage"));
const DistanceSalesPage = lazyWithReload(
  () => import("./pages/legal/DistanceSalesPage"),
);
const RefundPolicyPage = lazyWithReload(
  () => import("./pages/legal/RefundPolicyPage"),
);
import DashboardPage from "./pages/DashboardPage";
import POSPage from "./pages/pos/POSPage";
import KitchenDisplayPage from "./pages/kitchen/KitchenDisplayPage";
// Admin Pages (lazy-loaded)
const MenuManagementPage = lazyWithReload(
  () => import("./pages/admin/MenuManagementPage"),
);
const ProductEditorPage = lazyWithReload(
  () => import("./pages/admin/ProductEditorPage"),
);
const TableManagementPage = lazyWithReload(
  () => import("./pages/admin/TableManagementPage"),
);
const TeamPage = lazyWithReload(() => import("./pages/admin/TeamPage"));
const QRManagementPage = lazyWithReload(
  () => import("./pages/admin/QRManagementPage"),
);
const ReportsAnalyticsPage = lazyWithReload(
  () => import("./pages/admin/ReportsAnalyticsPage"),
);
const StockPage = lazyWithReload(() => import("./pages/admin/StockPage"));
const CardShiftStationPage = lazyWithReload(
  () => import("./pages/personnel/CardShiftStationPage"),
);
const FinancePage = lazyWithReload(() => import("./pages/admin/FinancePage"));
const ReservationsPage = lazyWithReload(
  () => import("./pages/admin/ReservationsPage"),
);

// Onboarding (lazy-loaded)
const DemoEntryPage = lazyWithReload(() => import("./pages/onboarding/DemoEntryPage"));
const QuickSetupPage = lazyWithReload(
  () => import("./pages/onboarding/QuickSetupPage"),
);
const WelcomePage = lazyWithReload(
  () => import("./pages/onboarding/WelcomePage"),
);

// Full-screen branch switcher (lazy-loaded) — also the forced first-entry
// selection screen (BranchSelectionGate). Outside Layout on purpose.
const BranchSelectPage = lazyWithReload(
  () => import("./features/branches/BranchSelectPage"),
);

// Subscription & Settings Pages (lazy-loaded)
const RenewalPage = lazyWithReload(
  () => import("./features/licensing/RenewalPage"),
);
const PaymentResultPage = lazyWithReload(
  () => import("./pages/subscription/PaymentResultPage"),
);
const SettingsLayout = lazyWithReload(
  () => import("./pages/settings/SettingsLayout"),
);
const AccountDataSettingsPage = lazyWithReload(
  () => import("./pages/settings/AccountDataSettingsPage"),
);
const AssistantsSettingsPage = lazyWithReload(
  () => import("./pages/settings/AssistantsSettingsPage"),
);
const ConnectAssistantPage = lazyWithReload(
  () => import("./pages/onboarding/ConnectAssistantPage"),
);
const POSSettingsPage = lazyWithReload(
  () => import("./pages/settings/POSSettingsPage"),
);
const QRMenuSettingsPage = lazyWithReload(
  () => import("./pages/settings/QRMenuSettingsPage"),
);
const ReportsSettingsPage = lazyWithReload(
  () => import("./pages/settings/ReportsSettingsPage"),
);
const BrandingSettingsPage = lazyWithReload(
  () => import("./pages/settings/BrandingSettingsPage"),
);
const IntegrationsSettingsPage = lazyWithReload(
  () => import("./pages/settings/IntegrationsSettingsPage"),
);
const DesktopAppSettingsPage = lazyWithReload(
  () => import("./pages/settings/DesktopAppSettingsPage"),
);
const ReservationSettingsPage = lazyWithReload(
  () => import("./pages/settings/ReservationSettingsPage"),
);
const ShiftTemplatesSettingsPage = lazyWithReload(
  () => import("./pages/settings/ShiftTemplatesSettingsPage"),
);
const ScheduleSettingsPage = lazyWithReload(
  () => import("./pages/settings/ScheduleSettingsPage"),
);
const DeliveryPlatformsSettingsPage = lazyWithReload(
  () => import("./pages/settings/DeliveryPlatformsSettingsPage"),
);
const SmsSettingsPage = lazyWithReload(
  () => import("./pages/settings/SmsSettingsPage"),
);
// v3.7.0 — 3D baskı figür hizmeti sihirbazı. lazyWithReload (React.lazy
// DEĞİL) kullanılıyor ki bir deploy hashed chunk'ları değiştirdiğinde eski
// bundle'da açık kalan bir sekme beyaz ekran yerine tek seferlik reload ile
// kurtulsun — bkz. utils/lazyWithReload.ts.
const Print3dWizardPage = lazyWithReload(
  () => import("./features/print3d/Print3dWizardPage"),
);
import Layout from "./components/layout/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
// HummyTummy Phase 3–12 admin screens.
import StoreHubPage from "./features/store/StoreHubPage";
import HardwareOrderDetailPage from "./features/hardware-store/HardwareOrderDetailPage";
import ProductDetailPage from "./features/hardware-store/ProductDetailPage";
import BecomeScreenPage from "./features/screens/BecomeScreenPage";
import { usePageLook } from "./lib/look";
import { useScreenAlive } from "./features/screens/screensApi";
import GrowPage from "./features/growth/GrowPage";
import BranchesPage from "./features/branches/BranchesPage";
import BranchDetailPage from "./features/branches/BranchDetailPage";
import HealthPage from "./features/health/HealthPage";
import WebhooksPage from "./features/webhooks/WebhooksPage";
import PartnerKeysPage from "./features/partner-keys/PartnerKeysPage";
import CallerFeedPage from "./features/caller/CallerFeedPage";
import LicenseRedirect from "./features/licensing/LicenseRedirect";
import FeatureGate from "./components/subscriptions/FeatureGate";
import UpsellCard from "./components/subscriptions/UpsellCard";
import ArrivalHost from "./features/arrival/ArrivalHost";
import { UpdateDialog } from "./components/UpdateDialog";
import { useAutoUpdate } from "./hooks/useAutoUpdate";
import { useBranchChangeInvalidation } from "./hooks/useBranchChangeInvalidation";
import { useBranchScopeFallback } from "./hooks/useBranchScopeFallback";
import { useNotificationSocket } from "./features/notifications/notificationsApi";
import { useAuthStore } from "./store/authStore";
import { useBranchScopeStore } from "./store/branchScopeStore";
import { UserRole } from "./types";
import MenuSkeleton from "./components/qr-menu/MenuSkeleton";
import { detectSubdomain } from "./utils/subdomain";
import { isNativeApp } from "./lib/native/platform";
import { isMissingInApp } from "./features/nativeApp/appPages";
import NotInApp from "./features/nativeApp/NotInApp";

function App() {
  const { pathname } = useLocation();
  const [showUpdateDialog, setShowUpdateDialog] = useState(false);
  const isAuthenticated = useAuthStore((state) => !!state.accessToken);
  const user = useAuthStore((state) => state.user);

  // v3.0.0 — hydrate the branch scope every time the persisted user
  // changes. Cross-store side effects live HERE (component effect),
  // not inside authStore.set — the audit's High finding #9 closed.
  useEffect(() => {
    useBranchScopeStore.getState().hydrateFromUser(user);
  }, [user]);

  // v3.0.0 — invalidate every TanStack Query when the active branch changes so
  // stale data from the previous branch can't show up for the staleTime window.
  // Extracted to a unit-tested hook (useBranchChangeInvalidation).
  useBranchChangeInvalidation();

  // v3.1.x safety net — if the active branch can't be resolved from the
  // login/profile response (owner ADMIN/MANAGER with a null primaryBranchId),
  // fetch the tenant's branches and auto-select the first active one so the
  // api-client never hard-rejects every branch-scoped request (blank KDS /
  // generic "failed" toasts on everything).
  useBranchScopeFallback();
  useScreenAlive();
  usePageLook();

  // Detect subdomain access
  const subdomainInfo = useMemo(() => detectSubdomain(), []);

  // Auto-update hook - check for updates on app startup
  const updateState = useAutoUpdate(true);

  // Initialize WebSocket for real-time notifications (hook must be called unconditionally)
  useNotificationSocket();

  // Show update dialog when update is available
  if (updateState.available && !showUpdateDialog) {
    setShowUpdateDialog(true);
  }

  const handleUpdate = () => {
    updateState.downloadAndInstall();
  };

  const handleDismiss = () => {
    setShowUpdateDialog(false);
  };

  // Subdomain access - only show QR menu routes
  if (subdomainInfo.isSubdomainAccess && subdomainInfo.subdomain) {
    return (
      <Suspense fallback={<MenuSkeleton />}>
        <Routes>
          <Route
            path="/"
            element={
              <SubdomainQRMenuPage subdomain={subdomainInfo.subdomain} />
            }
          />
          <Route
            path="/cart"
            element={<SubdomainCartPage subdomain={subdomainInfo.subdomain} />}
          />
          <Route
            path="/orders"
            element={
              <SubdomainOrdersPage subdomain={subdomainInfo.subdomain} />
            }
          />
          <Route
            path="/loyalty"
            element={
              <SubdomainLoyaltyPage subdomain={subdomainInfo.subdomain} />
            }
          />
          <Route
            path="/payment-result"
            element={
              <QrPaymentResultPage subdomain={subdomainInfo.subdomain} />
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    );
  }

  // The phone app opens on the panel, not on the public site.
  if (isNativeApp() && pathname === "/") return <Navigate to="/dashboard" replace />;
  if (isNativeApp() && isMissingInApp(pathname)) {
    return pathname.startsWith("/register") ? <Navigate to="/login" replace /> : <NotInApp />;
  }

  return (
    <>
      <Suspense
        fallback={window.location.pathname.startsWith("/qr-menu/") ? <MenuSkeleton /> : <FirstPaint />}
      >
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/fiyatlandirma" element={<PricingPage />} />
          {/* Served by the content app at /tr/ozellikler and /tr/cozumler, where
              they are statically rendered and readable by crawlers. nginx 301s these
              paths, but only for requests that actually leave the browser —
              react-router would otherwise keep an in-session visitor on the old
              client-rendered copies. See PortedRouteRedirect. */}
          <Route path="/ozellikler" element={<PortedRouteRedirect />} />
          <Route path="/ozellikler/:slug" element={<PortedRouteRedirect />} />
          <Route path="/cozumler" element={<PortedRouteRedirect />} />
          <Route path="/cozumler/:slug" element={<PortedRouteRedirect />} />
          <Route path="/entegrasyonlar" element={<IntegrationsPage />} />
          <Route path="/kurumsal" element={<CorporatePage />} />
          <Route path="/login" element={<LoginPage />} />
          {/* Opened on a tablet or TV to make it a kitchen screen / waiter tablet. */}
          <Route path="/ekran" element={<BecomeScreenPage />} />
          {/* Customer-facing second screen; fed by the POS over a
          BroadcastChannel in the same browser/app, so it needs no login. */}
          <Route path="/customer-display" element={<CustomerDisplayPage />} />
          <Route path="/register" element={<RegisterPage />} />
          {/* Try the product without an account (shared demo restaurant). */}
          <Route path="/demo" element={<DemoEntryPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/terms" element={<TermsOfServicePage />} />
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          {/* Subscription checkout (CheckoutPage.tsx) opens these in a new
          tab; paths must match the docLink hrefs there exactly. */}
          <Route path="/legal/kvkk" element={<KvkkPage />} />
          <Route path="/legal/distance-sales" element={<DistanceSalesPage />} />
          <Route path="/legal/refund-policy" element={<RefundPolicyPage />} />
          <Route path="/pay/:sessionId" element={<PaytrPaymentPage />} />
          {/* Self-order kiosk: device-paired, no staff login. */}
          <Route path="/kiosk" element={<KioskPage />} />
          <Route path="/qr-menu/:tenantId" element={<QRMenuPage />} />
          {/* TV menu board (dijital menü panosu): public, no login. */}
          <Route path="/menu-board/:tenantId" element={<MenuBoardPage />} />
          <Route path="/qr-menu/:tenantId/cart" element={<CartPage />} />
          <Route
            path="/qr-menu/:tenantId/orders"
            element={<OrderTrackingPage />}
          />
          <Route path="/qr-menu/:tenantId/loyalty" element={<LoyaltyPage />} />
          <Route
            path="/qr-menu/:tenantId/payment-result"
            element={<QrPaymentResultPage />}
          />
          <Route
            path="/reserve/:tenantId"
            element={<PublicReservationPage />}
          />
          <Route
            path="/reserve/:tenantId/lookup"
            element={<ReservationLookupPage />}
          />

          {/* Onboarding completion (full-screen, no app chrome) — the
          ProfileCompletionGate routes social signups missing a phone here. */}
          <Route
            path="/welcome"
            element={
              <ProtectedRoute>
                <WelcomePage />
              </ProtectedRoute>
            }
          />

          {/* Quick setup (full-screen): business type → menu → tables →
          test order. New owners land here right after sign-up. */}
          <Route
            path="/setup"
            element={
              <ProtectedRoute>
                <QuickSetupPage />
              </ProtectedRoute>
            }
          />

          {/* Where an AI assistant sends its user to allow access. */}
          <Route
            path="/connect-assistant"
            element={
              <ProtectedRoute>
                <ConnectAssistantPage />
              </ProtectedRoute>
            }
          />

          {/* Branch switcher (full-screen, no app chrome) — navbar "Şube
          değiştir" lands here; BranchSelectionGate forces it on first entry
          when a multi-branch user has no cached selection. */}
          <Route
            path="/branch-select"
            element={
              <ProtectedRoute>
                <BranchSelectPage />
              </ProtectedRoute>
            }
          />

          {/* Protected Routes - All authenticated users */}
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/help" element={<FAQPage />} />
          </Route>

          {/* Protected Routes - ADMIN, MANAGER, WAITER */}
          <Route
            element={
              <ProtectedRoute
                allowedRoles={[
                  UserRole.ADMIN,
                  UserRole.MANAGER,
                  UserRole.WAITER,
                ]}
              >
                <Layout />
              </ProtectedRoute>
            }
          >
            {/* POS is FREE core — `feature.posAccess` is granted to every
            tenant unconditionally (FREE_BASELINE_GRANTS). Nothing sells it, so
            the gate only ever closes when ops suppress the capability for one
            tenant (abuse handling); the fallback says exactly that instead of
            offering a product that does not exist. */}
            <Route
              path="/pos"
              element={
                <FeatureGate feature="posAccess" fallback={<UpsellCard freeCore />}>
                  <POSPage />
                </FeatureGate>
              }
            />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/customers/:id" element={<CustomerDetailPage />} />
          </Route>

          {/* Paket servis board (staff) and courier runs (COURIER) */}
          <Route
            element={
              <ProtectedRoute
                allowedRoles={[
                  UserRole.ADMIN,
                  UserRole.MANAGER,
                  UserRole.WAITER,
                  UserRole.COURIER,
                ]}
              >
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/deliveries" element={<DeliveriesPage />} />
          </Route>

          {/* Protected Routes - ADMIN, MANAGER, KITCHEN */}
          <Route
            element={
              <ProtectedRoute
                allowedRoles={[
                  UserRole.ADMIN,
                  UserRole.MANAGER,
                  UserRole.KITCHEN,
                ]}
              >
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/kitchen" element={<KitchenDisplayPage />} />
          </Route>

          {/* Protected Routes - ADMIN, MANAGER only (Admin pages) */}
          <Route
            element={
              <ProtectedRoute allowedRoles={[UserRole.ADMIN, UserRole.MANAGER]}>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/admin/menu" element={<MenuManagementPage />} />
            <Route
              path="/admin/menu/products/new"
              element={<ProductEditorPage />}
            />
            <Route
              path="/admin/menu/products/:productId/edit"
              element={<ProductEditorPage />}
            />
            <Route path="/admin/tables" element={<TableManagementPage />} />
            {/* Salon planı ve düzenleyicisi Masalar sayfasının kendisi. */}
            <Route
              path="/admin/floor-plan"
              element={<Navigate to="/admin/tables" replace />}
            />
            {/* Ekip (merged Users + Personnel). Old paths redirect. */}
            <Route path="/admin/team" element={<TeamPage />} />
            <Route
              path="/admin/users"
              element={<Navigate to="/admin/team" replace />}
            />
            {/* Kartlı Vardiya kiosk — runs on the same ADMIN/MANAGER session
            (no device-token rail yet, §9/1); the page locks itself on idle. */}
            <Route
              path="/card-shift"
              element={
                <FeatureGate
                  feature="cardShift"
                  fallback={
                    <UpsellCard
                      addOnCode="module_personnel_card_shift"
                      featureKey="cardShift"
                    />
                  }
                >
                  <CardShiftStationPage />
                </FeatureGate>
              }
            />
            <Route path="/admin/qr-codes" element={<QRManagementPage />} />
            <Route path="/admin/kiosk" element={<KioskSetupPage />} />
            {/* Page-root FeatureGate: direct URL access shows an upsell
            instead of a 403. Each fallback names the à-la-carte product that
            actually unlocks the screen (see backend
            marketplace/alacarte-catalog.const.ts) so the card can quote the
            module's real, day-prorated price. */}
            {/* Analitik + Raporlar birleşik sayfası (grup anahtarlı). */}
            <Route
              path="/admin/reports"
              element={
                <FeatureGate
                  feature="advancedReports"
                  fallback={
                    <UpsellCard
                      addOnCode="plan_standard"
                      featureKey="advancedReports"
                    />
                  }
                >
                  <ReportsAnalyticsPage />
                </FeatureGate>
              }
            />
            {/* Satın Alma + Reçete & Maliyet folded into the unified Stok
                page (/admin/stock). Old paths redirect. */}
            <Route
              path="/admin/purchasing"
              element={<Navigate to="/admin/stock?tab=orders" replace />}
            />
            {/* Finans — Kasa (eski Nakit & ÖKC) + Belgeler (eski Muhasebe/Faturalar/
                Fiş Kurtarma) tek çatı. Gate yok: yasal çekirdek her planda. */}
            <Route path="/admin/finance" element={<FinancePage />} />
            {/* Eski para rotaları Finans'a yönlenir. */}
            <Route path="/admin/cash" element={<Navigate to="/admin/finance?group=cash" replace />} />
            <Route
              path="/admin/accounting-backoffice"
              element={<Navigate to="/admin/finance?group=documents" replace />}
            />
            <Route
              path="/admin/invoices"
              element={<Navigate to="/admin/finance?group=documents" replace />}
            />
            <Route
              path="/admin/fiscal-recovery"
              element={<Navigate to="/admin/finance?group=documents&tab=edoc" replace />}
            />
            <Route
              path="/admin/costing"
              element={<Navigate to="/admin/stock?tab=costing" replace />}
            />
            {/* Analitik: Raporlar ile birleşti — eski yol yönlendirir. */}
            <Route
              path="/admin/analytics"
              element={<Navigate to="/admin/reports" replace />}
            />
            <Route
              path="/admin/reservations"
              element={
                <FeatureGate
                  feature="reservationSystem"
                  fallback={
                    <UpsellCard
                      addOnCode="plan_standard"
                      featureKey="reservationSystem"
                    />
                  }
                >
                  <ReservationsPage />
                </FeatureGate>
              }
            />
            <Route
              path="/admin/personnel"
              element={<Navigate to="/admin/team" replace />}
            />
            <Route
              path="/admin/stock"
              element={
                <FeatureGate
                  feature="inventoryTracking"
                  fallback={
                    <UpsellCard
                      addOnCode="plan_pro"
                      featureKey="inventoryTracking"
                    />
                  }
                >
                  <StockPage />
                </FeatureGate>
              }
            />
            {/* Delivery/package orders were folded into the POS screen's
            "Paket Siparişleri" panel (accept / reject / prep-time). The
            standalone queue is gone; keep the path as a redirect for
            bookmarks/deep-links. */}
            <Route
              path="/admin/delivery-orders"
              element={<Navigate to="/pos" replace />}
            />

            {/* Settings Routes - Nested */}
            <Route path="/admin/settings" element={<SettingsLayout />}>
              <Route
                index
                element={<Navigate to="/admin/settings/pos" replace />}
              />
              {/* v3.0.5: the "Abonelik" tab was removed from Settings — it
              duplicated the top-level Plan & Erişim page (/admin/plan). The
              billing detail page (invoices / cancel / reactivate / scheduled
              downgrade) now lives standalone at /subscription/manage, linked
              from Plan & Erişim. This old settings URL redirects there so any
              existing bookmark keeps working. */}
              <Route
                path="subscription"
                element={<Navigate to="/admin/license" replace />}
              />
              <Route path="pos" element={<POSSettingsPage />} />
              <Route path="account" element={<AccountDataSettingsPage />} />
              <Route path="assistants" element={<AssistantsSettingsPage />} />
              <Route path="qr-menu" element={<QRMenuSettingsPage />} />
              <Route path="reports" element={<ReportsSettingsPage />} />
              {/* Özel marka + alan adı ücretsiz çekirdeğe dahildir
              (`feature.customBranding`, FREE_BASELINE_GRANTS) — satılan bir
              ürünü yok, bu yüzden fallback satış değil destek yönlendirmesi. */}
              <Route
                path="branding"
                element={
                  <FeatureGate
                    feature="customBranding"
                    fallback={<UpsellCard freeCore />}
                  >
                    <BrandingSettingsPage />
                  </FeatureGate>
                }
              />
              {/* v3.0.6: desktop app moved to a standalone sidebar destination
              (/admin/desktop). Redirect the old Settings sub-tab URL. */}
              <Route
                path="desktop"
                element={<Navigate to="/admin/desktop" replace />}
              />
              {/* v2.8.91: settings sub-pages now wrapped in FeatureGate so
              direct URL hits show UpsellCard instead of an empty page +
              403 toast on every backend call. */}
              <Route
                path="integrations"
                element={
                  <FeatureGate
                    feature="apiAccess"
                    fallback={
                      <UpsellCard
                        addOnCode="plan_pro"
                        featureKey="apiAccess"
                      />
                    }
                  >
                    <IntegrationsSettingsPage />
                  </FeatureGate>
                }
              />
              {/* v3.0.6: webhooks moved from the top-level sidebar (/admin/webhooks)
              into Settings — enterprise/developer feature, same apiAccess gate. */}
              <Route
                path="webhooks"
                element={
                  <FeatureGate
                    feature="apiAccess"
                    fallback={
                      <UpsellCard
                        addOnCode="plan_pro"
                        featureKey="apiAccess"
                      />
                    }
                  >
                    <WebhooksPage />
                  </FeatureGate>
                }
              />
              {/* Phase 7: Partner Display API keys — lets third-party screens/apps
              browse menu, order, self-pay and watch status live via a
              tenant-issued API key. Unlocked by the Partner Ekran API module
              (`module_external_display`); direct URL hit without it shows the
              UpsellCard. */}
              <Route
                path="partner-keys"
                element={
                  <FeatureGate
                    feature="externalDisplay"
                    fallback={
                      <UpsellCard
                        addOnCode="plan_pro"
                        featureKey="externalDisplay"
                      />
                    }
                  >
                    <PartnerKeysPage />
                  </FeatureGate>
                }
              />
              <Route
                path="reservations"
                element={
                  <FeatureGate
                    feature="reservationSystem"
                    fallback={
                      <UpsellCard
                        addOnCode="plan_standard"
                        featureKey="reservationSystem"
                      />
                    }
                  >
                    <ReservationSettingsPage />
                  </FeatureGate>
                }
              />
              <Route
                path="shifts"
                element={
                  <FeatureGate
                    feature="personnelManagement"
                    fallback={
                      <UpsellCard
                        addOnCode="plan_standard"
                        featureKey="personnelManagement"
                      />
                    }
                  >
                    <ShiftTemplatesSettingsPage />
                  </FeatureGate>
                }
              />
              <Route
                path="schedule"
                element={
                  <FeatureGate
                    feature="personnelManagement"
                    fallback={
                      <UpsellCard
                        addOnCode="plan_standard"
                        featureKey="personnelManagement"
                      />
                    }
                  >
                    <ScheduleSettingsPage />
                  </FeatureGate>
                }
              />
              <Route
                path="sms"
                element={
                  <FeatureGate
                    integration={{ domain: "sms" }}
                    fallback={
                      <UpsellCard
                        addOnCode="sms_integration"
                        featureKey="integration.sms"
                      />
                    }
                  >
                    <SmsSettingsPage />
                  </FeatureGate>
                }
              />
              <Route
                path="online-orders"
                element={
                  <FeatureGate
                    feature="deliveryIntegration"
                    integration={{ domain: "delivery" }}
                    mode="any"
                    fallback={
                      /* Paket servis entegrasyonları Pro pakete dahil;
                         fiyat/isim tek satırdan çözülür. */
                      <UpsellCard featureKey="deliveryIntegration" />
                    }
                  >
                    <DeliveryPlatformsSettingsPage />
                  </FeatureGate>
                }
              />
              {/* Cihaz yönetimi şube hub'ına taşındı (Şubeler → şube → sekmeler). */}
              <Route path="payment-terminals" element={<Navigate to="/admin/branches?tab=terminals" replace />} />
              <Route
                path="accounting"
                element={
                  <Navigate to="/admin/finance?group=documents&tab=settings" replace />
                }
              />
            </Route>

            {/* Legacy redirects */}
            <Route
              path="/admin/pos-settings"
              element={<Navigate to="/admin/settings/pos" replace />}
            />
            {/* v3.1.6 — billing/subscription management folded into Plan & Erişim
            (/admin/plan); old links/bookmarks redirect there. */}
            <Route
              path="/subscription/manage"
              element={<Navigate to="/admin/license" replace />}
            />

            {/* Subscription pages */}
            <Route
              path="/subscription/plans"
              element={<Navigate to="/admin/license" replace />}
            />
            <Route
              path="/subscription/success"
              element={<PaymentResultPage outcome="success" />}
            />
            <Route
              path="/subscription/fail"
              element={<PaymentResultPage outcome="failed" />}
            />
            {/* Legacy redirect for old payment URLs */}
            <Route
              path="/subscription/payment"
              element={<Navigate to="/admin/license" replace />}
            />
            <Route
              path="/subscription/payment/success"
              element={<Navigate to="/subscription/success" replace />}
            />
            <Route
              path="/subscription/payment/failed"
              element={<Navigate to="/subscription/fail" replace />}
            />

            {/* HummyTummy Phase 3–12: marketplace, hardware store, branches, health.
            Devices + Bridges are now managed INSIDE the branch hub (per-branch),
            so the old flat pages redirect there. */}
            <Route
              path="/admin/devices"
              element={<Navigate to="/admin/branches?tab=screens" replace />}
            />
            <Route
              path="/admin/bridges"
              element={<Navigate to="/admin/branches?tab=network" replace />}
            />
            {/* Consolidated "Mağaza" hub (add-ons + hardware + orders) reached from
            the top-bar store icon. The old flat routes redirect into its tabs. */}
            <Route path="/admin/store" element={<StoreHubPage />} />
            <Route
              path="/admin/marketplace"
              element={<Navigate to="/admin/store?tab=catalog" replace />}
            />
            {/* v3.7.0 — statik segment, dinamik :sku'dan önce sıralanır
                (React Router v6 sıralaması), ama okunurluk için de üstte. */}
            <Route path="/admin/store/print3d" element={<Print3dWizardPage />} />
            {/* v2.8.87: rich product/service detail page (real route, not modal). */}
            <Route path="/admin/store/:sku" element={<ProductDetailPage />} />
            {/* v2.8.84: tenant order history + detail. List lives in the hub's
            Siparişlerim tab; the old list URL redirects, detail stays standalone. */}
            <Route
              path="/admin/hardware-orders"
              element={<Navigate to="/admin/store?tab=orders" replace />}
            />
            <Route
              path="/admin/hardware-orders/:id"
              element={<HardwareOrderDetailPage />}
            />
            {/* The branch hub is the device/network management home for EVERY
            tenant (single-location included), so it is NOT multiLocation-gated.
            Creating a 2nd branch is still server-gated (@RequiresFeature). */}
            <Route path="/admin/grow" element={<GrowPage />} />
            <Route path="/admin/branches" element={<BranchesPage />} />
            <Route path="/admin/branches/:id" element={<BranchDetailPage />} />
            <Route path="/admin/health" element={<HealthPage />} />
            {/* v3.0.6: webhooks now lives under Settings (/admin/settings/webhooks).
            Redirect the old top-level URL so existing links keep working. */}
            <Route
              path="/admin/webhooks"
              element={<Navigate to="/admin/settings/webhooks" replace />}
            />
            <Route
              path="/admin/caller-feed"
              element={
                <FeatureGate
                  integration={{ domain: "caller" }}
                  fallback={
                    <UpsellCard
                      addOnCode="caller_id_integration"
                      featureKey="integration.caller"
                    />
                  }
                >
                  <CallerFeedPage />
                </FeatureGate>
              }
            />
            {/* "Paketim" now lives as a tab of the store hub, next to the
                packages it is bought from. A ?kupon= link still lands on the
                packages tab with the code applied. */}
            <Route path="/admin/license" element={<LicenseRedirect />} />
            <Route
              path="/admin/license/renewal/:cycleId"
              element={<RenewalPage />}
            />
            {/* Old bookmark. The page it pointed at compared plan tiers, a
                concept that no longer exists. */}
            <Route
              path="/admin/plan"
              element={<Navigate to="/admin/license" replace />}
            />
            {/* v3.0.6: Desktop app as a standalone sidebar destination (moved out of
            the Settings sub-tabs), mirroring Plan & Erişim. */}
            <Route path="/admin/desktop" element={<DesktopAppSettingsPage />} />
          </Route>

          {/* SuperAdmin Routes */}
          <Route path="/superadmin/login" element={<SuperAdminLoginPage />} />
          <Route path="/superadmin/2fa" element={<SuperAdmin2FAPage />} />
          <Route element={<SuperAdminProtectedRoute />}>
            <Route element={<SuperAdminLayout />}>
              <Route
                path="/superadmin"
                element={<Navigate to="/superadmin/dashboard" replace />}
              />
              <Route
                path="/superadmin/dashboard"
                element={<SuperAdminDashboardPage />}
              />
              <Route path="/superadmin/tenants" element={<TenantsPage />} />
              <Route
                path="/superadmin/tenants/:id"
                element={<TenantDetailPage />}
              />
              <Route path="/superadmin/users" element={<AllUsersPage />} />
              <Route
                path="/superadmin/marketplace"
                element={<MarketplaceAdminPage />}
              />
              {/* Plans, subscriptions and the havale queue went with the
                  subscription rail in v3.3.0. Old bookmarks land on the
                  catalog, which is what replaced all three. */}
              <Route
                path="/superadmin/plans"
                element={<Navigate to="/superadmin/marketplace" replace />}
              />
              <Route
                path="/superadmin/subscriptions"
                element={<Navigate to="/superadmin/marketplace" replace />}
              />
              <Route
                path="/superadmin/bank-transfer"
                element={<Navigate to="/superadmin/marketplace" replace />}
              />
              <Route
                path="/superadmin/audit-logs"
                element={<AuditLogsPage />}
              />
              <Route path="/superadmin/legal" element={<LegalDocumentsPage />} />
              <Route
                path="/superadmin/print3d"
                element={<Print3dProductionPage />}
              />
              <Route
                path="/superadmin/settings"
                element={<SuperAdminSettingsPage />}
              />
            </Route>
          </Route>
          {/* Marketing panel routes removed — it is now a standalone app at
          marketing.hummytummy.com; nginx 301-redirects /marketing/* there. */}
        </Routes>
      </Suspense>

      {/* Camera flights to a branch, over everything else */}
      <ArrivalHost />

      {/* Update Dialog */}
      {showUpdateDialog && (
        <UpdateDialog
          available={updateState.available}
          version={updateState.version}
          currentVersion={updateState.currentVersion}
          downloading={updateState.downloading}
          error={updateState.error}
          onUpdate={handleUpdate}
          onDismiss={handleDismiss}
        />
      )}
    </>
  );
}

export default App;
