import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { useStockItems } from '../stockManagementApi';

export interface IngredientRow {
  stockItemId: string;
  quantity: number;
  recipeUnit?: string | null;
  conversionFactor?: number | string | null;
}

/** Rows as the API takes them; blank ones are dropped. */
export function rowsToSend(rows: IngredientRow[]) {
  return rows
    .filter((r) => r.stockItemId && r.quantity > 0)
    .map((r) => ({
      stockItemId: r.stockItemId,
      quantity: r.quantity,
      ...(r.recipeUnit ? { recipeUnit: r.recipeUnit } : {}),
      ...(r.conversionFactor ? { conversionFactor: Number(r.conversionFactor) } : {}),
    }));
}

interface Props {
  rows: IngredientRow[];
  onChange: (rows: IngredientRow[]) => void;
  /** The last row can be removed too: an option may draw nothing. */
  canBeEmpty?: boolean;
}

/** Which stock items, and how much of each: used by recipes and by options. */
const IngredientRows = ({ rows, onChange, canBeEmpty = false }: Props) => {
  const { t } = useTranslation('stock');
  const { data: stockItems = [] } = useStockItems();
  const update = (index: number, change: Partial<IngredientRow>) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, ...change } : r)));

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium text-gray-700">{t('recipes.ingredients')}</span>
        <button
          type="button"
          onClick={() => onChange([...rows, { stockItemId: '', quantity: 0 }])}
          className="text-sm text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
        >
          <Plus className="h-3 w-3" /> {t('recipes.addIngredient')}
        </button>
      </div>
      <div className="space-y-2">
        {rows.map((row, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <select
              value={row.stockItemId}
              // Another item may be kept in another unit, so its conversion
              // does not carry over.
              onChange={(e) =>
                update(idx, { stockItemId: e.target.value, recipeUnit: null, conversionFactor: null })
              }
              aria-label={t('recipes.ingredients')}
              className="min-w-0 flex-1 border rounded-lg px-3 py-2 text-sm"
            >
              <option value="">—</option>
              {stockItems.map((si) => (
                <option key={si.id} value={si.id}>{si.name} ({t(`units.${si.unit}`)})</option>
              ))}
            </select>
            <input
              type="number"
              step="0.001"
              min={0}
              placeholder={t('recipes.quantity')}
              aria-label={t('recipes.quantity')}
              value={row.quantity || ''}
              onChange={(e) => update(idx, { quantity: parseFloat(e.target.value) || 0 })}
              className="w-24 border rounded-lg px-3 py-2 text-sm"
            />
            {(canBeEmpty || rows.length > 1) && (
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, i) => i !== idx))}
                aria-label={t('common.delete')}
                className="p-1 text-red-400 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default IngredientRows;
