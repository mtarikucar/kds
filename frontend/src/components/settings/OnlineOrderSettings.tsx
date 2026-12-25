import { lazy, Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Bike, Copy } from 'lucide-react';
import { useGetPosSettings, useUpdatePosSettings } from '../../features/pos/posApi';
import { useAuthStore } from '../../store/authStore';
import { SettingsSection, SettingsGroup, SettingsDivider } from './SettingsSection';
import { SettingsToggle } from './SettingsToggle';
import { normalizeWhatsApp } from './normalizeWhatsApp';
import { useGetTenantSettings } from '../../hooks/useCurrency';
import { publicOrigin } from '../../lib/env';

// Leaflet is heavy; only load it when the zone section is on screen.
const DeliveryZoneMap = lazy(() => import('./DeliveryZoneMap'));

const parseMoney = (v: string) => Number(v.replace(',', '.'));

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
  const [pickup, setPickup] = useState(false);
  const [feeText, setFeeText] = useState('0');
  const [freeOverText, setFreeOverText] = useState('0');
  const [radiusKm, setRadiusKm] = useState(0);
  const { data: tenantSettings } = useGetTenantSettings();
  const lat = (tenantSettings as any)?.latitude;
  const lng = (tenantSettings as any)?.longitude;
  const hasLocation = typeof lat === 'number' && typeof lng === 'number';

  useEffect(() => {
    if (!data) return;
    const d = data as any;
    setEnabled(!!d.enableOnlineDelivery);
    setMinText(String(Number(d.onlineDeliveryMinOrder ?? 0)));
    setNote(d.onlineDeliveryNote ?? '');
    setWhatsapp(d.whatsappOrderNumber ?? '');
    setPickup(!!d.enableOnlinePickup);
    setFeeText(String(Number(d.onlineDeliveryFee ?? 0)));
    setFreeOverText(String(Number(d.onlineDeliveryFreeOver ?? 0)));
    setRadiusKm(Number(d.onlineDeliveryRadiusKm ?? 0));
  }, [data]);

  const basePath = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  const link = tenantId ? `${publicOrigin()}${basePath}/qr-menu/${tenantId}` : '';

  const save = async () => {
    const min = parseMoney(minText);
    if (!Number.isFinite(min) || min < 0 || min > 100000) {
      toast.error(t('onlineOrder.minInvalid'));
      return;
    }
    const fee = parseMoney(feeText);
    const freeOver = parseMoney(freeOverText);
    if (
      !Number.isFinite(fee) || fee < 0 || fee > 10000 ||
      !Number.isFinite(freeOver) || freeOver < 0 || freeOver > 100000
    ) {
      toast.error(t('onlineOrder.feeInvalid'));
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
        enableOnlinePickup: pickup,
        onlineDeliveryFee: Math.round(fee * 100) / 100,
        onlineDeliveryFreeOver: Math.round(freeOver * 100) / 100,
        onlineDeliveryRadiusKm: radiusKm,
      } as any);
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
        <SettingsToggle
          label={t('onlineOrder.pickup')}
          description={t('onlineOrder.pickupDesc')}
          checked={pickup}
          onChange={setPickup}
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
          <label className="text-sm text-slate-700">
            {t('onlineOrder.fee')}
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              inputMode="decimal"
              value={feeText}
              onChange={(e) => setFeeText(e.target.value)}
            />
          </label>
          <label className="text-sm text-slate-700">
            {t('onlineOrder.freeOver')}
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              inputMode="decimal"
              value={freeOverText}
              onChange={(e) => setFreeOverText(e.target.value)}
            />
            <span className="mt-1 block text-xs text-slate-500">{t('onlineOrder.freeOverDesc')}</span>
          </label>
          <div className="text-sm text-slate-700 sm:col-span-2">
            <div className="flex items-center justify-between">
              <span>{t('onlineOrder.radius')}</span>
              <span className="font-semibold">
                {radiusKm > 0 ? t('onlineOrder.radiusValue', { km: radiusKm }) : t('onlineOrder.radiusNone')}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={20}
              step={0.5}
              value={radiusKm}
              onChange={(e) => setRadiusKm(Number(e.target.value))}
              className="mt-2 w-full accent-primary-600"
              aria-label={t('onlineOrder.radius')}
            />
            {hasLocation ? (
              radiusKm > 0 && (
                <Suspense fallback={<div className="h-56 rounded-lg bg-slate-100" />}>
                  <div className="mt-2">
                    <DeliveryZoneMap latitude={lat} longitude={lng} radiusKm={radiusKm} />
                  </div>
                </Suspense>
              )
            ) : (
              <p className="mt-1 text-xs text-amber-700">{t('onlineOrder.radiusNeedsLocation')}</p>
            )}
          </div>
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
            className="btn-main min-h-11 px-5 text-sm disabled:opacity-60"
          >
            {t('onlineOrder.save')}
          </button>
        </div>
      </SettingsGroup>
    </SettingsSection>
  );
};

export default OnlineOrderSettings;
