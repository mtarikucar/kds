import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  useLoyaltySettings,
  useSaveLoyaltySettings,
  type LoyaltySettings,
  type LoyaltyTierKey,
} from '../../features/customers/customersApi';

const TIERS: LoyaltyTierKey[] = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'];

/** Sadakat kuralları: earn rate, point value, bonuses, tier thresholds/multipliers. */
const LoyaltySettingsModal = ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => {
  const { t } = useTranslation('customers');
  const { data } = useLoyaltySettings(isOpen);
  const save = useSaveLoyaltySettings();
  const [form, setForm] = useState<LoyaltySettings | null>(null);

  useEffect(() => {
    if (isOpen && data) setForm(structuredClone(data));
  }, [isOpen, data]);

  if (!isOpen) return null;

  const set = (k: keyof Omit<LoyaltySettings, 'tiers'>, v: string) =>
    setForm((f) => (f ? { ...f, [k]: Number(v) } : f));
  const setTier = (tier: LoyaltyTierKey, k: 'threshold' | 'multiplier', v: string) =>
    setForm((f) =>
      f ? { ...f, tiers: { ...f.tiers, [tier]: { ...f.tiers[tier], [k]: Number(v) } } } : f,
    );

  const submit = () => {
    if (!form) return;
    save.mutate(
      {
        pointsPerCurrencyUnit: form.pointsPerCurrencyUnit,
        currencyPerPoint: form.currencyPerPoint,
        minRedeemPoints: form.minRedeemPoints,
        welcomeBonus: form.welcomeBonus,
        birthdayBonus: form.birthdayBonus,
        tiers: Object.fromEntries(
          TIERS.map((k) => [k, { threshold: form.tiers[k].threshold, multiplier: form.tiers[k].multiplier }]),
        ),
      },
      {
        onSuccess: () => {
          toast.success(t('loyaltySettings.saved'));
          onClose();
        },
        onError: (e) => toast.error(getApiErrorMessage(e, t('loyaltySettings.saveFailed'))),
      },
    );
  };

  const field = (k: keyof Omit<LoyaltySettings, 'tiers'>, step = '1') => (
    <label className="flex flex-col gap-1 text-sm text-slate-700">
      {t(`loyaltySettings.fields.${k}`)}
      <input
        type="number"
        min={0}
        step={step}
        className="rounded-lg border border-slate-300 px-3 py-2"
        value={form ? String(form[k]) : ''}
        onChange={(e) => set(k, e.target.value)}
      />
    </label>
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('loyaltySettings.title')} size="lg">
      {!form ? (
        <p className="text-sm text-slate-500">…</p>
      ) : (
        <div className="space-y-5">
          <p className="text-sm text-slate-600">{t('loyaltySettings.help')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {field('pointsPerCurrencyUnit', '0.1')}
            {field('currencyPerPoint', '0.01')}
            {field('minRedeemPoints')}
            {field('welcomeBonus')}
            {field('birthdayBonus')}
          </div>
          <p className="text-xs text-slate-500">
            {t('loyaltySettings.example', {
              earn: Math.floor(100 * form.pointsPerCurrencyUnit),
              value: (Math.floor(100 * form.pointsPerCurrencyUnit) * form.currencyPerPoint).toFixed(2),
            })}
          </p>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-800">{t('loyaltySettings.tiers')}</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 font-medium" />
                  <th className="py-1 font-medium">{t('loyaltySettings.threshold')}</th>
                  <th className="py-1 font-medium">{t('loyaltySettings.multiplier')}</th>
                </tr>
              </thead>
              <tbody>
                {TIERS.map((k) => (
                  <tr key={k}>
                    <td className="py-1 pr-2 font-medium text-slate-800">{t(`loyaltySettings.tierNames.${k}`)}</td>
                    <td className="py-1 pr-2">
                      <input
                        type="number"
                        min={0}
                        disabled={k === 'BRONZE'}
                        aria-label={`${k} ${t('loyaltySettings.threshold')}`}
                        className="w-28 rounded border border-slate-300 px-2 py-1 disabled:bg-slate-100"
                        value={form.tiers[k].threshold}
                        onChange={(e) => setTier(k, 'threshold', e.target.value)}
                      />
                    </td>
                    <td className="py-1">
                      <input
                        type="number"
                        min={0}
                        step="0.05"
                        aria-label={`${k} ${t('loyaltySettings.multiplier')}`}
                        className="w-24 rounded border border-slate-300 px-2 py-1"
                        value={form.tiers[k].multiplier}
                        onChange={(e) => setTier(k, 'multiplier', e.target.value)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-slate-500">{t('loyaltySettings.tiersHelp')}</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              {t('loyaltySettings.cancel')}
            </Button>
            <Button onClick={submit} disabled={save.isPending}>
              {t('loyaltySettings.save')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default LoyaltySettingsModal;
