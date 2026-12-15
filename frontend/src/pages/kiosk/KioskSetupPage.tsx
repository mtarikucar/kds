import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { MonitorSmartphone } from 'lucide-react';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import { saveKioskTokens, readKioskTokens } from '../../features/kiosk/kioskClient';

interface KioskRow {
  id: string;
  branchId: string;
  createdAt: string;
  lastSeenAt: string | null;
}

/**
 * Turn this device into a self-order kiosk (a manager does it once, on the
 * tablet that will stand at the entrance), and see / switch off kiosks.
 */
export default function KioskSetupPage() {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const thisDevice = readKioskTokens()?.id;

  const { data: kiosks = [] } = useQuery({
    queryKey: ['kiosk', 'sessions'],
    queryFn: async () => (await api.get<KioskRow[]>('/kiosk/sessions')).data,
  });

  const start = useMutation({
    mutationFn: async () => (await api.post('/kiosk/sessions')).data,
    onSuccess: (s) => {
      saveKioskTokens({
        id: s.id,
        screenToken: s.screenToken,
        refreshToken: s.refreshToken,
        branchId: s.branchId,
        tenantId: s.tenantId,
      });
      navigate('/kiosk');
    },
    onError: (e: any) => toast.error(getApiErrorMessage(e, t('kiosk.setupFailed'))),
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => (await api.delete(`/kiosk/sessions/${id}`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kiosk', 'sessions'] }),
    onError: (e: any) => toast.error(getApiErrorMessage(e, t('kiosk.setupFailed'))),
  });

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl md:text-3xl font-heading font-bold text-slate-900 flex items-center gap-2">
          <MonitorSmartphone className="h-7 w-7 text-primary-600" /> {t('kiosk.setupTitle')}
        </h1>
        <p className="text-sm text-slate-500 mt-1">{t('kiosk.setupDescription')}</p>
      </div>

      <Card>
        <CardContent className="p-5 space-y-3">
          <ol className="list-decimal pl-5 text-sm text-slate-700 space-y-1">
            <li>{t('kiosk.setupStep1')}</li>
            <li>{t('kiosk.setupStep2')}</li>
            <li>{t('kiosk.setupStep3')}</li>
          </ol>
          <Button onClick={() => start.mutate()} disabled={start.isPending}>
            {t('kiosk.startHere')}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('kiosk.activeKiosks')}</CardTitle>
        </CardHeader>
        <CardContent>
          {kiosks.length === 0 ? (
            <p className="text-sm text-slate-500">{t('kiosk.noKiosks')}</p>
          ) : (
            <ul className="divide-y">
              {kiosks.map((k) => (
                <li key={k.id} className="flex items-center justify-between py-3 text-sm">
                  <span>
                    {new Date(k.createdAt).toLocaleString()}
                    {k.id === thisDevice ? ` · ${t('kiosk.thisDevice')}` : ''}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => revoke.mutate(k.id)} disabled={revoke.isPending}>
                    {t('kiosk.switchOff')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
