import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, SearchX, ShieldAlert, X } from 'lucide-react';
import type { Category, Product } from '../../types';
import { cn } from '../../lib/utils';
import ProductDetailModalWithCart from '../../pages/qr-menu/ProductDetailModalWithCart';
import type { MenuSettings } from '../../pages/qr-menu/QRMenuLayout';
import { useCartStore } from '../../store/cartStore';
import { useCustomerAppInfo } from '../../features/customerApp/customerAppHead';
import {
  checkAvoid,
  hasGuestInfo,
  hasOptions,
  matchesSearch,
  needsChoices,
  plainCartLine,
  productImage,
  type AvoidCode,
} from '../../features/qr-menu/dishInfo';
import { buildMenuTheme } from '../../features/qr-menu/theme';
import WheelBanner from '../stampCard/WheelBanner';
import CustomerInstallBanner from './CustomerInstallBanner';
import AvoidSheet from './AvoidSheet';
import CategoryTabs from './CategoryTabs';
import ProductCard, { type CardLayout } from './ProductCard';

/**
 * Column classes for the product grid.
 *
 * `itemsPerRow` is a MERCHANT setting, so it is honoured as the column count
 * at the NARROWEST width and scaled up from there: it is a floor, not a cap.
 * Three across does not fit a phone with readable text, so 3 starts at `sm`.
 */
export function gridColumnsClass(itemsPerRow: number | undefined): string {
  if (itemsPerRow === 1) return 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3';
  if (itemsPerRow === 3)
    return 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3';
  return 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3';
}

/** A grid of empty tiles is worse than a list: use it only with photos. */
export function sectionLayout(
  products: Product[],
  settings: Pick<MenuSettings, 'layoutStyle' | 'showImages'>,
): CardLayout {
  if (settings.layoutStyle === 'COMPACT') return 'COMPACT';
  if (settings.layoutStyle !== 'GRID') return 'LIST';
  if (!settings.showImages) return 'GRID';
  const withPhoto = products.filter((p) => productImage(p)).length;
  return withPhoto * 2 >= products.length ? 'GRID' : 'LIST';
}

const COLLECTION = 'collection:';
const BAR_HEIGHT = 48;
/** Below this the whole menu is a couple of swipes; tools would be clutter. */
const SMALL_MENU = 8;

// Where the guest was reading, for the way back from the cart.
const lastScroll = { tenantId: '', y: 0 };
const lastAvoid = { tenantId: '', codes: [] as AvoidCode[] };

interface QRMenuContentProps {
  categories: (Category & { products: Product[] })[];
  settings: MenuSettings;
  tenant: { id: string; name: string; currency?: string };
  enableCustomerOrdering: boolean;
  collections?: { id: string; name: string; slug: string; productIds: string[] }[];
}

