import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import api from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import { useAuthStore } from '../../store/authStore';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import Button from '../ui/Button';

export interface UnresolvedBankPayment {
  merchantOid: string;
  amount: number;
  createdAt: string;
  customerPhone: string | null;
  orders: { id: string; orderNumber: string; status: string; tableNumber: string | null }[];
}

/**
 * A diner paid at the table through the restaurant's bank POS, but the bank
 * result never came back (the diner closed the page). Shows each such
 * payment so a manager can check the bank panel and mark it paid or not.
 */
const BankPaymentAlerts = () => {
  const { t } = useTranslation('pos');
  const formatPrice = useFormatCurrency();
  const qc = useQueryClient();
  const role = useAuthStore((s) => s.user?.role);
  const branchId = useBranchScopeStore((s) => s.branchId);
  const canDecide = role === 'ADMIN' || role === 'MANAGER';
  const key = ['self-pay', 'bank-unresolved', branchId];

  const { data = [] } = useQuery<UnresolvedBankPayment[]>({
    queryKey: key,
    queryFn: async () => (await api.get('/self-pay/bank-unresolved')).data,
    refetchInterval: 60_000,
    enabled: role === 'ADMIN' || role === 'MANAGER' || role === 'WAITER',
  });

  const decide = useMutation({
    mutationFn: async (v: { oid: string; paid: boolean }) =>
      (await api.post(`/self-pay/bank-unresolved/${v.oid}/${v.paid ? 'paid' : 'not-paid'}`)).data,
    onSuccess: (_r, v) => {
      toast.success(v.paid ? t('bankUnresolved.markedPaid') : t('bankUnresolved.markedNotPaid'));
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (e) => toast.error(getApiErrorMessage(e, t('bankUnresolved.failed'))),
  });

  if (data.length === 0) return null;

  return (
    <div className="mb-3 space-y-2" data-testid="bank-unresolved">
      {data.map((p) => {
        const tables = p.orders
          .map((o) => (o.tableNumber ? t('bankUnresolved.table', { n: o.tableNumber }) : o.orderNumber))
          .join(', ');
        return (
          <div
            key={p.merchantOid}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm"
          >
            <span className="flex min-w-0 items-center gap-2 text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {t('bankUnresolved.text', {
                  where: tables,
                  amount: formatPrice(p.amount),
                  time: new Date(p.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                })}{' '}
                <span className="text-amber-700">({p.merchantOid})</span>
              </span>
            </span>
            {canDecide ? (
              <span className="flex gap-2">
                <Button
                  size="sm"
                  variant="success"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ oid: p.merchantOid, paid: true })}
                >
                  {t('bankUnresolved.paid')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ oid: p.merchantOid, paid: false })}
                >
                  {t('bankUnresolved.notPaid')}
                </Button>
              </span>
            ) : (
              <span className="text-xs text-amber-800">{t('bankUnresolved.askManager')}</span>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default BankPaymentAlerts;
