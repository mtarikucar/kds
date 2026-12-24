import { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { QrCode } from 'lucide-react';
import { useGetPosSettings, useUpdatePosSettings } from '../../features/pos/posApi';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useServerHydratedState } from '../../hooks/useServerHydratedState';
import { SettingsSection, SettingsDivider, SettingsGroup } from '../../components/settings/SettingsSection';
import { SettingsToggle } from '../../components/settings/SettingsToggle';
import Anchor from '../../components/ui/Anchor';
import CustomerAppSettings from '../../components/settings/CustomerAppSettings';
import LocationSettings from '../../components/settings/LocationSettings';
import WifiSocialSettings from '../../components/settings/WifiSocialSettings';

const QRMenuSettingsPage = () => {
  const { t } = useTranslation('settings');
  const { data: posSettings, isLoading } = useGetPosSettings();
  const { mutateAsync: updatePosSettings } = useUpdatePosSettings();

  const [enableCustomerOrdering, setEnableCustomerOrdering] = useState(true);
  const [enableTwoStepCheckout, setEnableTwoStepCheckout] = useState(false);

  const saveSettings = useCallback(
    async (settings: { enableCustomerOrdering: boolean; enableTwoStepCheckout: boolean }) => {
      await updatePosSettings(settings);
    },
    [updatePosSettings]
  );

  const {
    status: saveStatus,
    setValue: triggerSave,
    retry: retrySave,
    isDirty,
  } = useAutoSave(
    { enableCustomerOrdering, enableTwoStepCheckout },
    saveSettings,
    {
      debounceMs: 300,
      onSuccess: () => {
        toast.success(t('autoSave.savedSuccess'), { duration: 2000 });
      },
      onError: () => {
        toast.error(t('settingsFailed'));
      },
    }
  );

  // Guarded hydration — a mid-save refetch must not revert a newer toggle.
  useServerHydratedState(
    posSettings,
    (data) => {
      setEnableCustomerOrdering(data.enableCustomerOrdering);
      setEnableTwoStepCheckout(data.enableTwoStepCheckout);
    },
    { skipWhile: isDirty || saveStatus === 'saving' }
  );

  const handleToggleCustomerOrdering = (checked: boolean) => {
    let newTwoStep = enableTwoStepCheckout;

    // Auto-enable two-step checkout when enabling customer ordering
    if (checked && !enableTwoStepCheckout) {
      newTwoStep = true;
      toast.info(t('twoStepCheckout.autoEnabled'));
    }

    setEnableCustomerOrdering(checked);
    setEnableTwoStepCheckout(newTwoStep);
    triggerSave({ enableCustomerOrdering: checked, enableTwoStepCheckout: newTwoStep });
  };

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
          {t('qrMenuSettings.title')}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          {t('qrMenuSettings.description')}
        </p>
      </div>

      <div className="max-w-3xl space-y-4">
        {/* Customer Ordering Toggle */}
        <SettingsSection
          title={t('qrMenuSettings.orderingTitle')}
          icon={<QrCode className="w-4 h-4" />}
          saveStatus={saveStatus}
          onRetry={retrySave}
        >
          <SettingsGroup>
            <SettingsToggle
              label={t('enableCustomerOrdering.title')}
              description={t('enableCustomerOrdering.description')}
              checked={enableCustomerOrdering}
              onChange={handleToggleCustomerOrdering}
            />
          </SettingsGroup>
        </SettingsSection>

        {/* Location Settings */}
        <LocationSettings />

        {/* WiFi & Social Settings */}
        <WifiSocialSettings />

        {/* Restaurant's own installable app */}
        <Anchor id="customer-app">
          <CustomerAppSettings />
        </Anchor>
      </div>
    </div>
  );
};

export default QRMenuSettingsPage;
