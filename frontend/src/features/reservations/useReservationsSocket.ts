import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { initializeSocket, disconnectSocket } from '../../lib/socket';
import { PENDING_RESERVATION_COUNT_KEY } from './reservationsApi';

/**
 * Keeps the admin reservations screen live. The backend emits
 * `reservation:new` on every create (online guest, staff phone entry,
 * walk-in) and `reservation:updated` on every lifecycle transition /
 * edit, to the same tenant/branch rooms the KDS socket already joins —
 * so a plain invalidate-and-refetch is enough; the payload
 * ({ reservationId, status, date }) carries no row data on purpose.
 *
 * Mount in any component that renders the reservations list/stats.
 */
export function useReservationsSocket() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = initializeSocket();
    const invalidate = () => {
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['reservationStats'] });
      queryClient.invalidateQueries({ queryKey: [PENDING_RESERVATION_COUNT_KEY] });
    };

    const events = ['reservation:new', 'reservation:updated'];
    events.forEach((e) => socket.on(e, invalidate));

    return () => {
      events.forEach((e) => socket.off(e, invalidate));
      disconnectSocket();
    };
  }, [queryClient]);
}
