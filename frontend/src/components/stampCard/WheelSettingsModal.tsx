import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  useSaveWheelSettings,
  useWheelSettings,
  type WheelSettings,
} from '../../features/stampCard/stampCardApi';

/** Çarkıfelek: slices (prize + chance), how often a guest may spin, validity. */
export default function WheelSettingsModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { t } = useTranslation('customers');
  const { data } = useWheelSettings(isOpen);
  const save = useSaveWheelSettings();
  const [form, setForm] = useState<WheelSettings | null>(null);

  useEffect(() => {
    if (isOpen && data) setForm(structuredClone(data));
  }, [isOpen, data]);

  if (!isOpen || !form) return null;

  const total = form.slices.reduce((a, s) => a + (Number(s.weight) || 0), 0);
  const patch = (p: Partial<WheelSettings>) => setForm((f) => (f ? { ...f, ...p } : f));
  const setSlice = (i: number, p: Partial<WheelSettings['slices'][number]>) =>
    patch({ slices: form.slices.map((s, j) => (j === i ? { ...s, ...p } : s)) });

  const submit = () => {
    if (form.slices.length < 2 || form.slices.some((s) => !s.label.trim()) || total <= 0) {
      toast.error(t('wheel.invalid'));
      return;
    }
    save.mutate(form, {
      onSuccess: () => {
        toast.success(t('wheel.saved'));
        onClose();
      },
      onError: (e) => toast.error(getApiErrorMessage(e, t('wheel.saveFailed'))),
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('wheel.title')} size="lg">
      <div className="space-y-5">
        <p className="text-sm text-slate-600">{t('wheel.intro')}</p>
        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
          <span className="text-sm font-medium text-slate-800">{t('wheel.enabled')}</span>
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={form.enabled}
            onChange={(e) => patch({ enabled: e.target.checked })}
          />
        </label>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-800">{t('wheel.slices')}</legend>
          <div className="grid grid-cols-[1fr_90px_80px_32px] gap-2 text-xs text-slate-500">
            <span>{t('wheel.prize')}</span>
            <span>{t('wheel.chance')}</span>
            <span>{t('wheel.isPrize')}</span>
            <span />
          </div>
          {form.slices.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_90px_80px_32px] items-center gap-2">
              <input
                type="text"
                maxLength={40}
                value={s.label}
                aria-label={t('wheel.prize')}
                onChange={(e) => setSlice(i, { label: e.target.value })}
                className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
              />
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={s.weight}
                  aria-label={t('wheel.chance')}
                  onChange={(e) => setSlice(i, { weight: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
                  className="w-16 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                />
                <span className="text-xs text-slate-500">
                  {total > 0 ? `${Math.round((s.weight / total) * 100)}%` : '0%'}
                </span>
              </div>
              <input
                type="checkbox"
                className="h-5 w-5 justify-self-center"
                checked={s.win}
                aria-label={t('wheel.isPrize')}
                onChange={(e) => setSlice(i, { win: e.target.checked })}
              />
              <button
                type="button"
                disabled={form.slices.length <= 2}
                onClick={() => patch({ slices: form.slices.filter((_, j) => j !== i) })}
                className="rounded p-1 text-red-600 hover:bg-red-50 disabled:opacity-30"
                aria-label={t('wheel.removeSlice')}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          {form.slices.length < 12 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => patch({ slices: [...form.slices, { label: '', weight: 10, win: true }] })}
            >
              <Plus className="mr-1 h-4 w-4" />
              {t('wheel.addSlice')}
            </Button>
          )}
          <p className="text-xs text-slate-500">{t('wheel.slicesHint')}</p>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm text-slate-700">
            {t('wheel.cooldownDays')}
            <input
              type="number"
              min={1}
              max={90}
              value={form.cooldownDays}
              onChange={(e) => patch({ cooldownDays: Math.min(90, Math.max(1, Number(e.target.value) || 1)) })}
              className="rounded-md border border-slate-300 px-3 py-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-slate-700">
            {t('wheel.validDays')}
            <input
              type="number"
              min={1}
              max={90}
              value={form.validDays}
              onChange={(e) => patch({ validDays: Math.min(90, Math.max(1, Number(e.target.value) || 1)) })}
              className="rounded-md border border-slate-300 px-3 py-2"
            />
          </label>
        </div>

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
