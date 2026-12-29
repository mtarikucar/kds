import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload, Smartphone, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { SettingsSection, SettingsGroup } from './SettingsSection';
import { SettingsToggle } from './SettingsToggle';
import Button from '../ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import { useAuthStore } from '../../store/authStore';
import { appIconUrl } from '../../features/customerApp/customerAppHead';
import {
  useCustomerAppSettings,
  useRemoveAppIcon,
  useSaveCustomerApp,
  useUploadAppIcon,
} from '../../features/customerApp/customerAppApi';
import { rewardsHere } from '../../features/nativeApp/appPages';

/**
 * Settings > QR Menü > "Müşteri uygulaması": the restaurant's own app on the
 * guest's phone (its name and icon on the home screen, opens full screen on
 * the menu). Installed from the QR menu; no app store involved.
 */
export default function CustomerAppSettings() {
  const { t } = useTranslation('settings');
  const tenantId = useAuthStore((s) => s.user?.tenantId);
  const { data } = useCustomerAppSettings();
  const save = useSaveCustomerApp();
  const upload = useUploadAppIcon();
  const removeIcon = useRemoveAppIcon();
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    enabled: false,
    name: '',
    shortName: '',
    themeColor: '#F97316',
    backgroundColor: '#FFFFFF',
    shortcuts: { orders: true, loyalty: true },
  });
  const [iconVersion, setIconVersion] = useState(() => String(Date.now()));

  useEffect(() => {
    if (!data) return;
    setForm({
      enabled: data.enabled,
      name: data.name || data.restaurantName,
      shortName: data.shortName || (data.name || data.restaurantName).slice(0, 12),
      themeColor: data.themeColor,
      backgroundColor: data.backgroundColor,
      shortcuts: data.shortcuts,
    });
  }, [data]);

  const persist = async (next: typeof form, okMsg: string) => {
    if (!next.name.trim()) {
      toast.error(t('customerApp.nameRequired'));
      return;
    }
    try {
      await save.mutateAsync({ ...next, name: next.name.trim(), shortName: next.shortName.trim() });
      setIconVersion(String(Date.now()));
      toast.success(okMsg);
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('customerApp.saveFailed')));
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      await upload.mutateAsync(f);
      setIconVersion(String(Date.now()));
      toast.success(t('customerApp.iconSaved'));
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('customerApp.iconFailed')));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const dirty =
    !!data &&
    (form.name !== (data.name || data.restaurantName) ||
      form.shortName !== (data.shortName || (data.name || data.restaurantName).slice(0, 12)) ||
      form.themeColor !== data.themeColor ||
      form.shortcuts.orders !== data.shortcuts.orders ||
      form.shortcuts.loyalty !== data.shortcuts.loyalty);

  const letter = (form.name.trim()[0] || 'H').toLocaleUpperCase('tr-TR');

  return (
    <SettingsSection
      title={t('customerApp.title')}
      description={t('customerApp.description')}
      icon={<Smartphone className="w-4 h-4" />}
    >
      {!data ? (
        <p className="py-4 text-center text-slate-500">{t('common:app.loading')}</p>
      ) : (
        <div className="space-y-5">
          <SettingsGroup>
            <SettingsToggle
              label={t('customerApp.published')}
              description={t('customerApp.publishedHint')}
              checked={form.enabled}
              onChange={(v: boolean) => {
                const next = { ...form, enabled: v };
                setForm(next);
                void persist(next, v ? t('customerApp.publishedOk') : t('customerApp.unpublishedOk'));
              }}
            />
          </SettingsGroup>

          <div className="grid gap-5 md:grid-cols-[1fr_180px]">
            <div className="space-y-3">
              <label className="block text-sm">
                <span className="font-medium text-slate-700">{t('customerApp.name')}</span>
                <input
                  value={form.name}
                  maxLength={45}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-slate-700">{t('customerApp.shortName')}</span>
                <input
                  value={form.shortName}
                  maxLength={12}
                  onChange={(e) => setForm({ ...form, shortName: e.target.value })}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
                />
                <span className="text-xs text-slate-500">{t('customerApp.shortNameHint')}</span>
              </label>
              <label className="flex items-center gap-3 text-sm">
                <input
                  type="color"
                  value={form.themeColor}
                  onChange={(e) => setForm({ ...form, themeColor: e.target.value.toUpperCase() })}
                  className="h-9 w-12 cursor-pointer rounded border border-slate-300"
                  aria-label={t('customerApp.color')}
                />
                <span className="font-medium text-slate-700">{t('customerApp.color')}</span>
              </label>
              <fieldset className="space-y-1 text-sm">
                <legend className="font-medium text-slate-700">{t('customerApp.shortcuts')}</legend>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.shortcuts.orders}
                    onChange={(e) => setForm({ ...form, shortcuts: { ...form.shortcuts, orders: e.target.checked } })}
                  />
                  {t('customerApp.shortcutOrders')}
                </label>
                {rewardsHere() && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={form.shortcuts.loyalty}
                      onChange={(e) => setForm({ ...form, shortcuts: { ...form.shortcuts, loyalty: e.target.checked } })}
                    />
                    {t('customerApp.shortcutLoyalty')}
                  </label>
                )}
              </fieldset>
            </div>

            <div className="flex flex-col items-center gap-2">
              <span className="text-xs font-medium text-slate-500">{t('customerApp.preview')}</span>
              <div className="flex w-full flex-col items-center rounded-2xl bg-gradient-to-b from-slate-700 to-slate-900 px-4 py-5">
                {data.hasIcon && tenantId ? (
                  <img
                    src={appIconUrl(tenantId, 192, iconVersion)}
                    alt=""
                    className="h-16 w-16 rounded-2xl object-cover"
                    onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')}
                  />
                ) : (
                  <div
                    className="flex h-16 w-16 items-center justify-center rounded-2xl text-3xl font-bold text-white"
                    style={{ backgroundColor: form.themeColor }}
                  >
                    {letter}
                  </div>
                )}
                <span className="mt-1.5 max-w-full truncate text-xs text-white">
                  {form.shortName || form.name}
                </span>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={upload.isPending}>
                <Upload className="mr-1.5 h-4 w-4" />
                {t('customerApp.uploadIcon')}
              </Button>
              {data.hasIcon && (
                <button
                  type="button"
                  onClick={() => removeIcon.mutate()}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" /> {t('customerApp.removeIcon')}
                </button>
              )}
              <span className="text-center text-xs text-slate-400">{t('customerApp.iconHint')}</span>
            </div>
          </div>

          <div className="flex justify-end">
            <Button onClick={() => void persist(form, t('customerApp.saved'))} disabled={!dirty || save.isPending}>
              {t('customerApp.save')}
            </Button>
          </div>
          <p className="text-xs text-slate-500">{t('customerApp.howItWorks')}</p>
        </div>
      )}
    </SettingsSection>
  );
}
