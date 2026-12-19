import React, { useState, useEffect, useMemo, ReactNode } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { motion, AnimatePresence } from 'framer-motion';
import { Menu, UtensilsCrossed, X, ShoppingCart, User } from 'lucide-react';
import { toast } from 'sonner';
import Spinner from '../../components/ui/Spinner';
import MenuDrawer from '../../components/qr-menu/MenuDrawer';
import { useCartStore } from '../../store/cartStore';
import {
  ensureCustomerSession,
  retryWith401Remint,
} from '../../features/qr-menu/customerSession';
import { buildQRMenuUrl } from '../../utils/subdomain';
import { formatCurrency } from '../../lib/utils';
import { RTL_LANGUAGES } from '../../i18n/config';
import { getApiErrorMessage } from '../../lib/api-error';
import { linkStampCardToSession } from '../../features/stampCard/guestStampCard';
import { useCustomerAppHead } from '../../features/customerApp/customerAppHead';
import { localizeMenu } from '../../features/qr-menu/menuTranslations';

// Helper to normalize image URLs
const normalizeImageUrl = (url: string | null | undefined): string | null => {
  if (!url) return null;
  const normalizedPath = url.replace(/\\/g, '/');
  if (normalizedPath.startsWith('http://') || normalizedPath.startsWith('https://')) {
    return normalizedPath;
  }
  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
  const BASE_URL = API_URL.replace(/\/api$/, '');
  const path = normalizedPath.startsWith('/') ? normalizedPath.substring(1) : normalizedPath;
  return `${BASE_URL}/${path}`;
};

export interface MenuSettings {
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  fontFamily: string;
  logoUrl?: string;
  showRestaurantInfo: boolean;
  showPrices: boolean;
  showDescription: boolean;
  showImages: boolean;
  layoutStyle: 'GRID' | 'LIST' | 'COMPACT';
  itemsPerRow: number;
}

export interface WifiInfo {
  ssid: string;
  password?: string;
}

export interface SocialMedia {
  instagram?: string;
  facebook?: string;
  twitter?: string;
  tiktok?: string;
  youtube?: string;
  whatsapp?: string;
}

export interface MenuData {
  tenant: {
    id: string;
    name: string;
    currency?: string;
    wifi?: WifiInfo | null;
    socialMedia?: SocialMedia;
  };
  table?: {
    id: string;
    number: string;
  };
  settings: MenuSettings;
  enableCustomerOrdering: boolean;
  enableTablelessMode: boolean;
  /**
   * Whether customer self-pay (QR-menu PayTR) is available for this
   * restaurant. Driven by the POS settings toggle; QR menu uses this
   * single boolean to decide whether to render the "Ödemeye Geç" CTA.
   */
  enableCustomerSelfPay?: boolean;
  /** Own online delivery ordering (guest at home, no table). */
  enableOnlineDelivery?: boolean;
  onlineDeliveryMinOrder?: number;
  onlineDeliveryNote?: string | null;
  /** E.164 number; shows "order on WhatsApp" in the cart when set. */
  whatsappOrderNumber?: string | null;
  /** Online gel-al: guest orders from the site and collects it. */
  enableOnlinePickup?: boolean;
  /** Teslimat ücreti (KDV dahil); waived from onlineDeliveryFreeOver up. */
  onlineDeliveryFee?: number;
  onlineDeliveryFreeOver?: number;
  /** Teslimat alanı in km (0 = no limit) and the point it is measured from. */
  onlineDeliveryRadiusKm?: number;
  deliveryOrigin?: { latitude: number; longitude: number } | null;
  categories: any[];
  // Menu collections (classification) — each references product ids that also
  // live in `categories`. Rendered as horizontal strips above the categories.
  collections?: { id: string; name: string; slug: string; productIds: string[] }[];
}

interface QRMenuLayoutProps {
  currentPage: 'menu' | 'cart' | 'orders' | 'loyalty';
  children: ReactNode;
  onMenuDataLoaded?: (data: MenuData) => void;
  onSessionIdChange?: (sessionId: string | null) => void;
  onSearchQueryChange?: (query: string) => void;
  subdomain?: string;
}

