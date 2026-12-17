import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Bike, Copy } from 'lucide-react';
import { useGetPosSettings, useUpdatePosSettings } from '../../features/pos/posApi';
import { useAuthStore } from '../../store/authStore';
import { SettingsSection, SettingsGroup, SettingsDivider } from './SettingsSection';
import { SettingsToggle } from './SettingsToggle';
import { normalizeWhatsApp } from './normalizeWhatsApp';

/**
 * Own online delivery + WhatsApp ordering. Saved with an explicit button
 * (not autosave) so a half-typed phone number never hits the server.
 */
const OnlineOrderSettings = () => {
  const { t } = useTranslation('settings');
  const { data } = useGetPosSettings();
  const { mutateAsync, isPending } = useUpdatePosSettings();
  const tenantId = useAuthStore((s) => s.user?.tenantId);

  const [enabled, setEnabled] = useState(false);
  const [minText, setMinText] = useState('0');
  const [note, setNote] = useState('');
  const [whatsapp, setWhatsapp] = useState('');

  useEffect(() => {
    if (!data) return;
    const d = data as any;
    setEnabled(!!d.enableOnlineDelivery);
    setMinText(String(Number(d.onlineDeliveryMinOrder ?? 0)));
    setNote(d.onlineDeliveryNote ?? '');
    setWhatsapp(d.whatsappOrderNumber ?? '');
  }, [data]);

  const basePath = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  const link = tenantId ? `${window.location.origin}${basePath}/qr-menu/${tenantId}` : '';

  const save = async () => {
    const min = Number(minText.replace(',', '.'));
    if (!Number.isFinite(min) || min < 0 || min > 100000) {
      toast.error(t('onlineOrder.minInvalid'));
      return;
    }
    const wa = whatsapp.trim() ? normalizeWhatsApp(whatsapp) : null;
    if (whatsapp.trim() && !wa) {
      toast.error(t('onlineOrder.whatsappInvalid'));
      return;
    }
    try {
      await mutateAsync({
        enableOnlineDelivery: enabled,
        onlineDeliveryMinOrder: Math.round(min * 100) / 100,
        onlineDeliveryNote: note.trim() || null,
        whatsappOrderNumber: wa,
      });
      if (wa) setWhatsapp(wa);
      toast.success(t('autoSave.savedSuccess'));
    } catch {
      toast.error(t('settingsFailed'));
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t('onlineOrder.linkCopied'));
    } catch {
      /* clipboard blocked: the link is visible to copy by hand */
    }
  };

  return (
    <SettingsSection
      title={t('onlineOrder.title')}
      description={t('onlineOrder.description')}
      icon={<Bike className="w-4 h-4" />}
    >
      <SettingsGroup>
        <SettingsToggle
          label={t('onlineOrder.enable')}
          description={t('onlineOrder.enableDesc')}
          checked={enabled}
          onChange={setEnabled}
        />
        <SettingsDivider />
        <div className="grid gap-3 py-3 sm:grid-cols-2">
          <label className="text-sm text-slate-700">
            {t('onlineOrder.minOrder')}
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              inputMode="decimal"
              value={minText}
              onChange={(e) => setMinText(e.target.value)}
            />
          </label>
          <label className="text-sm text-slate-700">
            {t('onlineOrder.whatsapp')}
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              inputMode="tel"
              placeholder="0555 111 22 33"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
            />
          </label>
          <label className="text-sm text-slate-700 sm:col-span-2">
            {t('onlineOrder.note')}
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              maxLength={200}
              placeholder={t('onlineOrder.notePlaceholder')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        </div>
        <p className="pb-2 text-xs text-slate-500">{t('onlineOrder.whatsappDesc')}</p>
        {link && (
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-2 text-xs">
            <span className="text-slate-600">{t('onlineOrder.link')}</span>
            <code className="flex-1 truncate">{link}</code>
            <button
              type="button"
              onClick={copy}
              className="rounded p-1 text-slate-600 hover:bg-slate-200"
              aria-label={t('onlineOrder.copy')}
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="flex justify-end pt-3">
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

export default OnlineOrderSettings;
