import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { initializeSocket, disconnectSocket } from '../../lib/socket';
import { onReconnect } from '../../lib/onReconnect';

/**
 * Keeps a live floor map in sync. Re-fetches the plan when:
 *  - an admin republishes the layout elsewhere (`floor:layout-updated`), or
 *  - anything that changes a table's status / active-order count happens
 *    (new/updated orders, status changes, payments, transfers, merges), or
 *  - the connection comes back after a gap.
 * A payment also moves the day's sales shown next to the map.
 *
 * The plan query (GET /floor-plan) already carries each table's status +
 * activeOrderCount, so a refetch is enough to recolor the map. Mount this in
 * any component that renders a LIVE FloorMap.
 */
export function useFloorPlanSocket() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = initializeSocket();
    const invalidate = () => {
      queryClient.invalidateQueries({ queryKey: ['floorPlan'] });
      // The Tables page renders ['tables']-derived UI (stats strip, action-sheet
      // edit) next to the live map — refreshing only the plan would let the two
      // contradict each other on remote status/layout changes.
      queryClient.invalidateQueries({ queryKey: ['tables'] });
    };

    const paid = () => {
      queryClient.invalidateQueries({ queryKey: ['reports', 'sales'] });
      queryClient.invalidateQueries({ queryKey: ['reports', 'sales-comparison'] });
    };

    const events = [
      'floor:layout-updated',
      'order:new',
      'order:updated',
      'order:status-changed',
      'payment:success',
      'table:orders-transferred',
      'table:merged',
      'table:unmerged',
    ];
    events.forEach((e) => socket.on(e, invalidate));
    socket.on('payment:success', paid);
    const stopCatchingUp = onReconnect(socket, () => {
      invalidate();
      paid();
    });

    return () => {
      events.forEach((e) => socket.off(e, invalidate));
      socket.off('payment:success', paid);
      stopCatchingUp();
      disconnectSocket();
    };
  }, [queryClient]);
}