const QRMenuLayout: React.FC<QRMenuLayoutProps> = ({
  currentPage,
  children,
  onMenuDataLoaded,
  onSessionIdChange,
  subdomain,
}) => {
  const { t, i18n } = useTranslation('common');
  const navigate = useNavigate();
  const { tenantId: urlTenantId } = useParams<{ tenantId: string }>();
  const [searchParams] = useSearchParams();
  const tableId = searchParams.get('tableId');

  const storeSessionId = useCartStore(state => state.sessionId);
  // deep-review FH5 (+ verification follow-up): the QR session id is the only
  // identity on the public QR menu, so it is effectively a bearer credential.
  // It must NEVER be sourced from the URL — appending `?sessionId=<victim>`
  // would otherwise let an attacker drive THIS device's order-history /
  // self-pay PII fetches as the victim. The earlier `storeSessionId ||
  // urlSessionId` fallback still leaked on a FRESH device (null store), where
  // the URL value won before a real id existed. The identity is now ONLY the
  // per-device store session — a SERVER-MINTED 64-hex token persisted by
  // ensureCustomerSession (review C1); a fresh device simply has no session
  // until the mint resolves. Combined with buildQRMenuUrl no longer emitting
  // the id, shareable links carry no credential at all.
  const sessionId = storeSessionId;

  const [rawMenuData, setMenuData] = useState<MenuData | null>(null);
  // Product/category names in the guest's menu language (falls back to the
  // original text when the restaurant has no translation for it).
  const menuData = useMemo(
    () => (rawMenuData ? localizeMenu(rawMenuData, i18n.language) : null),
    [rawMenuData, i18n.language],
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [waiterCooldown, setWaiterCooldown] = useState(0);
  const [isCallingWaiter, setIsCallingWaiter] = useState(false);

  const initializeSession = useCartStore(state => state.initializeSession);
  const cartItems = useCartStore(state => state.items);
  const getTotal = useCartStore(state => state.getTotal);

  const isSubdomainMode = !!subdomain;
  const tenantId = menuData?.tenant?.id || urlTenantId;
  // Restaurant's own installable app (manifest, icon, theme colour).
  useCustomerAppHead(menuData?.tenant?.id);

  // Fetch menu data
  useEffect(() => {
    const fetchMenuData = async () => {
      try {
        setIsLoading(true);
        const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

        let url: string;
        if (isSubdomainMode && subdomain) {
          url = tableId
            ? `${API_URL}/qr-menu/by-subdomain/${subdomain}?tableId=${tableId}&t=${Date.now()}`
            : `${API_URL}/qr-menu/by-subdomain/${subdomain}?t=${Date.now()}`;
        } else {
          url = tableId
            ? `${API_URL}/qr-menu/${urlTenantId}?tableId=${tableId}&t=${Date.now()}`
            : `${API_URL}/qr-menu/${urlTenantId}?t=${Date.now()}`;
        }

        const response = await axios.get(url);
        setMenuData(response.data);
        setIsLoading(false);
      } catch (err) {
        console.error('Error fetching menu data:', err);
        setError(getApiErrorMessage(err, t('messages.operationFailed')));
        setIsLoading(false);
      }
    };

    if (isSubdomainMode ? subdomain : urlTenantId) {
      fetchMenuData();
    }
  }, [urlTenantId, subdomain, isSubdomainMode, tableId, t]);

  // Initialize cart session binding, then mint the SERVER session (review
  // C1): the backend only accepts its own 64-hex CustomerSession tokens, so
  // the store never fabricates an id — we POST /customer-public/sessions once
  // per guest context and persist the result. Fire-and-forget: pages render
  // without a session and light up when the mint lands; action rails also
  // ensure on demand.
  useEffect(() => {
    if (menuData && tenantId) {
      initializeSession(tenantId, tableId || null, menuData.tenant.currency);
      ensureCustomerSession().catch(() => {
        // Menu browsing works without a session; ordering rails re-ensure
        // (with their own error surface) when the guest acts.
      });
    }
  }, [menuData, tenantId, tableId, initializeSession]);

  // Call onMenuDataLoaded callback
  useEffect(() => {
    if (menuData && onMenuDataLoaded) {
      onMenuDataLoaded(menuData);
    }
  }, [menuData, onMenuDataLoaded]);

  // Call onSessionIdChange callback
  useEffect(() => {
    if (onSessionIdChange) {
      onSessionIdChange(sessionId);
    }
  }, [sessionId, onSessionIdChange]);

  // Guest with a stamp card on this phone: tie it to the visit so paid
  // orders earn stamps automatically (no-op without a stored card).
  useEffect(() => {
    if (sessionId && tenantId) {
      linkStampCardToSession(tenantId, sessionId);
    }
  }, [sessionId, tenantId]);

  // Waiter call cooldown timer
  useEffect(() => {
    if (waiterCooldown <= 0) return;
    const timer = setTimeout(() => setWaiterCooldown(waiterCooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [waiterCooldown]);

  const handleCallWaiter = async () => {
    if (!sessionId || !tenantId) {
      toast.error(t('messages.operationFailed'));
      return;
    }
    if (!tableId) {
      toast.error(t('waiter.noTable'));
      return;
    }
    if (waiterCooldown > 0) {
      toast.info(t('waiter.cooldown'));
      return;
    }

    setIsCallingWaiter(true);
    try {
      const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
      // Review C1: on 401 (expired server session) transparently re-mint and
      // retry once — requireSession runs before any write, so nothing was
      // created by the failed attempt.
      await retryWith401Remint(
        (sid) =>
          axios.post(`${API_URL}/customer-orders/waiter-requests`, {
            tenantId,
            tableId,
            sessionId: sid,
          }),
        sessionId,
      );
      toast.success(t('waiter.callSuccess'));
      setWaiterCooldown(60);
    } catch (error: any) {
      const status = error.response?.status;
      const message = error.response?.data?.message || '';
      // Rate limit: backend returns 400 with "pending" in message
      if (status === 400 && message.toLowerCase().includes('pending')) {
        toast.warning(t('waiter.alreadyPending'));
        setWaiterCooldown(30);
      } else {
        toast.error(message || t('waiter.callError'));
      }
    } finally {
      setIsCallingWaiter(false);
    }
  };

  // Check if current language is RTL
  const isRTL = RTL_LANGUAGES.includes(i18n.language);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center gap-4"
        >
          <Spinner size="lg" />
          <p className="text-slate-500 text-sm animate-pulse">{t('common.loading', 'Loading...')}</p>
        </motion.div>
      </div>
    );
  }

  if (error || !menuData) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-4"
      >
        <div className="w-20 h-20 rounded-full bg-red-100 flex items-center justify-center mb-4">
          <X className="h-10 w-10 text-red-500" />
        </div>
        <p className="text-red-600 mb-4 text-center">{error || t('messages.operationFailed')}</p>
        <button
          onClick={() => navigate('/')}
          className="px-6 py-3 rounded-xl font-semibold text-white transition-all hover:scale-105 active:scale-95"
          style={{ backgroundColor: menuData?.settings.primaryColor || '#FF6B6B' }}
        >
          {t('common.backHome', 'Back Home')}
        </button>
      </motion.div>
    );
  }

  const { settings, tenant, table, enableCustomerOrdering } = menuData;
  const itemCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  const handleCartClick = () => {
    const url = buildQRMenuUrl('cart', {
      subdomain,
      tenantId,
      tableId,
      sessionId,
    });
    navigate(url);
  };

  return (
    <div
      className="flex flex-col min-h-screen"
      dir={isRTL ? 'rtl' : 'ltr'}
      style={{
        backgroundColor: settings.backgroundColor,
        fontFamily: settings.fontFamily,
        paddingTop: 'env(safe-area-inset-top, 0px)',
      }}
    >
      {/* Simple Header */}
      <header
        className="sticky top-0 left-0 right-0 z-30 bg-white border-b border-slate-100 shadow-sm"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="flex items-center justify-between px-4 py-3">
          {/* Hamburger Menu */}
          <motion.button
            onClick={() => setIsDrawerOpen(true)}
            // 44px minimum tap target (was p-2 → 40×40).
            className="p-2.5 rounded-xl hover:bg-slate-100 transition-colors"
            whileTap={{ scale: 0.95 }}
          >
            <Menu className="h-6 w-6 text-slate-700" />
          </motion.button>

          {/* Logo & Restaurant Name */}
          <div className="flex items-center gap-2 flex-1 justify-center">
            {normalizeImageUrl(settings.logoUrl) ? (
              <img
                src={normalizeImageUrl(settings.logoUrl)!}
                alt={tenant.name}
                className="w-8 h-8 rounded-lg object-cover"
              />
            ) : (
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                style={{ backgroundColor: settings.primaryColor }}
              >
                <UtensilsCrossed className="h-4 w-4 text-white" />
              </div>
            )}
            <h1 className="font-bold text-slate-900 truncate max-w-[180px]">{tenant.name}</h1>
          </div>

          {/* Table Badge */}
          {table && (
            <div
              className="px-3 py-1.5 rounded-full text-sm font-semibold"
              style={{
                backgroundColor: `${settings.primaryColor}15`,
                color: settings.primaryColor,
              }}
            >
              #{table.number}
            </div>
          )}
          {!table && <div className="w-10" />}
        </div>
      </header>

      {/* Menu Drawer */}
      <MenuDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        tenant={tenant}
        table={table}
        settings={settings}
        sessionId={sessionId}
        subdomain={subdomain}
        onCallWaiter={handleCallWaiter}
        isCallingWaiter={isCallingWaiter || waiterCooldown > 0}
        showRestaurantInfo={settings.showRestaurantInfo}
      />

      {/* Main Content */}
      {/* The menu is a reading column, not a spreadsheet: without a cap the
          grid stretched to the full 1440px and a desktop showed FEWER dishes
          than a tablet. */}
      <main className="flex-1 w-full max-w-6xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          {React.Children.map(children, child => {
            if (React.isValidElement(child)) {
              return React.cloneElement(child as React.ReactElement<any>, {});
            }
            return child;
          })}
        </motion.div>

        {/* Bottom safe area spacer for floating cart */}
        <div
          className="h-24"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        />
      </main>

      {/* Floating Call Waiter FAB */}
      <AnimatePresence>
        {tableId && sessionId && currentPage !== 'orders' && (
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{ type: 'spring', damping: 20, stiffness: 300 }}
            onClick={handleCallWaiter}
            disabled={isCallingWaiter}
            className="fixed z-40 flex items-center gap-2 px-4 py-3 rounded-full shadow-lg disabled:opacity-70"
            style={{
              bottom: enableCustomerOrdering && itemCount > 0 ? 'calc(5.5rem + env(safe-area-inset-bottom, 0px))' : 'calc(1.5rem + env(safe-area-inset-bottom, 0px))',
              ...(isRTL ? { left: '1rem' } : { right: '1rem' }),
              backgroundColor: waiterCooldown > 0 ? '#94a3b8' : settings.secondaryColor || '#6366f1',
              boxShadow: `0 4px 20px ${waiterCooldown > 0 ? '#94a3b840' : (settings.secondaryColor || '#6366f1') + '50'}`,
            }}
            whileTap={waiterCooldown > 0 ? {} : { scale: 0.92 }}
          >
            <User className="h-5 w-5 text-white" />
            <span className="text-white text-sm font-semibold">
              {waiterCooldown > 0
                ? `${waiterCooldown}s`
                : t('waiter.call', 'Call Waiter')}
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Floating Cart Button */}
      <AnimatePresence>
        {enableCustomerOrdering && itemCount > 0 && currentPage !== 'cart' && (
          <motion.button
            initial={{ y: 100, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 100, opacity: 0 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            onClick={handleCartClick}
            className="fixed bottom-6 left-4 right-4 z-40 flex items-center justify-between px-5 py-4 rounded-2xl shadow-2xl"
            style={{
              backgroundColor: settings.primaryColor,
              paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
              boxShadow: `0 10px 40px ${settings.primaryColor}50`,
            }}
            whileTap={{ scale: 0.98 }}
          >
            <div className="flex items-center gap-3">
              <div className="relative">
                <ShoppingCart className="h-6 w-6 text-white" />
                <span
                  className="absolute -top-2 -right-2 rtl:-right-auto rtl:-left-2 min-w-[20px] h-5 flex items-center justify-center px-1.5 rounded-full text-xs font-bold"
                  style={{
                    backgroundColor: settings.secondaryColor,
                    color: 'white',
                  }}
                >
                  {itemCount}
                </span>
              </div>
              <span className="text-white font-semibold">
                {t('cart.viewCart', 'View Cart')}
              </span>
            </div>
            <span className="text-white font-bold text-lg">
              {formatCurrency(getTotal(), tenant.currency || 'TRY')}
            </span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
};

export default QRMenuLayout;
