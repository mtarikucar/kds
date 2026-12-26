import { useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { onReconnect } from '../../lib/onReconnect';
import { disconnectSocket, initializeSocket } from '../../lib/socket';
import { useBillRequests, usePendingOrders, useWaiterRequests } from '../orders/ordersApi';
import { collectAlerts } from './venueAlerts';

/** Live list of what the tables are waiting for (approval, bill, waiter). */
export function useVenueAlerts() {
  const queryClient = useQueryClient();
  const { data: orders } = usePendingOrders();
  const { data: bills } = useBillRequests();
  const { data: waiters } = useWaiterRequests();

  useEffect(() => {
    const socket = initializeSocket();
    const refresh = (key: string) => () => queryClient.invalidateQueries({ queryKey: [key] });
    const orderChange = refresh('orders');
    const billChange = refresh('billRequests');
    const waiterChange = refresh('waiterRequests');
    const handlers: [string, () => void][] = [
      ['order:new', orderChange],
      ['order:updated', orderChange],
      ['order:status-changed', orderChange],
      ['payment:success', orderChange],
      ['table:orders-transferred', orderChange],
      ['bill-request:new', billChange],
      ['bill-request:updated', billChange],
      ['waiter-request:new', waiterChange],
      ['waiter-request:updated', waiterChange],
    ];
    handlers.forEach(([event, run]) => socket.on(event, run));
    const stopCatchingUp = onReconnect(socket, () => [orderChange, billChange, waiterChange].forEach((run) => run()));
    return () => {
      handlers.forEach(([event, run]) => socket.off(event, run));
      stopCatchingUp();
      disconnectSocket();
    };
  }, [queryClient]);

  return useMemo(() => collectAlerts(orders, bills, waiters), [orders, bills, waiters]);
}
