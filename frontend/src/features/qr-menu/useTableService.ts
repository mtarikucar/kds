import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { toast } from 'sonner';
import { getApiErrorMessage } from '../../lib/api-error';
import { retryWith401Remint } from './customerSession';

/**
 * How the guest will settle when asking for the bill. CARD tells the waiter
 * to bring the restaurant's own card terminal (physical POS) to the table,
 * so card payment works with no online-payment account at all.
 */
export type BillPaymentMethod = 'CARD' | 'CASH' | 'POINTS';

const COOLDOWN_S = 60;
const PENDING_COOLDOWN_S = 30;

// Shared by every screen: walking from the menu to the orders page must not
// reopen a button the guest pressed ten seconds ago.
const readyAt = { waiter: 0, bill: 0 };
export const resetTableServiceCooldowns = () => {
  readyAt.waiter = 0;
  readyAt.bill = 0;
};
const secondsLeft = (kind: keyof typeof readyAt) =>
  Math.max(0, Math.ceil((readyAt[kind] - Date.now()) / 1000));

/** Call the waiter / ask for the bill from the guest's table. */
export function useTableService({
  tenantId,
  tableId,
  sessionId,
}: {
  tenantId: string | undefined;
  tableId: string | null;
  sessionId: string | null;
}) {
  const { t } = useTranslation('common');
  const [busy, setBusy] = useState<'waiter' | 'bill' | null>(null);
  const [left, setLeft] = useState(() => ({
    waiter: secondsLeft('waiter'),
    bill: secondsLeft('bill'),
  }));
  const ticking = left.waiter > 0 || left.bill > 0;

  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(
      () => setLeft({ waiter: secondsLeft('waiter'), bill: secondsLeft('bill') }),
      1000,
    );
    return () => clearInterval(timer);
  }, [ticking]);

  const send = useCallback(
    async (kind: 'waiter' | 'bill', body: Record<string, unknown>, success: string) => {
      if (!sessionId || !tenantId) {
        toast.error(t('messages.operationFailed'));
        return false;
      }
      if (!tableId) {
        // The API refuses a tableless request ("ambiguous across branches").
        toast.error(t(`${kind}.noTable`));
        return false;
      }
      if (secondsLeft(kind) > 0) {
        toast.info(t(`${kind}.cooldown`));
        return false;
      }
      const wait = (seconds: number) => {
        readyAt[kind] = Date.now() + seconds * 1000;
        setLeft({ waiter: secondsLeft('waiter'), bill: secondsLeft('bill') });
      };
      setBusy(kind);
      try {
        const api = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
        // On 401 (expired guest session) re-mint once and retry: nothing was
        // written by the refused attempt.
        await retryWith401Remint(
          (sid) =>
            axios.post(`${api}/customer-orders/${kind}-requests`, {
              tenantId,
              tableId,
              sessionId: sid,
              ...body,
            }),
          sessionId,
        );
        toast.success(success);
        wait(COOLDOWN_S);
        return true;
      } catch (error) {
        const res = (error as { response?: { status?: number; data?: { message?: unknown } } })
          .response;
        if (res?.status === 400 && String(res.data?.message ?? '').toLowerCase().includes('pending')) {
          toast.info(t(`${kind}.alreadyPending`));
          wait(PENDING_COOLDOWN_S);
          return true;
        }
        toast.error(
          getApiErrorMessage(error, t(kind === 'waiter' ? 'waiter.callError' : 'bill.requestError')),
        );
        return false;
      } finally {
        setBusy(null);
      }
    },
    [sessionId, tenantId, tableId, t],
  );

  const callWaiter = useCallback(() => send('waiter', {}, t('waiter.callSuccess')), [send, t]);

  const requestBill = useCallback(
    (method?: BillPaymentMethod) => {
      // onClick handlers may pass an event: only a real choice goes to the API.
      const paymentMethod =
        method === 'CARD' || method === 'CASH' || method === 'POINTS' ? method : undefined;
      return send(
        'bill',
        paymentMethod ? { paymentMethod } : {},
        paymentMethod === 'CARD'
          ? t('bill.requestSuccessCard')
          : paymentMethod === 'POINTS'
            ? t('bill.requestSuccessPoints')
            : t('bill.requestSuccess'),
      );
    },
    [send, t],
  );

  return { callWaiter, requestBill, busy, waiterCooldown: left.waiter, billCooldown: left.bill };
}
