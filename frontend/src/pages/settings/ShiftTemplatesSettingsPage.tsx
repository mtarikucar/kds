import { useTranslation } from 'react-i18next';
import ShiftTemplatesTab from '../../components/personnel/ShiftTemplatesTab';
import { usePersonnelSocket } from '../../features/personnel/usePersonnelSocket';
import { PageTitle } from '../../components/layout/PageTitle';

/**
 * Vardiya Şablonları — moved out of the Ekip/Personnel page into Settings.
 * Branch-scoped via the active-branch selector (the personnel hooks inject
 * the active branch automatically).
 */
const ShiftTemplatesSettingsPage = () => {
  const { t } = useTranslation('personnel');
  usePersonnelSocket();
  return (
    <div className="space-y-6">
      <PageTitle>{t('tabs.shiftTemplates', 'Vardiya Şablonları')}</PageTitle>
      <ShiftTemplatesTab />
    </div>
  );
};

export default ShiftTemplatesSettingsPage;
