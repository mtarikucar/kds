import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import {
  useCreateVirtualBrand,
  useDeleteVirtualBrand,
  useUpdateVirtualBrand,
  useVirtualBrands,
} from '../../features/virtualBrands/virtualBrandsApi';

const COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#0ea5e9', '#6366f1', '#a855f7', '#ec4899'];

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Virtual brands (cloud kitchen): one kitchen, several delivery brands.
 * A brand owns categories (picked in the category form); orders are tagged
 * and filtered by brand from the categories of their items.
 */
export default function VirtualBrandsModal({ isOpen, onClose }: Props) {
  const { t } = useTranslation('menu');
  const { data: brands = [] } = useVirtualBrands();
  const create = useCreateVirtualBrand();
  const update = useUpdateVirtualBrand();
  const remove = useDeleteVirtualBrand();
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]);

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    create.mutate(
      { name: name.trim(), color },
      {
        onSuccess: () => {
          setName('');
          toast.success(t('brands.created'));
        },
      },
    );
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('brands.title')} size="md">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t('brands.help')}</p>
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-[10rem] text-sm text-slate-700">
            {t('brands.name')}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder={t('brands.namePlaceholder')}
            />
          </label>
          <div className="flex gap-1" role="radiogroup" aria-label={t('brands.color')}>
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={c}
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-full border-2 ${color === c ? 'border-slate-900' : 'border-white'}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <Button type="submit" isLoading={create.isPending} disabled={!name.trim()}>
            {t('brands.add')}
          </Button>
        </form>

        {brands.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">{t('brands.empty')}</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {brands.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-3 py-2">
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: b.color ?? '#64748b' }} />
                <span className="flex-1 text-sm font-medium text-slate-800">{b.name}</span>
                <span className="text-xs text-slate-500">
                  {t('brands.categoryCount', { count: b._count?.categories ?? 0 })}
                </span>
                <label className="flex items-center gap-1 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={b.isActive}
                    onChange={(e) => update.mutate({ id: b.id, isActive: e.target.checked })}
                  />
                  {t('brands.active')}
                </label>
                <button
                  type="button"
                  aria-label={t('brands.delete')}
                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  onClick={() => {
                    if (window.confirm(t('brands.deleteConfirm', { name: b.name }))) {
                      remove.mutate(b.id);
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
