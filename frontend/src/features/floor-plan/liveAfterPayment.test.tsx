import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

/** A bill is paid on the till, where the plan is not on screen; the dashboard must not show the table as taken. */

const getMock = vi.fn();
vi.mock('../../lib/api', () => ({ default: { get: (...a: unknown[]) => getMock(...a) } }));
vi.mock('../../i18n/config', () => ({ default: { t: (k: string) => k } }));
vi.mock('../../store/branchScopeStore', () => ({
  useBranchScopeStore: (selector: (s: unknown) => unknown) => selector({ branchId: 'b-1' }),
}));

const listeners = new Map<string, Set<() => void>>();
const fire = (event: string) => act(() => listeners.get(event)?.forEach((run) => run()));
vi.mock('../../lib/socket', () => ({
  initializeSocket: () => ({
    on: (e: string, run: () => void) => listeners.set(e, (listeners.get(e) ?? new Set()).add(run)),
    off: (e: string, run: () => void) => listeners.get(e)?.delete(run),
  }),
  disconnectSocket: vi.fn(),
}));

import { useFloorPlan } from './floorPlanApi';
import { useFloorPlanSocket } from './useFloorPlanSocket';
import { useVenueAlerts } from './useVenueAlerts';
import { useSalesReport } from '../reports/reportsApi';

let status: string;
let sales: number;
let bills: unknown[];

function dashboard(client: QueryClient) {
  return renderHook(
    () => {
      useFloorPlanSocket();
      const { data: plan } = useFloorPlan();
      const { data: report } = useSalesReport({ startDate: 'd', endDate: 'd' });
      return { table: plan?.zones[0].tables[0].status, sales: report?.totalSales, alerts: useVenueAlerts().length };
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    },
  );
}

const pay = () => {
  status = 'AVAILABLE';
  sales = 250;
  bills = [];
};

describe('dashboard after a payment', () => {
  let client: QueryClient;
  beforeEach(() => {
    listeners.clear();
    status = 'OCCUPIED';
    sales = 0;
    bills = [{ id: 'r1', tableId: 't1', status: 'PENDING', createdAt: '2026-12-26T10:00:00Z', table: { id: 't1', number: '1' } }];
    // As in main.tsx: what was fetched counts as fresh for five minutes.
    client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false } } });
    getMock.mockImplementation(async (url: string) => {
      if (url === '/floor-plan') return { data: { zones: [{ tables: [{ id: 't1', status }] }], unplacedTables: [] } };
      if (url === '/reports/sales') return { data: { totalSales: sales } };
      return { data: url.includes('bill-requests') ? bills : [] };
    });
  });

  it('shows the freed table, the sale and no open call when one comes back from the till', async () => {
    const before = dashboard(client);
    await waitFor(() => expect(before.result.current).toEqual({ table: 'OCCUPIED', sales: 0, alerts: 1 }));
    before.unmount();
    pay();
    const after = dashboard(client);
    await waitFor(() => expect(after.result.current).toEqual({ table: 'AVAILABLE', sales: 250, alerts: 0 }));
  });

  it('counts a payment taken on another device while it is open', async () => {
    const { result } = dashboard(client);
    await waitFor(() => expect(result.current).toEqual({ table: 'OCCUPIED', sales: 0, alerts: 1 }));
    pay();
    fire('payment:success');
    await waitFor(() => expect(result.current).toMatchObject({ table: 'AVAILABLE', sales: 250 }));
  });

  it('catches up on what happened while the connection was gone', async () => {
    const { result } = dashboard(client);
    await waitFor(() => expect(result.current).toEqual({ table: 'OCCUPIED', sales: 0, alerts: 1 }));
    const asked = getMock.mock.calls.length;
    fire('connect'); // the first one: nothing was missed
    expect(getMock).toHaveBeenCalledTimes(asked);
    fire('disconnect');
    pay();
    fire('connect');
    await waitFor(() => expect(result.current).toEqual({ table: 'AVAILABLE', sales: 250, alerts: 0 }));
  });
});
