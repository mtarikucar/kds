import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BedDouble } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import { useAuthStore } from '../../store/authStore';
import { UserRole } from '../../types';
import {
  useHotelPmsCodes,
  useHotelPmsPostings,
  useHotelPmsSettings,
  useRetryPmsCancel,
  useSaveHotelPmsSettings,
  type HotelRunnerCode,
} from './hotelPmsApi';

/** HotelRunner connection for "Oda hesabına yaz" at the till. Admin only. */
const HotelPmsSettingsCard = () => {
  const isAdmin = useAuthStore((s) => s.user?.role) === UserRole.ADMIN;
  // The settings endpoints are ADMIN-only; don't even ask for others.
  return isAdmin ? <HotelPmsSettingsForm /> : null;
};

const HotelPmsSettingsForm = () => {
  const { t } = useTranslation('settings');
  const settings = useHotelPmsSettings();
  const save = useSaveHotelPmsSettings();
  const codes = useHotelPmsCodes();
  const postings = useHotelPmsPostings(Boolean(settings.data?.enabled));
  const retry = useRetryPmsCancel();

  const [hrId, setHrId] = useState('');
  const [posId, setPosId] = useState('');
  const [token, setToken] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [revenueAccountId, setRevenueAccountId] = useState('');

  useEffect(() => {
    if (!settings.data) return;
    setHrId(settings.data.hrId);
    setPosId(settings.data.posId);
    setDepartmentId(settings.data.departmentId);
    setRevenueAccountId(settings.data.revenueAccountId);
  }, [settings.data]);

  const s = settings.data;
  const canSave = hrId.trim() && posId.trim() && (token.trim() || s?.hasToken);
  const expense = (list: HotelRunnerCode[] = []) =>
    list.filter((c) => !c.type || c.type === 'expense');
  const failed = (postings.data ?? []).filter((p) => p.status === 'CANCEL_FAILED');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    save.mutate(
      {
        hrId: hrId.trim(),
        posId: posId.trim(),
        token: token.trim() || undefined,
        departmentId: departmentId.trim() || undefined,
        revenueAccountId: revenueAccountId.trim() || undefined,
        enabled: true,
      },
      { onSuccess: () => setToken('') },
    );
  };

  const field = 'rounded border border-slate-200 px-2 py-1.5 text-sm';

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BedDouble className="h-5 w-5" />
          {t('hotelPms.title')}
          {s?.enabled && (
            <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
              {t('hotelPms.connected')}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-slate-600">{t('hotelPms.intro')}</p>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col text-xs">
            <span className="mb-1 text-slate-600">{t('hotelPms.hrId')}</span>
            <input value={hrId} onChange={(e) => setHrId(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col text-xs">
            <span className="mb-1 text-slate-600">{t('hotelPms.posId')}</span>
            <input value={posId} onChange={(e) => setPosId(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col text-xs sm:col-span-2">
            <span className="mb-1 text-slate-600">{t('hotelPms.token')}</span>
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={s?.hasToken ? t('hotelPms.tokenKept') : ''}
              className={field}
            />
          </label>
          <label className="flex flex-col text-xs">
            <span className="mb-1 text-slate-600">{t('hotelPms.department')}</span>
            {codes.data ? (
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={field}>
                <option value="">{t('hotelPms.useMapping')}</option>
                {expense(codes.data.departments).map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                ))}
              </select>
            ) : (
              <input value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} placeholder="HR:37" className={field} />
            )}
          </label>
          <label className="flex flex-col text-xs">
            <span className="mb-1 text-slate-600">{t('hotelPms.revenueAccount')}</span>
            {codes.data ? (
              <select value={revenueAccountId} onChange={(e) => setRevenueAccountId(e.target.value)} className={field}>
                <option value="">{t('hotelPms.useMapping')}</option>
                {expense(codes.data.revenueAccounts).map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                ))}
              </select>
            ) : (
              <input value={revenueAccountId} onChange={(e) => setRevenueAccountId(e.target.value)} placeholder="HR:62" className={field} />
            )}
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" isLoading={save.isPending} disabled={!canSave || save.isPending}>
              {t('hotelPms.save')}
            </Button>
            {s?.enabled && (
              <Button type="button" variant="secondary" isLoading={codes.isPending} onClick={() => codes.mutate()}>
                {t('hotelPms.test')}
              </Button>
            )}
          </div>
          {codes.isSuccess && (
            <p className="text-xs text-emerald-700 sm:col-span-2">{t('hotelPms.testOk')}</p>
          )}
        </form>
        <p className="text-xs text-slate-500">{t('hotelPms.mappingHint')}</p>

        {failed.length > 0 && (
          <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <p className="mb-2 font-medium">{t('hotelPms.failedCancels')}</p>
            <ul className="space-y-1">
              {failed.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span>
                    {p.roomNumber ? `${t('hotelPms.room')} ${p.roomNumber} · ` : ''}
                    {Number(p.amount).toFixed(2)} · {p.lastError}
                  </span>
                  <Button type="button" size="sm" variant="secondary" isLoading={retry.isPending} onClick={() => retry.mutate(p.id)}>
                    {t('hotelPms.retryCancel')}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default HotelPmsSettingsCard;
