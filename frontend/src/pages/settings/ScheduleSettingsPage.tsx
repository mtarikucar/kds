import { useTranslation } from 'react-i18next';
import ScheduleTab from '../../components/personnel/ScheduleTab';
import { usePersonnelSocket } from '../../features/personnel/usePersonnelSocket';
import { PageTitle } from '../../components/layout/PageTitle';

/**
 * Program (weekly schedule) — moved out of the Ekip/Personnel page into
 * Settings. Branch-scoped via the active-branch selector.
 */
const ScheduleSettingsPage = () => {
  const { t } = useTranslation('personnel');
  usePersonnelSocket();
  return (
    <div className="space-y-6">
      <PageTitle>{t('tabs.schedule', 'Program')}</PageTitle>
      <ScheduleTab />
    </div>
  );
};

export default ScheduleSettingsPage;
