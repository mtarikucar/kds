import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Scale } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import { readScaleGrams, scaleSupported } from '../../lib/scale';
import type { Product } from '../../types';

interface Props {
  product: Product | null;
  onClose: () => void;
  onConfirm: (product: Product, grams: number) => void;
}

/** Tartılı satış: enter or read the weight, see the price, add to cart. */
export default function WeighModal({ product, onClose, onConfirm }: Props) {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();
  const [kg, setKg] = useState('');
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setKg('');
    setError(null);
  }, [product?.id]);

  if (!product) return null;

  const grams = Math.round(Number(kg.replace(',', '.')) * 1000);
  const valid = Number.isFinite(grams) && grams >= 1 && grams <= 100000;
  const perKg = Number(product.price);

  const read = async () => {
    setReading(true);
    setError(null);
    try {
      const g = await readScaleGrams();
      setKg((g / 1000).toFixed(3).replace('.', ','));
    } catch (e) {
      setError(
        (e as Error)?.message === 'no-data' ? t('weigh.noData') : t('weigh.readFailed'),
      );
    } finally {
      setReading(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={product.name} size="sm">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onConfirm(product, grams);
        }}
      >
        <p className="text-sm text-slate-600">
          {t('weigh.perKg', { price: formatPrice(perKg) })}
        </p>
        <label className="block text-sm font-medium text-slate-700">
          {t('weigh.weight')}
          <div className="mt-1 flex items-center gap-2">
            <input
              autoFocus
              inputMode="decimal"
              value={kg}
              onChange={(e) => setKg(e.target.value)}
              placeholder="0,000"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-lg tabular-nums"
            />
            <span className="text-slate-500">kg</span>
          </div>
        </label>
        {scaleSupported() && (
          <Button type="button" variant="outline" onClick={read} isLoading={reading} className="w-full">
            <Scale className="mr-2 h-4 w-4" />
            {t('weigh.readScale')}
          </Button>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
          <span className="text-sm text-slate-600">{t('weigh.total')}</span>
          <span className="text-lg font-bold tabular-nums">
            {valid ? formatPrice(Math.round(perKg * grams / 10) / 100) : '—'}
          </span>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
            {t('weigh.cancel')}
          </Button>
          <Button type="submit" className="flex-1" disabled={!valid}>
            {t('weigh.add')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
