import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Button from '../ui/Button';
import { useListBranches } from '../../features/branches/branchesApi';
import { useBranchPrices, useSetBranchPrices } from '../../features/priceRules/priceRulesApi';

interface Props {
  productId?: string;
  catalogPrice?: number;
}

/**
 * Şube bazlı fiyat: each branch may sell the product at its own price.
 * Empty = the catalog price. Shown only when the business has 2+ branches.
 */
export default function BranchPricesSection({ productId, catalogPrice }: Props) {
  const { t } = useTranslation('menu');
  const { data: branches = [] } = useListBranches();
  const { data: saved } = useBranchPrices(productId);
  const setPrices = useSetBranchPrices(productId);
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!saved) return;
    setValues(Object.fromEntries(saved.map((s) => [s.branchId, String(Number(s.price))])));
  }, [saved]);

  if (branches.length < 2) return null;
  if (!productId) {
    return <p className="text-xs text-slate-500">{t('priceRules.branchSaveFirst')}</p>;
  }

  const save = () => {
    setPrices.mutate(
      branches.map((b) => {
        const raw = (values[b.id] ?? '').replace(',', '.').trim();
        const n = raw === '' ? null : Number(raw);
        return { branchId: b.id, price: n !== null && Number.isFinite(n) ? n : null };
      }),
    );
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500">{t('priceRules.branchHelp')}</p>
      {branches.map((b) => (
        <label key={b.id} className="flex items-center gap-3 text-sm text-slate-700">
          <span className="w-40 truncate">{b.name}</span>
          <input
            inputMode="decimal"
            value={values[b.id] ?? ''}
            placeholder={catalogPrice != null ? String(catalogPrice) : ''}
            onChange={(e) => setValues((v) => ({ ...v, [b.id]: e.target.value }))}
            className="w-32 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            aria-label={`${b.name} ${t('priceRules.branchPrice')}`}
          />
        </label>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={save} isLoading={setPrices.isPending}>
        {t('priceRules.saveBranchPrices')}
      </Button>
    </div>
  );
}
