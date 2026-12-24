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
          <h2 className="mb-2.5 text-xl font-extrabold">{category.name}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
            {items.map((product) => {
              const photo = photoOf(product);
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => onSelectProduct(product)}
                  className="card-3d flex flex-col p-3 text-start transition-transform hover:-translate-y-0.5"
                >
                  <ProductPicture
                    name={product.name}
                    photo={photo && getImageUrl(photo)}
                    className={`mb-2.5 h-24 w-full ${photo ? '' : 'bg-transparent'}`}
                  />
                  <span className="line-clamp-2 font-semibold leading-snug text-slate-900">{product.name}</span>
                  <span className="mt-auto flex items-center justify-between gap-2 pt-0.5 tabular-nums text-slate-700">
                    {formatCurrency(Number(product.price))}
                    {!product.isAvailable && (
                      <span className="rounded-full bg-slate-200 px-2 text-xs font-semibold text-slate-700">{t('menu.closed')}</span>
                    )}
                  </span>
                </button>
              );
            })}
            {canAddProduct && (
              <button
                type="button"
                onClick={() => onAddProduct(category.id)}
                className="flex min-h-[11rem] flex-col items-center justify-center gap-1.5 rounded-2xl bg-white/35 text-sm font-semibold text-slate-700 hover:bg-white/60"
              >
                <Plus className="h-6 w-6" aria-hidden />
                {t('menu.addProductToCategory', 'Bu kategoriye ürün ekle')}
              </button>
            )}
          </div>
        </section>
      ))}
      {withoutPhoto > 0 && (
        <p className="text-sm text-slate-700">{t('menu.drawnPictures', { count: withoutPhoto })}</p>
      )}
    </div>
  );
}
