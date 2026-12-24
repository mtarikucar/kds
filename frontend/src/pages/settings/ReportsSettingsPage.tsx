import { useTranslation } from 'react-i18next';
import ReportSettings from '../../components/settings/ReportSettings';
import { PageTitle } from '../../components/layout/PageTitle';

const ReportsSettingsPage = () => {
  const { t } = useTranslation('settings');

  return (
    <div className="pb-4">
      <PageTitle>{t('reportSettings.title')}</PageTitle>

      <div className="max-w-3xl">
        <ReportSettings />
      </div>
    </div>
  );
};

export default ReportsSettingsPage;
