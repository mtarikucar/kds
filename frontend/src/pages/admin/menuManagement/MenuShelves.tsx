import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import ProductPicture from '../../../components/ui/ProductPicture';
import { useFormatCurrency } from '../../../hooks/useFormatCurrency';
import type { Category, Product } from '../../../types';
import { getImageUrl } from './imageUrl';

interface Props {
  categories: Category[];
  products: Product[];
  onSelectProduct: (product: Product) => void;
  onAddProduct: (categoryId?: string) => void;
  canAddProduct: boolean;
}

const photoOf = (product: Product) => product.images?.[0]?.url ?? product.image ?? null;

/** The whole menu at a glance, a shelf for each category, until a product is picked. */
export default function MenuShelves({ categories, products, onSelectProduct, onAddProduct, canAddProduct }: Props) {
  const { t } = useTranslation('menu');
  const formatCurrency = useFormatCurrency();
  const shelves = [...categories]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((category) => ({
      category,
      items: products
        .filter((p) => p.categoryId === category.id)
        .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)),
    }));
  const withoutPhoto = products.filter((p) => !photoOf(p)).length;

  return (
    <div className="space-y-6 pb-4">
      {shelves.map(({ category, items }) => (
        <section key={category.id}>
          <h2 className="mb-2 text-base font-semibold">{category.name}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
            {items.map((product) => {
              const photo = photoOf(product);
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => onSelectProduct(product)}
                  className="sheet flex min-h-[5.5rem] flex-col p-3 text-start hover:bg-slate-50"
                >
                  {items.some(photoOf) && (
                    <ProductPicture photo={photo && getImageUrl(photo)} className="mb-2.5 h-24 w-full" />
                  )}
                  <span className="line-clamp-2 font-semibold leading-snug text-slate-900">{product.name}</span>
                  <span className="mt-auto flex items-center justify-between gap-2 pt-0.5 tabular-nums text-slate-700">
                    {formatCurrency(Number(product.price))}
                    {!product.isAvailable && (
                      <span className="rounded-chip bg-slate-200 px-2 text-xs font-semibold text-slate-700">{t('menu.closed')}</span>
                    )}
                  </span>
                </button>
              );
            })}
            {canAddProduct && (
              <button
                type="button"
                onClick={() => onAddProduct(category.id)}
                className="flex min-h-[5.5rem] flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-slate-300 px-2 text-sm font-medium text-slate-600 hover:bg-white"
              >
                <Plus className="h-5 w-5" aria-hidden />
                {t('menu.addProductToCategory', 'Bu kategoriye ürün ekle')}
              </button>
            )}
          </div>
        </section>
      ))}
      {withoutPhoto > 0 && (
        <p className="text-sm text-slate-700">{t('menu.withoutPhoto', { count: withoutPhoto })}</p>
      )}
    </div>
  );
}
