import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileBarChart, Activity } from 'lucide-react';
import { cn } from '../../lib/utils';
import ReportsPage from './ReportsPage';
import AnalyticsPage from './AnalyticsPage';
import { PageActions, PageTitle } from '../../components/layout/PageTitle';

/**
 * Analitik & Raporlar — the unified reporting section. Previously two separate
 * sidebar entries + pages (Raporlar, Analitik) behind the SAME advancedReports
 * gate and role set, showing overlapping revenue/customer data. Merged into
 * one page with two top-level groups:
 *   • Raporlar — sales, P&L/COGS, budget, consolidated, forecast, hourly,
 *     customers, inventory, staff, Z-reports (accountant + operator reports)
 *   • Analitik — dashboards: table utilization, customer behavior, AI insights
 * Each source page is embedded (its own header hidden) under the group switch.
 */
type Group = 'reports' | 'analytics';

const ReportsAnalyticsPage = () => {
  const { t } = useTranslation('common');
  const [group, setGroup] = useState<Group>('reports');

  const reportsLabel = t('navigation.reports', 'Raporlar');
  const analyticsLabel = t('navigation.analytics', 'Analitik');
  const groups = [
    { id: 'reports' as const, label: reportsLabel, icon: FileBarChart },
    { id: 'analytics' as const, label: analyticsLabel, icon: Activity },
  ];

  return (
    <div>
      <PageTitle>{reportsLabel}</PageTitle>
      <PageActions>
        <div className="flex gap-1 rounded-full bg-white p-1.5 shadow-card">
          {groups.map((g) => (
            <button key={g.id} type="button" onClick={() => setGroup(g.id)} className={cn('tab flex-1 justify-center', group === g.id && 'tab-on')}>
              <g.icon className="h-4 w-4" />
              {g.label}
            </button>
          ))}
        </div>
      </PageActions>

      {group === 'reports' ? <ReportsPage embedded /> : <AnalyticsPage embedded />}
    </div>
  );
};

export default ReportsAnalyticsPage;
