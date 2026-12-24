import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';

const h = vi.hoisted(() => ({
  branches: { data: [] as any[], isLoading: false },
  // v3.3.0 — branch capacity comes from the folded entitlement set (the same
  // number the server enforces inside the create transaction) rather than a
  // separate usage endpoint that no longer exists.
  cap: 1 as number,
  create: { mutate: vi.fn(), isPending: false },
}));
vi.mock('./branchesApi', () => ({
  useBranchOverview: () => h.branches,
  useCreateBranch: () => h.create,
}));
vi.mock('../../contexts/SubscriptionContext', () => ({
  useEntitlements: () => ({
    checkLimit: (_key: string, current: number) =>
      h.cap === -1
        ? { allowed: true, current, limit: -1, remaining: Infinity }
        : {
            allowed: current < h.cap,
            current,
            limit: h.cap,
            remaining: Math.max(0, h.cap - current),
          },
  }),
}));

vi.mock('../../hooks/useCurrency', () => ({ useGetTenantSettings: () => ({ data: undefined }) }));
vi.mock('../../store/branchScopeStore', () => ({
  useBranchScopeStore: (sel: (s: unknown) => unknown) => sel({ branchId: 'b2' }),
}));

import BranchesPage from './BranchesPage';

function Landed() {
  return <p>{`branch ${useParams().id}${useLocation().search}`}</p>;
}
const row = (id: string, name: string) => ({
  id, name, timezone: 'Europe/Istanbul', status: 'active', createdAt: '2024-01-01T00:00:00Z',
  devices: { total: 0, online: 0, pending: 0 }, bridges: 0,
});

// The at-limit upsell renders a react-router <Link>, so the page needs a
// Router context.
const renderPage = (search = '') =>
  render(
    <MemoryRouter initialEntries={[`/admin/branches${search}`]}>
      <Routes>
        <Route path="/admin/branches" element={<BranchesPage />} />
        <Route path="/admin/branches/:id" element={<Landed />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  h.branches.data = [];
  h.branches.isLoading = false;
  h.cap = 10;
  h.create.mutate = vi.fn();
  h.create.isPending = false;
});

describe('BranchesPage', () => {
  it('renders existing branch rows', () => {
    h.branches.data = [
      {
        id: 'b1',
        name: 'Main',
        code: 'IST-01',
        timezone: 'Europe/Istanbul',
        status: 'active',
        isHeadquarters: true,
        createdAt: '2024-01-01T00:00:00Z',
        devices: { total: 2, online: 1, pending: 0 },
        bridges: 1,
      },
      row('b2', 'Kadikoy'),
    ];
    renderPage();
    expect(screen.getByText('Main')).toBeInTheDocument();
    expect(screen.getByText('IST-01')).toBeInTheDocument();
  });

  it('submits a new branch via the create mutation', () => {
    renderPage();
    const nameInput = screen.getAllByRole('textbox')[0];
    fireEvent.change(nameInput, { target: { value: 'Kadikoy' } });
    fireEvent.submit(nameInput.closest('form')!);
    expect(h.create.mutate).toHaveBeenCalledTimes(1);
    expect(h.create.mutate.mock.calls[0][0]).toMatchObject({ name: 'Kadikoy' });
  });

  it('does not submit when the name is empty', () => {
    renderPage();
    const form = screen.getAllByRole('textbox')[0].closest('form')!;
    fireEvent.submit(form);
    expect(h.create.mutate).not.toHaveBeenCalled();
  });

  it('offers another branch instead of the form when at the branch limit', () => {
    h.cap = 1;
    h.branches.data = [row('b1', 'Main')];
    renderPage('?new=1');
    expect(screen.getByTestId('branches-at-limit-hint')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('goes straight to the only branch, keeping the tab a link asked for', () => {
    h.branches.data = [row('b1', 'Main')];
    renderPage('?tab=screens');
    expect(screen.getByText('branch b1?tab=screens')).toBeInTheDocument();
  });

  it('takes a link to a tab to the branch the panel is working in', () => {
    h.branches.data = [row('b1', 'Main'), row('b2', 'Kadikoy')];
    renderPage('?tab=terminals');
    expect(screen.getByText('branch b2?tab=terminals')).toBeInTheDocument();
  });

  it('treats max === -1 as unlimited (no at-limit hint)', () => {
    h.cap = -1;
    renderPage();
    expect(
      screen.queryByTestId('branches-at-limit-hint'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('branches-usage')).toBeInTheDocument();
  });
});
