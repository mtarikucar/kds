import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Search, Sparkles, X } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useCategories, useProducts } from '../../features/menu/menuApi';
import { useGetPosSettings } from '../../features/pos/posApi';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import type { Product } from '../../types';
import Spinner from '../ui/Spinner';

interface MenuPanelProps {
  onAddItem: (product: Product) => void;
  /** New (not yet sent) units per product id, shown on the tile. */
  newQuantities?: Record<string, number>;
}

// Only stock-tracked products show a count or can run out. The API sends the
// Decimal stock column as a string ("0"), so compare it as a number.
const stockOf = (p: {
  stockTracked?: boolean;
  currentStock?: number | string | null;
}): number | null => (p.stockTracked && p.currentStock != null ? Number(p.currentStock) : null);

const imageOf = (product: Product): string | null => {
  const url = product.images?.[0]?.url;
  if (!url) return null;
  return /^https?:\/\//.test(url)
    ? url
    : `${import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000'}${url}`;
};

/** So that "izgara" finds "Izgara" and "corba" finds "Çorba" on any keyboard. */
const fold = (text: string) =>
  text
    .replace(/[Iİı]/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Categories at the side, products as tiles. One tap adds one. */
const MenuPanel = ({ onAddItem, newQuantities = {} }: MenuPanelProps) => {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();
  const [categoryId, setCategoryId] = useState('');
  const [search, setSearch] = useState('');
  const { data: categories, isLoading: categoriesLoading } = useCategories();
  // The whole menu at once: switching category is instant and a search looks
  // everywhere, not only in the open category.
  const { data: products, isLoading: productsLoading } = useProducts({ isAvailable: true });
  const { data: posSettings } = useGetPosSettings();
  const role = useAuthStore((st) => st.user?.role);
  const canEditMenu = role === 'ADMIN' || role === 'MANAGER';
  const showImages = posSettings?.showProductImages ?? true;

  const query = fold(search.trim());
  const shown = useMemo(
    () =>
      (products ?? []).filter((p) =>
        query
          ? fold(p.name).includes(query) || fold(p.description ?? '').includes(query)
          : !categoryId || p.categoryId === categoryId,
      ),
    [products, query, categoryId],
  );
  const anyImage = showImages && shown.some((p) => imageOf(p));

  if (categoriesLoading || productsLoading) {
    return (
      <div className="grid h-full place-items-center">
        <Spinner />
      </div>
    );
  }

  // The whole menu is empty: a brand-new restaurant. Say so and point at the
  // fix instead of "pick another category".
  if ((products?.length ?? 0) === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-4 text-center">
        <Sparkles className="mb-3 h-10 w-10 text-primary-500" aria-hidden />
        <h3 className="mb-2 text-lg font-semibold text-slate-800">{t('menu.emptyMenuTitle')}</h3>
        <p className="max-w-sm text-sm text-slate-600">
          {canEditMenu ? t('menu.emptyMenuOwner') : t('menu.emptyMenuStaff')}
        </p>
        {canEditMenu && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link
              to="/setup"
              className="inline-flex h-11 items-center rounded-lg bg-slate-900 px-4 font-medium text-white"
            >
              {t('menu.emptyMenuQuickSetup')}
            </Link>
            <Link
              to="/admin/menu"
              className="inline-flex h-11 items-center rounded-lg border border-slate-300 px-4 font-medium text-slate-800"
            >
              {t('menu.emptyMenuAdd')}
            </Link>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <nav
        aria-label={t('screen.categories')}
        className="flex shrink-0 gap-1.5 overflow-auto border-b border-slate-200 bg-white p-2 [scrollbar-width:none] md:w-32 md:flex-col md:border-b-0 md:border-e"
      >
        {[{ id: '', name: t('menu.all') }, ...(categories ?? [])].map((c) => {
          const active = !query && categoryId === c.id;
          return (
            <button
              key={c.id || 'all'}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setCategoryId(c.id);
                setSearch('');
              }}
              className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-3 text-start text-[15px] leading-tight md:min-h-[50px] md:w-full md:whitespace-normal md:break-words md:px-2.5 ${
                active
                  ? 'bg-slate-900 font-medium text-white'
                  : 'text-slate-800 hover:bg-slate-100 max-md:border max-md:border-slate-200'
              }`}
            >
              {c.name}
            </button>
          );
        })}
      </nav>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="relative shrink-0 px-2.5 pt-2.5">
          <Search
            className="pointer-events-none absolute start-5 top-[1.55rem] h-4 w-4 text-slate-400"
            aria-hidden
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('menu.searchProducts')}
            aria-label={t('menu.searchProducts')}
            className="h-11 w-full rounded-lg border border-slate-200 bg-white pe-11 ps-9 text-base text-slate-900 placeholder:text-slate-500 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/25"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label={t('menu.clearSearch')}
              className="absolute end-2.5 top-2.5 grid h-11 w-11 place-items-center text-slate-500"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {shown.length === 0 ? (
            <div className="py-14 text-center text-slate-600">
              <p className="font-medium">
                {query ? t('menu.noProductsFound') : t('menu.noProducts')}
              </p>
              <p className="text-sm">
                {query ? t('menu.tryDifferentSearch') : t('menu.selectDifferentCategory')}
              </p>
            </div>
          ) : (
            <div
              className={`grid gap-2 ${
                anyImage
                  ? 'grid-cols-[repeat(auto-fill,minmax(9.75rem,1fr))]'
                  : 'grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(7.75rem,1fr))]'
              }`}
            >
              {shown.map((product) => {
                const stock = stockOf(product);
                const soldOut = stock !== null && stock <= 0;
                const isNew = newQuantities[product.id] ?? 0;
                const image = showImages ? imageOf(product) : null;
                return (
                  <button
                    key={product.id}
                    type="button"
                    data-testid="product-tile"
                    disabled={soldOut}
                    onClick={() => onAddItem(product)}
                    className={`relative flex h-[5.125rem] gap-2 rounded-lg border bg-white p-2 text-start leading-tight hover:border-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500 active:bg-orange-50 disabled:opacity-60 ${
                      isNew > 0 ? 'border-orange-500' : 'border-slate-200'
                    }`}
                  >
                    {image && (
                      <img
                        src={image}
                        alt=""
                        loading="lazy"
                        className="h-full w-14 shrink-0 rounded-md object-cover"
                      />
                    )}
                    <span className="flex h-full min-w-0 flex-1 flex-col justify-between">
                      <span className="line-clamp-2 break-words text-[15px] font-semibold text-slate-900">
                        {product.name}
                      </span>
                      <span className="flex flex-wrap items-baseline gap-x-1.5 text-sm tabular-nums text-slate-600">
                        {product.campaignActive && product.listPrice != null && (
                          <s className="text-xs">{formatPrice(product.listPrice)}</s>
                        )}
                        <span className="whitespace-nowrap">
                          {formatPrice(product.price)}
                          {product.soldByWeight ? ' /kg' : ''}
                        </span>
                      </span>
                    </span>
                    {stock !== null && stock <= 5 && isNew === 0 && (
                      <span
                        className={`absolute bottom-1.5 end-1.5 rounded px-1.5 py-0.5 text-xs font-semibold ${
                          soldOut ? 'bg-slate-700 text-white' : 'bg-amber-100 text-amber-900'
                        }`}
                        data-testid={soldOut ? 'sold-out' : 'low-stock'}
                      >
                        {soldOut ? t('outOfStock') : t('screen.stockLeft', { n: stock })}
                      </span>
                    )}
                    {isNew > 0 && (
                      <span className="absolute bottom-1.5 end-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-orange-700 px-1.5 text-[13px] font-bold tabular-nums text-white">
                        {isNew}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MenuPanel;
