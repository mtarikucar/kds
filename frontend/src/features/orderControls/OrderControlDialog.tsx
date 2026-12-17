import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Modal from '../../components/ui/Modal';
import Button from '../../components/ui/Button';
import { useOrderControlPrompt } from './orderControlPrompt';

const QUICK_REASONS = [
  'customerChanged',
  'wrongEntry',
  'outOfStock',
  'tooSlow',
  'quality',
  'hospitality',
] as const;

/**
 * Global reason / manager-PIN dialog for indirim, iptal, ikram and kalem
 * silme. Mounted once at the app root; opened by the api interceptor.
 */
export function OrderControlDialog() {
  const { t } = useTranslation('pos');
  const challenge = useOrderControlPrompt((s) => s.challenge);
  const answer = useOrderControlPrompt((s) => s.answer);
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');

  useEffect(() => {
    if (challenge) setPin('');
    if (challenge && !challenge.wrongPin) setReason('');
  }, [challenge]);

  if (!challenge) return null;
  const { needReason, needApproval, wrongPin, actions } = challenge;
  const canSubmit =
    (!needReason || reason.trim().length >= 2) &&
    (!needApproval || /^\d{4,8}$/.test(pin));

  const submit = () => {
    if (!canSubmit) return;
    answer({
      reason: reason.trim() || undefined,
      approverPin: needApproval ? pin : undefined,
    });
  };

  return (
    <Modal
      isOpen
      onClose={() => answer(null)}
      title={needApproval ? t('orderControls.title') : t('orderControls.titleReason')}
      size="sm"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {actions && actions.length > 0 && (
          <p className="text-sm font-medium text-slate-700">
            {actions.map((a) => t(`orderControls.actions.${a}`, a)).join(' · ')}
          </p>
        )}
        {(needReason || reason) && (
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="oc-reason">
              {t('orderControls.reasonLabel')}
            </label>
            <div className="mb-2 flex flex-wrap gap-2">
              {QUICK_REASONS.map((k) => {
                const label = t(`orderControls.quickReasons.${k}`);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setReason(label)}
                    className={`rounded-full border px-3 py-1 text-xs ${
                      reason === label
                        ? 'border-primary-600 bg-primary-50 text-primary-700'
                        : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <input
              id="oc-reason"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={reason}
              maxLength={300}
              placeholder={t('orderControls.reasonPlaceholder')}
              onChange={(e) => setReason(e.target.value)}
              autoFocus={!needApproval || !wrongPin}
            />
          </div>
        )}
        {needApproval && (
          <div>
            <p className="mb-2 text-sm text-slate-600">{t('orderControls.pinHint')}</p>
            <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="oc-pin">
              {t('orderControls.pinLabel')}
            </label>
            <input
              id="oc-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-lg tracking-widest"
              value={pin}
              maxLength={8}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              autoFocus={!!wrongPin}
            />
            {wrongPin && (
              <p className="mt-1 text-sm text-red-600" role="alert">
                {t('orderControls.wrongPin')}
              </p>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => answer(null)}>
            {t('orderControls.cancel')}
          </Button>
          <Button type="submit" disabled={!canSubmit}>
            {t('orderControls.confirm')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default OrderControlDialog;
