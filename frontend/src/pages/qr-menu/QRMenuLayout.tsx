import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { MapPinOff, WifiOff } from 'lucide-react';
import LanguageSheet from '../../components/qr-menu/LanguageSheet';
import MenuBottomBar, { type MenuPageName } from '../../components/qr-menu/MenuBottomBar';
import MenuDrawer from '../../components/qr-menu/MenuDrawer';
import { MenuHero, MenuSubHeader } from '../../components/qr-menu/MenuHeader';
import MenuSkeleton from '../../components/qr-menu/MenuSkeleton';
import ServiceSheet from '../../components/qr-menu/ServiceSheet';
import { useCartStore } from '../../store/cartStore';
import { ensureCustomerSession } from '../../features/qr-menu/customerSession';
import { cachedMenu, fetchMenu, menuAge } from '../../features/qr-menu/menuData';
import { baseLang, localizeMenu } from '../../features/qr-menu/menuTranslations';
import { buildMenuTheme, themeStyle, useMenuFont } from '../../features/qr-menu/theme';
import { useTableService } from '../../features/qr-menu/useTableService';
import { useCustomerAppHead } from '../../features/customerApp/customerAppHead';
import { linkStampCardToSession } from '../../features/stampCard/guestStampCard';
import { RTL_LANGUAGES } from '../../i18n/config';
import { getApiErrorMessage } from '../../lib/api-error';
import { buildQRMenuUrl } from '../../utils/subdomain';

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
  /** null: the QR named a table this restaurant does not have. */
  table?: {
    id: string;
    number: string;
  } | null;
  settings: MenuSettings;
  enableCustomerOrdering: boolean;
  enableTablelessMode: boolean;
  /**
   * Dine-in orders are geofenced (the restaurant has its location on file).
   * Undefined on an older API: ask, and let the server decide.
   */
  requiresLocation?: boolean;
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
  currentPage: MenuPageName;
  children: ReactNode;
  onMenuDataLoaded?: (data: MenuData) => void;
  onSessionIdChange?: (sessionId: string | null) => void;
  subdomain?: string;
}

