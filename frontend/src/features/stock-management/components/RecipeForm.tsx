import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { type Recipe } from '../types';
import api from '../../../lib/api';
import IngredientRows, { rowsToSend, type IngredientRow } from './IngredientRows';
import Modal from '../../../components/ui/Modal';

interface Props {
  recipe: Recipe | null;
  onSave: (data: any) => void;
  onClose: () => void;
  isLoading: boolean;
}

const RecipeForm = ({ recipe, onSave, onClose, isLoading }: Props) => {
  const { t } = useTranslation('stock');
  const [products, setProducts] = useState<any[]>([]);
  const [form, setForm] = useState({
    productId: recipe?.productId || '',
    name: recipe?.name || '',
    notes: recipe?.notes || '',
    yield: recipe?.yield || 1,
    ingredients: (recipe?.ingredients.map((i) => ({
      stockItemId: i.stockItemId,
      quantity: Number(i.quantity),
      recipeUnit: i.recipeUnit,
      conversionFactor: i.conversionFactor,
    })) || [{ stockItemId: '', quantity: 0 }]) as IngredientRow[],
  });

  // v2.8.97 — wrap the products fetch in an async IIFE inside the effect
  // so the catch path doesn't dangle outside try/catch (toast.error
  // failures would otherwise become an unhandled rejection). Also adds
  // `t` to the dep array so a language-switch mid-mount re-fetches with
  // the up-to-date error string (the components key off the i18n
  // context but the toast text is captured once).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get('/menu/products');
        if (!cancelled) setProducts(res.data);
      } catch {
        if (!cancelled) toast.error(t('common.loadError'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [t]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const data: any = {
      name: form.name || undefined,
      notes: form.notes || undefined,
      yield: form.yield,
      ingredients: rowsToSend(form.ingredients),
    };
    if (!recipe) data.productId = form.productId;
    onSave(data);
  };

  return (
    <Modal isOpen onClose={onClose} title={recipe ? t('recipes.edit') : t('recipes.create')} size="md">
        <form onSubmit={handleSubmit} className="space-y-4">
          {!recipe && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('recipes.product')} *</label>
              <select required value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm">
                <option value="">{t('recipes.selectProduct')}</option>
                {products.map((p: any) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('recipes.name')}</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('recipes.yield')}</label>
              <input type="number" min={1} value={form.yield} onChange={(e) => setForm({ ...form, yield: parseInt(e.target.value) || 1 })} className="w-full border rounded-lg px-3 py-2 text-sm" />
            </div>
          </div>

          <IngredientRows
            rows={form.ingredients}
            onChange={(ingredients) => setForm({ ...form, ingredients })}
          />

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('recipes.notes')}</label>
            <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} className="w-full border rounded-lg px-3 py-2 text-sm" />
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">{t('common.cancel')}</button>
            <button type="submit" disabled={isLoading} className="btn-main px-4 py-2 text-sm disabled:opacity-50 min-h-11">{t('common.save')}</button>
          </div>
        </form>
    </Modal>
  );
};

export default RecipeForm;
