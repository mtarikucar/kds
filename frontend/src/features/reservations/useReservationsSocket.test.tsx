import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useReservationsSocket } from './useReservationsSocket';

const handlers = new Map<string, Set<() => void>>();
const socket = {
  on: (e: string, fn: () => void) => handlers.set(e, (handlers.get(e) ?? new Set()).add(fn)),
  off: (e: string, fn: () => void) => handlers.get(e)?.delete(fn),
};
vi.mock('../../lib/socket', () => ({ initializeSocket: () => socket, disconnectSocket: vi.fn() }));
const fire = (e: string) => handlers.get(e)?.forEach((fn) => fn());

describe('useReservationsSocket', () => {
  beforeEach(() => handlers.clear());

  const mount = () => {
    const client = new QueryClient();
    const asked = vi.spyOn(client, 'invalidateQueries');
    const hook = renderHook(() => useReservationsSocket(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    return { asked, ...hook };
  };

  it.each(['payment:success', 'table:orders-transferred', 'floor:layout-updated', 'reservation:updated'])(
    'asks for the bookings and the tables again on %s',
    (event) => {
      const { asked } = mount();
      fire(event);
      expect(asked).toHaveBeenCalledWith({ queryKey: ['reservations'] });
      expect(asked).toHaveBeenCalledWith({ queryKey: ['tables'] });
    },
  );

  it('catches up after a lost connection, and stops when closed', () => {
    const { asked, unmount } = mount();
    fire('connect');
    expect(asked).not.toHaveBeenCalled();
    fire('disconnect');
    fire('connect');
    expect(asked).toHaveBeenCalled();
    unmount();
    expect([...handlers.values()].every((set) => set.size === 0)).toBe(true);
  });
});