/** Moving between screens reuses a menu this fresh without asking again. */
const FRESH_MS = 15_000;
/** Phone back from a pocket: prices and sold-out dishes may have moved. */
const RETURN_STALE_MS = 60_000;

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
  // The design screen shows this page in a frame: look only, no guest session.
  const isPreview = searchParams.get('preview') === '1';

  // deep-review FH5: the QR session id is the only identity on the public QR
  // menu, so it is effectively a bearer credential. It must NEVER be sourced
  // from the URL: appending `?sessionId=<victim>` would let an attacker drive
  // THIS device's order-history / self-pay fetches as the victim. The identity
  // is ONLY the per-device store session, a SERVER-MINTED 64-hex token
  // persisted by ensureCustomerSession (review C1).
  const sessionId = useCartStore((state) => state.sessionId);
  const initializeSession = useCartStore((state) => state.initializeSession);
  const syncWithMenu = useCartStore((state) => state.syncWithMenu);
  const cartItems = useCartStore((state) => state.items);
  const getTotal = useCartStore((state) => state.getTotal);

  const source = useMemo(
    () => (subdomain ? { subdomain, tableId } : { tenantId: urlTenantId, tableId }),
    [subdomain, urlTenantId, tableId],
  );
  const [rawMenuData, setMenuData] = useState<MenuData | null>(() => cachedMenu(source));
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'info' | 'language' | 'service' | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  // Unsaved colours and layout pushed in by the design screen.
  const [previewSettings, setPreviewSettings] = useState<Partial<MenuSettings> | null>(null);

  // Product/category names in the guest's menu language (falls back to the
  // original text when the restaurant has no translation for it).
  const menuData = useMemo(() => {
    if (!rawMenuData) return null;
    const localized = localizeMenu(rawMenuData, i18n.language);
    return previewSettings
      ? { ...localized, settings: { ...localized.settings, ...previewSettings } }
      : localized;
  }, [rawMenuData, i18n.language, previewSettings]);

  const tenantId = menuData?.tenant?.id || urlTenantId;
  const service = useTableService({ tenantId, tableId, sessionId });
  // Restaurant's own installable app (manifest, icon, theme colour).
  useCustomerAppHead(menuData?.tenant?.id);
  useMenuFont(menuData?.settings.fontFamily);

  // ── Menu data: paint what we have, refresh behind it ────────────────────
  const errorText = useRef('');
  errorText.current = t('qrMenu.loadFailed');
  const load = useCallback(async () => {
    try {
      setError(null);
      setMenuData(await fetchMenu(source));
    } catch (err) {
      console.error('Error fetching menu data:', err);
      setError(getApiErrorMessage(err, errorText.current));
    }
  }, [source]);

  useEffect(() => {
    if (!subdomain && !urlTenantId) return;
    if (menuAge(source) > FRESH_MS) void load();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && menuAge(source) > RETURN_STALE_MS) void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load, source, subdomain, urlTenantId]);

  useEffect(() => {
    if (!isPreview) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'qr-menu-preview') return;
      setPreviewSettings(e.data.settings);
    };
    window.addEventListener('message', onMessage);
    window.parent?.postMessage({ type: 'qr-menu-preview-ready' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, [isPreview]);

  // Bind the cart, then mint the SERVER session (review C1): the backend only
  // accepts its own 64-hex CustomerSession tokens. Fire-and-forget: pages
  // render without a session and light up when the mint lands; action rails
  // also ensure on demand.
  const currency = rawMenuData?.tenant.currency;
  const loadedTenantId = rawMenuData?.tenant.id;
  // A QR printed for a table that has since been removed.
  const unknownTable = !!tableId && rawMenuData?.table === null;
  useEffect(() => {
    if (!loadedTenantId || isPreview) return;
    initializeSession(loadedTenantId, (!unknownTable && tableId) || null, currency);
    ensureCustomerSession().catch(() => {
      // Browsing works without a session; ordering rails re-ensure (with
      // their own error surface) when the guest acts.
    });
  }, [loadedTenantId, currency, tableId, unknownTable, initializeSession, isPreview]);

  // A cart kept from earlier may hold old prices or a dish that ran out. Say
  // so now, not as a refused order at the end.
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    if (!menuData || isPreview) return;
    const { removed, repriced } = syncWithMenu(menuData.categories.flatMap((c) => c.products ?? []));
    if (removed.length) {
      toast.info(tRef.current('cart.itemsRemoved', { names: removed.join(', ') }));
    } else if (repriced) {
      toast.info(tRef.current('cart.pricesUpdated'));
    }
  }, [menuData, syncWithMenu, isPreview]);

  useEffect(() => {
    if (menuData && onMenuDataLoaded) onMenuDataLoaded(menuData);
  }, [menuData, onMenuDataLoaded]);

  useEffect(() => {
    onSessionIdChange?.(sessionId);
  }, [sessionId, onSessionIdChange]);

  // Guest with a stamp card on this phone: tie it to the visit so paid
  // orders earn stamps automatically (no-op without a stored card).
  useEffect(() => {
    if (sessionId && tenantId && !isPreview) linkStampCardToSession(tenantId, sessionId);
  }, [sessionId, tenantId, isPreview]);

  const restaurantName = menuData?.tenant.name;
  useEffect(() => {
    if (!restaurantName) return;
    const before = document.title;
    document.title = restaurantName;
    return () => {
      document.title = before;
    };
  }, [restaurantName]);

  // The menu puts the reader back where they were; other screens start on top.
  useEffect(() => {
    if (currentPage !== 'menu') window.scrollTo(0, 0);
  }, [currentPage]);

  const isRTL = RTL_LANGUAGES.includes(baseLang(i18n.language));
  const dir = isRTL ? 'rtl' : 'ltr';

  if (!menuData) {
    if (!error) return <MenuSkeleton />;
    return (
      <div
        dir={dir}
        style={themeStyle(buildMenuTheme({}))}
        className="flex min-h-screen flex-col items-center justify-center px-6 text-center"
      >
        <WifiOff className="h-10 w-10 text-qr-muted" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-bold">{t('qrMenu.loadFailedTitle')}</h1>
        <p role="alert" className="mt-1 max-w-xs text-base leading-6 text-qr-muted">
          {error}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-6 h-12 rounded-full bg-qr-primary px-8 font-semibold text-qr-on-primary"
        >
          {t('qrMenu.retry')}
        </button>
      </div>
    );
  }

  const { settings, tenant, table, enableCustomerOrdering } = menuData;
  const itemCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const go = (page: MenuPageName) => {
    closeSheet();
    navigate(buildQRMenuUrl(page, { subdomain, tenantId, tableId }));
  };

  const showService = !!tableId && !unknownTable && !!sessionId;
  const showOrders = enableCustomerOrdering || !!menuData.enableCustomerSelfPay;
  const showBar =
    !isPreview && currentPage !== 'cart' && (showOrders || showService || currentPage !== 'menu');

  return (
    <div
      dir={dir}
      style={themeStyle(buildMenuTheme(settings), settings.fontFamily)}
      className="flex min-h-screen flex-col"
    >
      {currentPage === 'menu' ? (
        <MenuHero
          name={tenant.name}
          logoUrl={settings.logoUrl}
          tableNumber={table?.number}
          onLanguage={() => setSheet('language')}
          onInfo={() => setSheet('info')}
        />
      ) : (
        <MenuSubHeader
          title={
            currentPage === 'cart'
              ? t('cart.title', 'Your Cart')
              : currentPage === 'orders'
                ? t('orders.title', 'My Orders')
                : t('loyalty.rewards', 'Rewards')
          }
          onBack={() => go('menu')}
        />
      )}

      {unknownTable && (
        <p role="status" className="flex items-start gap-2.5 bg-qr-soft px-4 py-3 text-[15px] leading-6">
          <MapPinOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {t('qrMenu.unknownTable')}
        </p>
      )}

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col">{children}</main>

      {showBar && (
        <>
          <div
            aria-hidden="true"
            className="h-16 shrink-0"
            style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
          />
          <MenuBottomBar
            page={currentPage}
            showOrders={showOrders}
            showService={showService}
            itemCount={enableCustomerOrdering ? itemCount : 0}
            total={itemCount > 0 ? getTotal() : 0}
            currency={tenant.currency || 'TRY'}
            showPrices={settings.showPrices !== false}
            onMenu={() =>
              currentPage === 'menu' ? window.scrollTo({ top: 0, behavior: 'smooth' }) : go('menu')
            }
            onOrders={() => go('orders')}
            onService={() => setSheet('service')}
            onCart={() => go('cart')}
          />
        </>
      )}

      <LanguageSheet isOpen={sheet === 'language'} onClose={closeSheet} />
      <MenuDrawer
        isOpen={sheet === 'info'}
        onClose={closeSheet}
        tenant={tenant}
        tableId={tableId}
        sessionId={sessionId}
        subdomain={subdomain}
        showRestaurantInfo={settings.showRestaurantInfo}
      />
      <ServiceSheet
        isOpen={sheet === 'service'}
        onClose={closeSheet}
        tableNumber={table?.number}
        service={service}
        wifi={settings.showRestaurantInfo !== false ? tenant.wifi : null}
      />
    </div>
  );
};

export default QRMenuLayout;
