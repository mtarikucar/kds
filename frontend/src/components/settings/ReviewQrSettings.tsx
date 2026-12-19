import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Star } from 'lucide-react';
import QRCode from 'react-qr-code';
import { useGetPosSettings, useUpdatePosSettings } from '../../features/pos/posApi';
import { SettingsSection, SettingsGroup } from './SettingsSection';

/**
 * "Bizi değerlendirin": the business's Google review link, printed as a QR
 * at the bottom of every receipt so guests can leave a review from their
 * phone. Empty = no QR.
 */
const ReviewQrSettings = () => {
  const { t } = useTranslation('settings');
  const { data } = useGetPosSettings();
  const { mutateAsync, isPending } = useUpdatePosSettings();
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (data) setUrl((data as any).googleReviewUrl ?? '');
  }, [data]);

  const trimmed = url.trim();
  const valid = trimmed === '' || /^https:\/\/\S+$/.test(trimmed);

  const save = async () => {
    if (!valid) {
      toast.error(t('reviewQr.invalid'));
      return;
    }
    try {
      await mutateAsync({ googleReviewUrl: trimmed || null } as any);
      toast.success(t('autoSave.savedSuccess'));
    } catch {
      toast.error(t('settingsFailed'));
    }
  };

  return (
    <SettingsSection
      title={t('reviewQr.title')}
      description={t('reviewQr.description')}
      icon={<Star className="w-4 h-4" />}
    >
      <SettingsGroup>
        <div className="flex flex-col gap-4 py-3 sm:flex-row sm:items-start">
          <label className="flex-1 text-sm text-slate-700">
            {t('reviewQr.link')}
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              placeholder="https://g.page/r/.../review"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              inputMode="url"
            />
            <span className="mt-1 block text-xs text-slate-500">{t('reviewQr.howTo')}</span>
          </label>
          {trimmed && valid && (
            <div className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-600">
              <QRCode value={trimmed} size={96} level="M" />
              {t('reviewQr.preview')}
            </div>
          )}
        </div>
        <div className="flex justify-end pb-1">
          <button
            type="button"
            onClick={save}
            disabled={isPending}
            className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {t('onlineOrder.save')}
          </button>
        </div>
      </SettingsGroup>
    </SettingsSection>
  );
};

export default ReviewQrSettings;
