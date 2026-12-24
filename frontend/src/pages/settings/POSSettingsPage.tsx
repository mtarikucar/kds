import { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Monitor, Users } from 'lucide-react';
import { useGetPosSettings, useUpdatePosSettings } from '../../features/pos/posApi';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useServerHydratedState } from '../../hooks/useServerHydratedState';
import { parseChargeInput } from './parseChargeInput';
import { SettingsSection, SettingsDivider, SettingsGroup } from '../../components/settings/SettingsSection';
import { SettingsToggle, SettingsSelect, SettingsInput } from '../../components/settings/SettingsToggle';
import MerchantGatewayCard from '../../features/merchantGateway/MerchantGatewayCard';
import { useMerchantGateway } from '../../features/merchantGateway/merchantGatewayApi';
import { useAuthStore } from '../../store/authStore';
import { UserRole } from '../../types';
import Anchor from '../../components/ui/Anchor';
import OnlineOrderSettings from '../../components/settings/OnlineOrderSettings';
import ReviewQrSettings from '../../components/settings/ReviewQrSettings';
import MealCardSettings from '../../components/settings/MealCardSettings';

interface PosSettingsState {
  enableTablelessMode: boolean;
  enableTwoStepCheckout: boolean;
  showProductImages: boolean;
  enableCustomerOrdering: boolean;
  enableCustomerSelfPay: boolean;
  defaultMapView: '2d' | '3d';
  requireServedForDineInPayment: boolean;
  coverChargePerGuest: number;
  serviceChargePercent: number;
  chargesTaxRate: number;
}

