import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UsersRound, Clock, CreditCard, ShieldCheck } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { usePersonnelSocket } from '../../features/personnel/usePersonnelSocket';
import UserManagementPage from './UserManagementPage';
import AttendanceTab from '../../components/personnel/AttendanceTab';
import CardShiftTab from '../../components/personnel/CardShiftTab';
import OrderControlsTab from '../../features/orderControls/OrderControlsTab';
import { useAuthStore } from '../../store/authStore';
import { PageTitle } from '../../components/layout/PageTitle';

/**
 * Ekip (Team) — the merged Users + Personnel section. "Kullanıcılar" holds the
 * account table (with performance now folded in as a per-user badge/detail +
 * aggregate strip); "Puantaj" is the attendance/clock-in surface; "Kartlı
 * Vardiya" is card enrolment. Shift templates + schedule moved to Settings;
 * performance merged into the users table — so those personnel tabs are gone
 * from here.
 */
type Tab = 'users' | 'attendance' | 'cards' | 'controls';

const TeamPage = () => {
  const { t } = useTranslation(['common', 'personnel']);
  const { hasFeature } = useSubscription();
  const hasPersonnel = hasFeature('personnelManagement');
  // Card Shift rides ON TOP of personnel: without the attendance module there
  // are no rows for a tap to write onto, so both flags gate the tab.
  const hasCardShift = hasPersonnel && hasFeature('cardShift');
  const [tab, setTab] = useState<Tab>('users');
  const role = useAuthStore((s) => s.user?.role);
  // Yetki ve kayıtlar: approval PIN, per-person rights, iptal/ikram log.
  const canSeeControls = role === 'ADMIN' || role === 'MANAGER';

  // Realtime invalidation (attendance clock-ins) — was owned by the old
  // PersonnelManagementPage shell.
  usePersonnelSocket();

  const tabs = [
    { id: 'users' as const, label: t('navigation.users'), icon: UsersRound },
    ...(hasPersonnel
      ? [
          {
            id: 'attendance' as const,
            label: t('personnel:tabs.attendance', 'Puantaj'),
            icon: Clock,
          },
        ]
      : []),
    ...(hasCardShift
      ? [
          {
            id: 'cards' as const,
            label: t('personnel:cardShift.title', 'Kartlı Vardiya'),
            icon: CreditCard,
          },
        ]
      : []),
    ...(canSeeControls
      ? [
          {
            id: 'controls' as const,
            label: t('personnel:controls.tab', 'Yetki ve kayıtlar'),
            icon: ShieldCheck,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      {/* Ekip header */}
      <PageTitle>{t('navigation.team', 'Ekip')}</PageTitle>

      {/* Tabs */}
      {tabs.length > 1 && (
        <div>
          <nav className="tab-strip">
            {tabs.map((tb) => {
              const Icon = tb.icon;
              return (
                <button
                  key={tb.id}
                  onClick={() => setTab(tb.id)}
                  className={cn(
                    'tab',
                    tab === tb.id
                      ? 'tab-on'
                      : '',
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {tb.label}
                </button>
              );
            })}
          </nav>
        </div>
      )}

      {tab === 'users' && <UserManagementPage embedded />}
      {tab === 'attendance' && <AttendanceTab />}
      {tab === 'cards' && <CardShiftTab />}
      {tab === 'controls' && <OrderControlsTab isAdmin={role === 'ADMIN'} />}
    </div>
  );
};

export default TeamPage;
