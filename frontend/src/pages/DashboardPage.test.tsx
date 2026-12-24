import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../types';

/** Today's sales on the dashboard: whose money they are, and who sees them. */
let role = UserRole.ADMIN;
vi.mock('../store/authStore', () => ({
  useAuthStore: (pick: (s: unknown) => unknown) => pick({ user: { id: 'u', role, tenantId: 't' } }),
}));
let branches: { id: string }[] | undefined;
vi.mock('../features/branches/branchesApi', () => ({
  useListBranches: () => ({ data: branches, isLoading: !branches }),
}));
vi.mock('../store/branchScopeStore', () => ({
  useBranchScopeStore: (pick: (s: unknown) => unknown) => pick({ branchId: 'kadikoy' }),
}));
let reports = true;
vi.mock('../contexts/SubscriptionContext', () => ({ useSubscription: () => ({ hasFeature: () => reports }) }));
const sales = vi.fn((_range: { branchId?: string }) => ({ data: { totalSales: 7205, totalOrders: 12 }, isLoading: false, isError: false }));
vi.mock('../features/reports/reportsApi', () => ({
  useSalesReport: (range: { branchId?: string }) => sales(range),
  useSalesComparison: () => ({ data: undefined }),
  metricTrend: () => null,
}));
vi.mock('../hooks/useFormatCurrency', () => ({ useFormatCurrency: () => (n: number) => `${n} TL` }));
vi.mock('../api/enhancedReportsApi', () => ({ useOrdersByHour: () => ({ data: undefined }) }));
vi.mock('../features/onboarding/setupApi', () => ({ useSetupProgress: () => ({ data: undefined }) }));
vi.mock('../features/onboarding/StepsChip', () => ({ default: () => null }));
vi.mock('../features/onboarding/FirstStepsChecklist', () => ({ default: () => null }));
vi.mock('../features/growth/GrowthCard', () => ({ default: () => null }));
let venue = true;
vi.mock('../features/floor-plan/components/VenuePanel', () => ({
  default: (p: { numbers: ReactNode; takeOrder: ReactNode; fallback: ReactNode; canEdit: boolean }) =>
    venue ? <div data-testid="venue" data-edit={p.canEdit}>{p.numbers}{p.takeOrder}</div> : <>{p.fallback}</>,
}));

import DashboardPage from './DashboardPage';

const open = () => render(<MemoryRouter><DashboardPage /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  role = UserRole.ADMIN;
  branches = [{ id: 'karakoy' }, { id: 'kadikoy' }];
  reports = true;
  venue = true;
});

describe('DashboardPage', () => {
  it("shows the money of the branch in view, not the whole business's", async () => {
    open();
    expect(await screen.findByText('7205 TL')).toBeInTheDocument();
    expect(sales.mock.lastCall![0].branchId).toBe('kadikoy');
  });

  it('asks for the business as a whole when there is one branch', async () => {
    branches = [{ id: 'kadikoy' }];
    open();
    await screen.findByText('7205 TL');
    expect(sales.mock.lastCall![0].branchId).toBeUndefined();
  });

  it('asks nothing before it knows the branches, or without the reports feature', async () => {
    branches = undefined;
    const { unmount } = open();
    await screen.findByTestId('venue');
    expect(sales).not.toHaveBeenCalled();
    unmount();
    branches = [{ id: 'karakoy' }, { id: 'kadikoy' }];
    reports = false;
    open();
    await screen.findByTestId('venue');
    expect(sales).not.toHaveBeenCalled();
  });

  it('keeps money and editing from waiters, and lets them take an order', async () => {
    role = UserRole.WAITER;
    open();
    expect(await screen.findByTestId('venue')).toHaveAttribute('data-edit', 'false');
    expect(sales).not.toHaveBeenCalled();
    const links = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/pos']);
  });

  it('still offers every page when there is no venue to show', async () => {
    venue = false;
    open();
    await waitFor(() => expect(screen.getAllByRole('link').length).toBeGreaterThan(7));
    expect(screen.queryByTestId('venue')).toBeNull();
  });
});