const QRMenuContent: React.FC<QRMenuContentProps> = ({
  categories,
  settings,
  tenant,
  enableCustomerOrdering,
  collections = [],
}) => {
  const { t } = useTranslation('common');
  const currency = tenant.currency || 'TRY';
  const customerApp = useCustomerAppInfo(tenant.id);

  const items = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const updateItemQuantity = useCartStore((s) => s.updateItemQuantity);

  const [openId, setOpenId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [avoidOpen, setAvoidOpen] = useState(false);
  const [avoid, setAvoidState] = useState<AvoidCode[]>(
    lastAvoid.tenantId === tenant.id ? lastAvoid.codes : [],
  );
  const setAvoid = (codes: AvoidCode[]) => {
    lastAvoid.tenantId = tenant.id;
    lastAvoid.codes = codes;
    setAvoidState(codes);
  };

  const allProducts = useMemo(() => categories.flatMap((c) => c.products), [categories]);
  // By id, so a refreshed menu (new price, new language) reaches an open sheet.
  const openProduct = allProducts.find((p) => p.id === openId) ?? null;

  const visible = useCallback(
    (p: Product) => checkAvoid(p, avoid) !== 'contains' && matchesSearch(p, query),
    [avoid, query],
  );

  const sections = useMemo(() => {
    const byId = new Map(allProducts.map((p) => [p.id, p]));
    // While searching, a dish shown twice reads as two dishes.
    const shelves = query.trim()
      ? []
      : collections.map((c) => ({
          id: COLLECTION + c.id,
          name: c.name,
          description: null as string | null,
          products: c.productIds.flatMap((id) => byId.get(id) ?? []),
        }));
    return [
      ...shelves,
      ...categories.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description ?? null,
        products: c.products,
      })),
    ]
      .map((s) => ({ ...s, products: s.products.filter(visible) }))
      .filter((s) => s.products.length > 0);
  }, [allProducts, categories, collections, query, visible]);

  const canFilter = allProducts.some(hasGuestInfo);
  const showSearch = allProducts.length >= SMALL_MENU;
  const showTabs = sections.length > 1;
  const showBar = showSearch || showTabs || canFilter;

  // ── Tabs follow the page ────────────────────────────────────────────────
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  const [activeId, setActiveId] = useState('');
  const jumping = useRef(0);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      lastScroll.tenantId = tenant.id;
      lastScroll.y = window.scrollY;
      if (Date.now() < jumping.current) return;
      const line = BAR_HEIGHT + 40;
      let current = sections[0]?.id ?? '';
      for (const s of sections) {
        const el = sectionRefs.current.get(s.id);
        if (el && el.getBoundingClientRect().top <= line) current = s.id;
      }
      // The last sections are often too short to reach the line.
      const doc = document.documentElement;
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= doc.scrollHeight - 4) {
        current = sections[sections.length - 1]?.id ?? current;
      }
      setActiveId(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    if (!sections.some((s) => s.id === activeId)) setActiveId(sections[0]?.id ?? '');
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
    // activeId is only read to repair a tab that no longer exists.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, tenant.id]);

  useLayoutEffect(() => {
    if (lastScroll.tenantId === tenant.id && lastScroll.y > 0) {
      window.scrollTo({ top: lastScroll.y, behavior: 'instant' as ScrollBehavior });
    }
  }, [tenant.id]);

  const jumpTo = (id: string) => {
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    jumping.current = Date.now() + (calm ? 100 : 900);
    setActiveId(id);
    sectionRefs.current
      .get(id)
      ?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  };

  // ── Search ──────────────────────────────────────────────────────────────
  const bar = useRef<HTMLDivElement>(null);
  const openSearch = () => {
    setSearching(true);
    // Results start under the bar, not behind the restaurant's header.
    bar.current?.scrollIntoView({ block: 'start' });
  };
  const closeSearch = () => {
    setSearching(false);
    setQuery('');
  };

  // ── Cart ────────────────────────────────────────────────────────────────
  const inCart = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((i) =>
      counts.set(i.product.id, (counts.get(i.product.id) ?? 0) + i.quantity),
    );
    return counts;
  }, [items]);

  const openDetail = (product: Product) => {
    setOpenId(product.id);
    setDetailOpen(true);
  };

  const card = (product: Product, layout: CardLayout) => {
    const line = plainCartLine(items, product.id);
    const total = inCart.get(product.id) ?? 0;
    // The row steers the line only while the whole count is that line.
    const steers = !!line && line.quantity === total && !hasOptions(product);
    return (
      <ProductCard
        product={product}
        layout={layout}
        currency={currency}
        showImages={settings.showImages}
        showDescription={settings.showDescription}
        showPrices={settings.showPrices}
        orderable={enableCustomerOrdering}
        inCart={total}
        onQuantityChange={steers ? (q) => updateItemQuantity(line.id, q) : undefined}
        onAdd={() => (needsChoices(product) ? openDetail(product) : addItem(product, 1, []))}
        onOpen={() => openDetail(product)}
        allergensUnknown={avoid.length > 0 && checkAvoid(product, avoid) === 'unknown'}
      />
    );
  };

  const iconButton = 'relative flex h-12 w-12 shrink-0 items-center justify-center text-qr-ink';

  return (
    <div className="pb-6">
      {customerApp && <CustomerInstallBanner tenantId={tenant.id} app={customerApp} />}
      {/* Çarkıfelek invite (renders nothing when the business has no wheel) */}
      <WheelBanner tenantId={tenant.id} color={buildMenuTheme(settings).accent} />

      {showBar && (
        <div ref={bar} className="sticky top-0 z-30 border-b border-qr-line bg-qr-surface">
          <div className="mx-auto flex h-12 max-w-6xl items-center">
            {searching ? (
              <form
                role="search"
                className="flex min-w-0 flex-1 items-center"
                onSubmit={(e) => {
                  e.preventDefault();
                  (document.activeElement as HTMLElement | null)?.blur();
                }}
              >
                <Search className="ms-4 h-5 w-5 shrink-0 text-qr-muted" aria-hidden="true" />
                <input
                  type="search"
                  autoFocus
                  enterKeyHint="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('qrMenu.searchPlaceholder', 'Search menu...')}
                  aria-label={t('qrMenu.searchPlaceholder', 'Search menu...')}
                  className="h-12 min-w-0 flex-1 bg-transparent px-3 text-base text-qr-ink outline-none placeholder:text-qr-muted [&::-webkit-search-cancel-button]:hidden"
                />
                <button
                  type="button"
                  onClick={closeSearch}
                  aria-label={t('qrMenu.closeSearch')}
                  className={iconButton}
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </form>
            ) : (
              <>
                {showSearch && (
                  <button
                    type="button"
                    onClick={openSearch}
                    aria-label={t('qrMenu.search')}
                    className={iconButton}
                  >
                    <Search className="h-5 w-5" aria-hidden="true" />
                  </button>
                )}
                {showTabs ? (
                  <CategoryTabs
                    sections={sections}
                    activeId={activeId}
                    onSelect={jumpTo}
                    label={t('qrMenu.categories')}
                  />
                ) : (
                  <span className="flex-1" />
                )}
                {canFilter && (
                  <button
                    type="button"
                    onClick={() => setAvoidOpen(true)}
                    aria-label={t('avoid.title')}
                    className={iconButton}
                  >
                    <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                    {avoid.length > 0 && (
                      <span className="absolute end-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-qr-primary px-1 text-[11px] font-bold text-qr-on-primary">
                        {avoid.length}
                      </span>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="mx-auto max-w-6xl">
        {avoid.length > 0 && (
          <div className="flex items-start gap-3 bg-qr-soft px-4 py-3 text-[15px] leading-6">
            <p className="min-w-0 flex-1">{t('avoid.active')}</p>
            <button
              type="button"
              onClick={() => setAvoid([])}
              className="-my-2.5 h-11 shrink-0 font-semibold text-qr-accent"
            >
              {t('avoid.clear')}
            </button>
          </div>
        )}

        {sections.map((section) => {
          const layout = section.id.startsWith(COLLECTION)
            ? null
            : sectionLayout(section.products, settings);
          return (
            <section
              key={section.id}
              ref={(el) => {
                if (el) sectionRefs.current.set(section.id, el);
                else sectionRefs.current.delete(section.id);
              }}
              aria-labelledby={`sec-${section.id}`}
              className="pt-6"
              style={{ scrollMarginTop: BAR_HEIGHT }}
            >
              <div className="px-4 pb-3">
                <h2 id={`sec-${section.id}`} className="text-[22px] font-bold leading-7">
                  {section.name}
                </h2>
                {settings.showDescription && section.description && (
                  <p className="mt-0.5 text-[15px] leading-6 text-qr-muted">
                    {section.description}
                  </p>
                )}
              </div>

              {layout === null ? (
                // Collections ("Kampanyalar", "Yeni"): a shelf to flick through.
                <ul className="flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 scrollbar-hide">
                  {section.products.map((product) => (
                    <li key={product.id} className="w-44 shrink-0 snap-start">
                      {card(product, 'GRID')}
                    </li>
                  ))}
                </ul>
              ) : layout === 'GRID' ? (
                <ul className={cn(gridColumnsClass(settings.itemsPerRow), 'px-4')}>
                  {section.products.map((product) => (
                    <li key={product.id}>{card(product, layout)}</li>
                  ))}
                </ul>
              ) : (
                <ul className="divide-y divide-qr-line border-y border-qr-line bg-qr-surface md:mx-4 md:grid md:grid-cols-2 md:gap-px md:divide-y-0 md:overflow-hidden md:rounded-xl md:border">
                  {section.products.map((product) => (
                    <li key={product.id}>{card(product, layout)}</li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}

        {sections.length === 0 && (
          <div className="px-6 py-16 text-center">
            <SearchX className="mx-auto h-10 w-10 text-qr-muted" aria-hidden="true" />
            <h2 className="mt-4 text-lg font-bold">
              {allProducts.length === 0
                ? t('qrMenu.emptyMenu')
                : t('qrMenu.noProducts', 'No products found')}
            </h2>
            {allProducts.length > 0 && (
              <>
                <p className="mx-auto mt-1 max-w-xs text-[15px] leading-6 text-qr-muted">
                  {t('qrMenu.noProductsDescription')}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    closeSearch();
                    setAvoid([]);
                  }}
                  className="mt-5 h-12 rounded-full bg-qr-primary px-6 font-semibold text-qr-on-primary"
                >
                  {t('qrMenu.clearFilters', 'Clear filters')}
                </button>
              </>
            )}
          </div>
        )}

        <footer className="px-4 pt-8 text-sm leading-6 text-qr-muted">
          <p>{t('qrMenu.legalNotice')}</p>
        </footer>
      </div>

      <ProductDetailModalWithCart
        isOpen={detailOpen && !!openProduct}
        onClose={() => setDetailOpen(false)}
        product={openProduct}
        showImages={settings.showImages}
        showDescription={settings.showDescription}
        showPrices={settings.showPrices}
        enableCustomerOrdering={enableCustomerOrdering}
        currency={currency}
      />
      <AvoidSheet
        isOpen={avoidOpen}
        onClose={() => setAvoidOpen(false)}
        products={allProducts}
        avoid={avoid}
        onChange={setAvoid}
      />
    </div>
  );
};

export default QRMenuContent;
