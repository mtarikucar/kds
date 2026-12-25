import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Edit2 } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import { useModifierIngredients, useSetModifierIngredients } from '../stockManagementApi';
import type { OptionStock } from '../types';
import IngredientRows, { rowsToSend, type IngredientRow } from './IngredientRows';

/**
 * What each menu option ("extra cheese", "large") draws from stock when it is
 * sold. A recipe covers the dish itself; this covers what is added to it.
 */
const OptionStockSection = () => {
  const { t } = useTranslation('stock');
  const { data: options = [], isLoading, isError } = useModifierIngredients();
  const save = useSetModifierIngredients();
  const [editing, setEditing] = useState<OptionStock | null>(null);
  const [rows, setRows] = useState<IngredientRow[]>([]);

  const open = (option: OptionStock) => {
    setRows(
      option.ingredients.length > 0
        ? option.ingredients.map((i) => ({ ...i, quantity: Number(i.quantity) }))
        : [{ stockItemId: '', quantity: 0 }],
    );
    setEditing(option);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    save.mutate(
      { modifierId: editing.id, ingredients: rowsToSend(rows) },
      { onSuccess: () => setEditing(null) },
    );
  };

  const groups = new Map<string, { name: string; options: OptionStock[] }>();
  for (const o of options) {
    const g = groups.get(o.group.id) ?? { name: o.group.displayName, options: [] };
    g.options.push(o);
    groups.set(o.group.id, g);
  }

  if (!isLoading && !isError && options.length === 0) return null;

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t('optionStock.title')}</h2>
        <p className="text-sm text-slate-500">{t('optionStock.hint')}</p>
      </div>

      {isLoading ? (
        <div className="py-8 text-center text-slate-500">{t('common.loading')}</div>
      ) : isError ? (
        <p className="py-8 text-center text-sm text-amber-700">{t('common.loadError')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[...groups.entries()].map(([id, group]) => (
            <div key={id} className="rounded-2xl bg-white p-4 shadow-card">
              <h3 className="mb-2 font-semibold text-slate-900">{group.name}</h3>
              <ul className="divide-y divide-slate-100">
                {group.options.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="text-slate-900">{o.displayName}</span>
                      <span className="block text-xs text-slate-500">
                        {o.ingredients.length === 0
                          ? t('optionStock.none')
                          : o.ingredients
                              .map(
                                (i) =>
                                  `${i.stockItem?.name ?? ''} ${Number(i.quantity)} ${
                                    i.recipeUnit ?? (i.stockItem ? t(`units.${i.stockItem.unit}`) : '')
                                  }`,
                              )
                              .join(', ')}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => open(o)}
                      aria-label={t('optionStock.edit', { name: o.displayName })}
                      className="p-2 text-slate-400 hover:text-slate-700"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <Modal isOpen onClose={() => setEditing(null)} title={editing.displayName} size="md">
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-slate-500">{t('optionStock.perPortion')}</p>
            <IngredientRows rows={rows} onChange={setRows} canBeEmpty />
            <div className="flex justify-end gap-3 pt-4">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={save.isPending}
                className="btn-main min-h-11 px-4 py-2 text-sm disabled:opacity-50"
              >
                {t('common.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
};

export default OptionStockSection;
