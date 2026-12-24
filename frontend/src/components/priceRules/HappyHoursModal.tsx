import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Trash2 } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { useCategories } from '../../features/menu/menuApi';
import { useListBranches } from '../../features/branches/branchesApi';
import {
  useDeleteHappyHour,
  useHappyHours,
  useSaveHappyHour,
  type HappyHour,
  type HappyHourInput,
} from '../../features/priceRules/priceRulesApi';

const DAYS = [1, 2, 3, 4, 5, 6, 0];

const empty = (): HappyHourInput & { id?: string } => ({
  name: 'Happy hour',
  daysOfWeek: [1, 2, 3, 4, 5],
  startTime: '16:00',
  endTime: '18:00',
  discountPercent: 20,
  categoryIds: [],
  productIds: [],
  branchId: null,
  isActive: true,
});

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

/** Weekly time windows that take a % off the menu or some categories. */
export default function HappyHoursModal({ isOpen, onClose }: Props) {
  const { t } = useTranslation('menu');
  const { data: rules = [] } = useHappyHours();
  const { data: categories = [] } = useCategories();
  const { data: branches = [] } = useListBranches();
  const save = useSaveHappyHour();
  const remove = useDeleteHappyHour();
  const [form, setForm] = useState<(HappyHourInput & { id?: string }) | null>(null);

  const edit = (r: HappyHour) =>
    setForm({ ...r, discountPercent: Number(r.discountPercent) });

  const toggle = <K extends 'daysOfWeek' | 'categoryIds'>(key: K, v: HappyHourInput[K][number]) =>
    setForm((f) => {
      if (!f) return f;
      const list = f[key] as (typeof v)[];
      return { ...f, [key]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] };
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    save.mutate(form, { onSuccess: () => setForm(null) });
  };

  const dayName = (d: number) => t(`priceRules.days.${d}`);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('priceRules.happyTitle')} size="lg">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t('priceRules.happyHelp')}</p>

        {!form && (
          <>
            {rules.length === 0 ? (
              <p className="py-3 text-center text-sm text-slate-400">{t('priceRules.happyEmpty')}</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {rules.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <div className="flex-1">
                      <p className={`font-medium ${r.isActive ? 'text-slate-800' : 'text-slate-400 line-through'}`}>
                        {r.name} · %{Number(r.discountPercent)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {DAYS.filter((d) => r.daysOfWeek.includes(d)).map(dayName).join(', ')} ·{' '}
                        {r.startTime}–{r.endTime} ·{' '}
                        {r.categoryIds.length === 0
                          ? t('priceRules.wholeMenu')
                          : t('priceRules.categoryCount', { count: r.categoryIds.length })}
                      </p>
                    </div>
                    <button type="button" aria-label={t('priceRules.edit')} onClick={() => edit(r)} className="rounded p-1 text-slate-500 hover:bg-slate-100">
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={t('priceRules.delete')}
                      onClick={() => window.confirm(t('priceRules.deleteConfirm', { name: r.name })) && remove.mutate(r.id)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Button onClick={() => setForm(empty())}>{t('priceRules.add')}</Button>
          </>
        )}

        {form && (
          <form onSubmit={submit} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm text-slate-700 sm:col-span-2">
                {t('priceRules.name')}
                <input
                  value={form.name}
                  maxLength={40}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-sm text-slate-700">
                {t('priceRules.discount')}
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={form.discountPercent}
                  onChange={(e) => setForm({ ...form, discountPercent: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-sm text-slate-700">
                {t('priceRules.start')}
                <input
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-sm text-slate-700">
                {t('priceRules.end')}
                <input
                  type="time"
                  value={form.endTime}
                  onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              {branches.length > 1 && (
                <label className="text-sm text-slate-700">
                  {t('priceRules.branch')}
                  <select
                    value={form.branchId ?? ''}
                    onChange={(e) => setForm({ ...form, branchId: e.target.value || null })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">{t('priceRules.allBranches')}</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <fieldset>
              <legend className="text-sm text-slate-700">{t('priceRules.daysLabel')}</legend>
              <div className="mt-1 flex flex-wrap gap-1">
                {DAYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={form.daysOfWeek.includes(d)}
                    onClick={() => toggle('daysOfWeek', d)}
                    className={`rounded-chip border px-3 py-1 text-xs ${form.daysOfWeek.includes(d) ? 'border-primary-600 bg-primary-50 text-primary-700' : 'border-slate-300 text-slate-600'}`}
                  >
                    {dayName(d)}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-sm text-slate-700">{t('priceRules.scope')}</legend>
              <p className="text-xs text-slate-500">{t('priceRules.scopeHelp')}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={form.categoryIds.includes(c.id)}
                    onClick={() => toggle('categoryIds', c.id)}
                    className={`rounded-chip border px-3 py-1 text-xs ${form.categoryIds.includes(c.id) ? 'border-primary-600 bg-primary-50 text-primary-700' : 'border-slate-300 text-slate-600'}`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              />
              {t('priceRules.active')}
            </label>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setForm(null)}>
                {t('priceRules.cancel')}
              </Button>
              <Button type="submit" isLoading={save.isPending} disabled={!form.name.trim() || form.daysOfWeek.length === 0}>
                {t('priceRules.save')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
