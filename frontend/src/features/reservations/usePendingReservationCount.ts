import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';
import { initializeSocket, disconnectSocket } from '../../lib/socket';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { PENDING_RESERVATION_COUNT_KEY } from './reservationsApi';

/**
 * Count of PENDING reservations from today (UTC-anchored server-side)
 * onward — feeds the sidebar badge and the Bekleyenler tab label.
 *
 * Freshness: refetches on `reservation:new` / `reservation:updated`
 * socket events, with a 60s poll as fallback (badge hosts like the
 * Sidebar outlive any single page, so a missed event must self-heal).
 *
 * Pass `enabled: false` for users who can't hit the endpoint (role /
 * plan gated) — the Sidebar only enables it when the reservations nav
 * item itself is visible.
 */
export const usePendingReservationCount = (options?: { enabled?: boolean }) => {
  const enabled = options?.enabled ?? true;
  const branchId = useBranchScopeStore((s) => s.branchId);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    const socket = initializeSocket();
    const invalidate = () => {
      queryClient.invalidateQueries({ queryKey: [PENDING_RESERVATION_COUNT_KEY] });
    };
    const events = ['reservation:new', 'reservation:updated'];
    events.forEach((e) => socket.on(e, invalidate));
    return () => {
      events.forEach((e) => socket.off(e, invalidate));
      disconnectSocket();
    };
  }, [queryClient, enabled]);

  return useQuery<{ count: number }>({
    queryKey: [PENDING_RESERVATION_COUNT_KEY, branchId],
    queryFn: async () => {
      const response = await api.get('/reservations/pending-count');
      return response.data;
    },
    refetchInterval: 60_000,
    enabled,
  });
};