const POSSettingsPage = () => {
  const { t } = useTranslation('settings');
  const { data: posSettings, isLoading } = useGetPosSettings();
  const { mutateAsync: updatePosSettings } = useUpdatePosSettings();
  const isAdmin = useAuthStore((s) => s.user?.role) === UserRole.ADMIN;
  // Self-pay money goes to the restaurant's OWN PayTR/iyzico account, so the
  // toggle can only be switched on once that account is connected.
  const { data: merchantGateway } = useMerchantGateway(isAdmin);
  const gatewayConnected = Boolean(merchantGateway?.enabled);

  const [settings, setSettings] = useState<PosSettingsState>({
    enableTablelessMode: false,
    enableTwoStepCheckout: false,
    showProductImages: true,
    enableCustomerOrdering: true,
    enableCustomerSelfPay: false,
    defaultMapView: '2d',
    requireServedForDineInPayment: false,
    coverChargePerGuest: 0,
    serviceChargePercent: 0,
    chargesTaxRate: 10,
  });
  // Raw text of the two number fields, so typing "12," isn't fought.
  const [coverText, setCoverText] = useState('0');
  const [serviceText, setServiceText] = useState('0');

  const savePosSettings = useCallback(
    async (newSettings: PosSettingsState) => {
      await updatePosSettings(newSettings);
    },
    [updatePosSettings]
  );

  const {
    status: posStatus,
    setValue: triggerPosSave,
    retry: retryPosSave,
    isDirty,
  } = useAutoSave(settings, savePosSettings, {
    debounceMs: 300,
    onSuccess: () => {
      toast.success(t('autoSave.savedSuccess'), { duration: 2000 });
    },
    onError: () => {
      toast.error(t('settingsFailed'));
    },
  });

  // Guarded hydration: never let a refetch clobber a newer local edit while
  // a save is pending (see useServerHydratedState).
  useServerHydratedState(
    posSettings,
    (data) => {
      setSettings({
        enableTablelessMode: data.enableTablelessMode,
        enableTwoStepCheckout: data.enableTwoStepCheckout,
        showProductImages: data.showProductImages,
        enableCustomerOrdering: data.enableCustomerOrdering,
        enableCustomerSelfPay: (data as any).enableCustomerSelfPay ?? false,
        defaultMapView: data.defaultMapView ?? '2d',
        requireServedForDineInPayment: data.requireServedForDineInPayment ?? false,
        coverChargePerGuest: Number(data.coverChargePerGuest ?? 0),
        serviceChargePercent: Number(data.serviceChargePercent ?? 0),
        chargesTaxRate: data.chargesTaxRate ?? 10,
      });
      setCoverText(String(Number(data.coverChargePerGuest ?? 0)));
      setServiceText(String(Number(data.serviceChargePercent ?? 0)));
    },
    { skipWhile: isDirty || posStatus === 'saving' }
  );

  const handleToggleChange = (
    field: keyof PosSettingsState,
    value: boolean
  ) => {
    // Validation: Cannot disable two-step checkout if customer ordering is active
    if (field === 'enableTwoStepCheckout' && !value && settings.enableCustomerOrdering) {
      toast.error(t('twoStepCheckout.cannotDisableWithCustomerOrdering'));
      return;
    }

    if (field === 'enableCustomerSelfPay' && value && isAdmin && !gatewayConnected) {
      toast.error(t('merchantGateway.requiredForSelfPay'));
      return;
    }

    const newSettings = { ...settings, [field]: value };
    setSettings(newSettings);
    triggerPosSave(newSettings);
  };

  const handleMapViewChange = (value: string) => {
    if (value !== '2d' && value !== '3d') return;
    const newSettings: PosSettingsState = { ...settings, defaultMapView: value };
    setSettings(newSettings);
    triggerPosSave(newSettings);
  };

  const handleChargeChange = (
    field: 'coverChargePerGuest' | 'serviceChargePercent',
    raw: string,
  ) => {
    if (field === 'coverChargePerGuest') setCoverText(raw);
    else setServiceText(raw);
    const parsed = parseChargeInput(raw, field === 'coverChargePerGuest' ? 100000 : 50);
    if (parsed === null) return;
    const newSettings = { ...settings, [field]: parsed };
    setSettings(newSettings);
    triggerPosSave(newSettings);
  };

  const handleChargesTaxRateChange = (value: string) => {
    const rate = Number(value);
    if (![0, 1, 10, 20].includes(rate)) return;
    const newSettings = { ...settings, chargesTaxRate: rate };
    setSettings(newSettings);
    triggerPosSave(newSettings);
  };

  const coverInvalid = parseChargeInput(coverText, 100000) === null;
  const serviceInvalid = parseChargeInput(serviceText, 50) === null;

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center">
        <p className="text-slate-500">{t('posSettings.loading')}</p>
      </div>
    );
  }

  return (
    <div className="h-full p-4 md:p-6 overflow-auto">
      <div className="mb-6">
        <h1 className="text-xl font-heading font-bold text-slate-900">
          {t('posSettings.title')}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          {t('posSettings.description')}
        </p>
      </div>

      <div className="max-w-3xl">
        <SettingsSection
          title={t('operationModes')}
          description={t('info.noteBody')}
          icon={<Monitor className="w-4 h-4" />}
          saveStatus={posStatus}
          onRetry={retryPosSave}
        >
          <SettingsGroup>
            <SettingsToggle
              label={t('enableTablelessMode')}
              description={t('tablelessModeDescription')}
              checked={settings.enableTablelessMode}
              onChange={(checked) => handleToggleChange('enableTablelessMode', checked)}
            />

            <SettingsDivider />

            <SettingsToggle
              label={t('twoStepCheckout.title')}
              description={t('twoStepCheckout.description')}
              checked={settings.enableTwoStepCheckout}
              onChange={(checked) => handleToggleChange('enableTwoStepCheckout', checked)}
              warning={
                settings.enableCustomerOrdering
                  ? t('twoStepCheckout.requiredForQRMenu')
                  : undefined
              }
            />

            {/* Only show this option when two-step checkout is enabled */}
            {settings.enableTwoStepCheckout && (
              <>
                <SettingsDivider />

                <SettingsToggle
                  label={t('requireServedForDineInPayment.title')}
                  description={t('requireServedForDineInPayment.description')}
                  checked={settings.requireServedForDineInPayment}
                  onChange={(checked) => handleToggleChange('requireServedForDineInPayment', checked)}
                />
              </>
            )}

            <SettingsDivider />

            <SettingsToggle
              label={t('customerSelfPay.title')}
              description={t('customerSelfPay.description')}
              checked={settings.enableCustomerSelfPay}
              onChange={(checked) => handleToggleChange('enableCustomerSelfPay', checked)}
            />
            {isAdmin && merchantGateway && !gatewayConnected && (
              <p className="px-1 pb-2 text-xs text-amber-700">
                {t('merchantGateway.requiredForSelfPay')}
              </p>
            )}

            <SettingsDivider />

            <SettingsToggle
              label={t('showProductImages.title')}
              description={t('showProductImages.description')}
              checked={settings.showProductImages}
              onChange={(checked) => handleToggleChange('showProductImages', checked)}
            />

            <SettingsDivider />

            <SettingsSelect
              label={t('posSettings.defaultMapView')}
              description={t('posSettings.defaultMapViewDesc')}
              value={settings.defaultMapView}
              onChange={handleMapViewChange}
              options={[
                { value: '2d', label: t('posSettings.mapView2D') },
                { value: '3d', label: t('posSettings.mapView3D') },
              ]}
            />
          </SettingsGroup>
        </SettingsSection>

        <Anchor id="online-orders" className="mt-6">
          <OnlineOrderSettings />
        </Anchor>

        <div className="mt-6" />
        <MealCardSettings />

        <Anchor id="google-reviews" className="mt-6">
          <ReviewQrSettings />
        </Anchor>

        <div className="mt-6" />
        <SettingsSection
          title={t('charges.title', 'Kuver ve servis ücreti')}
          description={t(
            'charges.description',
            'Masada yenen siparişlere otomatik eklenir. Paket ve gel-al siparişlerine eklenmez. İndirim yalnızca ürünlere uygulanır.',
          )}
          icon={<Users className="w-4 h-4" />}
          saveStatus={posStatus}
          onRetry={retryPosSave}
        >
          <SettingsGroup>
            <SettingsInput
              label={t('charges.coverPerGuest', 'Kişi başı kuver')}
              description={t(
                'charges.coverPerGuestDesc',
                'Kasada masaya kişi sayısı girildiğinde kişi başına eklenir. 0 ise kapalı.',
              )}
              type="text"
              value={coverText}
              onChange={(v) => handleChargeChange('coverChargePerGuest', v)}
              error={coverInvalid ? t('charges.invalidAmount', 'Geçerli bir tutar girin') : undefined}
            />
            <SettingsDivider />
            <SettingsInput
              label={t('charges.servicePercent', 'Servis ücreti (%)')}
              description={t(
                'charges.servicePercentDesc',
                'İndirimden sonraki ürün toplamının yüzdesi olarak eklenir. 0 ise kapalı.',
              )}
              type="text"
              value={serviceText}
              onChange={(v) => handleChargeChange('serviceChargePercent', v)}
              error={serviceInvalid ? t('charges.invalidPercent', '0 ile 50 arasında bir oran girin') : undefined}
            />
            <SettingsDivider />
            <SettingsSelect
              label={t('charges.taxRate', 'KDV oranı')}
              description={t('charges.taxRateDesc', 'Kuver ve servis ücretinin fişte ve faturada taşıdığı KDV.')}
              value={String(settings.chargesTaxRate)}
              onChange={handleChargesTaxRateChange}
              options={[0, 1, 10, 20].map((r) => ({ value: String(r), label: `%${r}` }))}
            />
          </SettingsGroup>
        </SettingsSection>

        <div className="mt-6">
          <MerchantGatewayCard />
        </div>
      </div>
    </div>
  );
};

export default POSSettingsPage;
