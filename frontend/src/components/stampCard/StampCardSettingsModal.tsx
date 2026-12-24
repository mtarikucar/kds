import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import { useCategories } from '../../features/menu/menuApi';
import {
  useSaveStampCardSettings,
  useStampCardSettings,
  type StampCardSettings,
} from '../../features/stampCard/stampCardApi';
import StampDots from './StampDots';

const DAYS = [1, 2, 3, 4, 5, 6, 0];

/** Damga kartı rules: N stamps → reward, which items count, double-stamp hours. */
export default function StampCardSettingsModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation(['customers', 'menu']);
  const { data } = useStampCardSettings(isOpen);
  const { data: categories = [] } = useCategories();
  const save = useSaveStampCardSettings();
  const [form, setForm] = useState<StampCardSettings | null>(null);

  useEffect(() => {
    if (isOpen && data) setForm(structuredClone(data));
  }, [isOpen, data]);

  if (!isOpen || !form) return null;

  const patch = (p: Partial<StampCardSettings>) => setForm((f) => (f ? { ...f, ...p } : f));
  const toggleCat = (id: string) =>
    patch({
      categoryIds: form.categoryIds.includes(id)
        ? form.categoryIds.filter((x) => x !== id)
        : [...form.categoryIds, id],
    });
  const setWindow = (i: number, p: Partial<StampCardSettings['bonusWindows'][number]>) =>
    patch({ bonusWindows: form.bonusWindows.map((w, j) => (j === i ? { ...w, ...p } : w)) });

  const submit = () => {
    const bad = form.bonusWindows.find((w) => !w.daysOfWeek.length || w.startTime === w.endTime);
    if (bad) {
      toast.error(t('stampCard.windowInvalid'));
      return;
    }
    save.mutate(form, {
      onSuccess: () => {
        toast.success(t('stampCard.saved'));
        onClose();
      },
      onError: (e) => toast.error(getApiErrorMessage(e, t('stampCard.saveFailed'))),
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('stampCard.title')} size="lg">
      <div className="space-y-5">
        <p className="text-sm text-slate-600">{t('stampCard.intro')}</p>

        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
          <span className="text-sm font-medium text-slate-800">{t('stampCard.enabled')}</span>
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={form.enabled}
            onChange={(e) => patch({ enabled: e.target.checked })}
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm text-slate-700">
            {t('stampCard.stampsRequired')}
            <input
              type="number"
              min={2}
              max={30}
              value={form.stampsRequired}
              onChange={(e) => patch({ stampsRequired: Math.min(30, Math.max(2, Number(e.target.value) || 2)) })}
              className="rounded-md border border-slate-300 px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-slate-700">
            {t('stampCard.rewardLabel')}
            <input
              type="text"
              maxLength={60}
              value={form.rewardLabel}
              placeholder={t('stampCard.rewardPlaceholder')}
              onChange={(e) => patch({ rewardLabel: e.target.value })}
              className="rounded-md border border-slate-300 px-3 py-2"
            />
          </label>
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          <p className="mb-2 text-xs text-slate-500">
            {t('stampCard.preview', { count: form.stampsRequired, reward: form.rewardLabel })}
          </p>
          <StampDots required={form.stampsRequired} filled={Math.min(2, form.stampsRequired)} size="sm" />
        </div>

        <fieldset>
          <legend className="text-sm font-medium text-slate-800">{t('stampCard.whatCounts')}</legend>
          <p className="mb-2 text-xs text-slate-500">
            {form.categoryIds.length ? t('stampCard.perItem') : t('stampCard.perOrder')}
          </p>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={form.categoryIds.includes(c.id)}
                onClick={() => toggleCat(c.id)}
                className={`rounded-chip border px-3 py-1 text-xs ${form.categoryIds.includes(c.id) ? 'border-primary-600 bg-primary-50 text-primary-700' : 'border-slate-300 text-slate-600'}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-800">{t('stampCard.bonusTitle')}</legend>
          <p className="text-xs text-slate-500">{t('stampCard.bonusHint')}</p>
          {form.bonusWindows.map((w, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap gap-1">
                {DAYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={w.daysOfWeek.includes(d)}
                    onClick={() =>
                      setWindow(i, {
                        daysOfWeek: w.daysOfWeek.includes(d)
                          ? w.daysOfWeek.filter((x) => x !== d)
                          : [...w.daysOfWeek, d],
                      })
                    }
                    className={`rounded-chip border px-2.5 py-1 text-xs ${w.daysOfWeek.includes(d) ? 'border-primary-600 bg-primary-50 text-primary-700' : 'border-slate-300 text-slate-600'}`}
                  >
                    {t(`menu:priceRules.days.${d}`)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <input
                  type="time"
                  aria-label={t('stampCard.start')}
                  value={w.startTime}
                  onChange={(e) => setWindow(i, { startTime: e.target.value })}
                  className="rounded-md border border-slate-300 px-2 py-1"
                />
                <span>–</span>
                <input
                  type="time"
                  aria-label={t('stampCard.end')}
                  value={w.endTime}
                  onChange={(e) => setWindow(i, { endTime: e.target.value })}
                  className="rounded-md border border-slate-300 px-2 py-1"
                />
                <select
                  aria-label={t('stampCard.multiplier')}
                  value={w.multiplier}
                  onChange={(e) => setWindow(i, { multiplier: Number(e.target.value) })}
                  className="rounded-md border border-slate-300 px-2 py-1"
                >
                  {[2, 3].map((m) => (
                    <option key={m} value={m}>
                      {t('stampCard.multiplierOption', { count: m })}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => patch({ bonusWindows: form.bonusWindows.filter((_, j) => j !== i) })}
                  className="ms-auto rounded p-1 text-red-600 hover:bg-red-50"
                  aria-label={t('stampCard.removeWindow')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
          {form.bonusWindows.length < 10 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                patch({
                  bonusWindows: [
                    ...form.bonusWindows,
                    { daysOfWeek: [1, 2, 3, 4, 5], startTime: '14:00', endTime: '17:00', multiplier: 2 },
                  ],
                })
              }
            >
              <Plus className="mr-1 h-4 w-4" />
              {t('stampCard.addWindow')}
            </Button>
          )}
        </fieldset>

        <div className="flex gap-3">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
            {t('common:app.cancel')}
          </Button>
          <Button type="button" className="flex-1" onClick={submit} isLoading={save.isPending}>
            {t('common:app.save')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
