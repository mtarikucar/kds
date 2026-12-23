import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import { UserRole } from '../../types';
import { useArrivalStore } from '../arrival/arrivalStore';
import type { Branch } from './branchesApi';

const h = vi.hoisted(() => ({
  branches: { data: [] as unknown[], isLoading: false },
  navigate: vi.fn(),
  locationState: null as { from?: string } | null,
  user: { role: 'ADMIN' } as { role: string } | null,
  logout: vi.fn(),
  places: {} as Record<string, unknown>,
  townOf: vi.fn(),
}));

vi.mock('./branchesApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./branchesApi')>()),
  useListBranches: () => h.branches,
}));
vi.mock('../arrival/useVenuePlace', () => ({
  useVenuePlaces: () => ({ find: (id: string) => h.places[id] ?? null }),
}));
vi.mock('../arrival/towns', () => ({ townOf: h.townOf }));
vi.mock('../floor-plan/venue3d/graphics', () => ({ graphics: () => 'chip' }));
vi.mock('../auth/authApi', () => ({
  useLogout: () => ({ mutate: h.logout }),
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => h.navigate,
  useLocation: () => ({ pathname: '/branch-select', state: h.locationState }),
}));
vi.mock('../../store/authStore', () => ({
  useAuthStore: (sel: (s: { user: unknown }) => unknown) => sel({ user: h.user }),
}));

import BranchSelectPage from './BranchSelectPage';

const mkBranch = (o: Partial<Branch>): Branch => ({
  id: 'b-1',
  tenantId: 't-1',
  name: 'Kadıköy',
  code: 'KDK',
  timezone: 'Europe/Istanbul',
  address: null,
  status: 'active',
  isHeadquarters: false,
  createdAt: '2026-01-01T00:00:00Z',
  ...o,
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <BranchSelectPage />
    </MemoryRouter>,
  );

beforeEach(() => {
  h.places = {};
  useArrivalStore.setState({ flight: null });
  useBranchScopeStore.getState().clear();
  localStorage.clear();
  h.navigate.mockReset();
  h.logout.mockReset();
  h.locationState = null;
  h.user = { role: 'ADMIN' };
  h.branches.data = [
    mkBranch({ id: 'b-1', name: 'Kadıköy', isHeadquarters: true }),
    mkBranch({ id: 'b-2', name: 'Beşiktaş', code: 'BSK' }),
    mkBranch({ id: 'b-3', name: 'Depo', code: null, status: 'suspended' }),
  ];
  h.branches.isLoading = false;
  useBranchScopeStore.getState().hydrateFromUser({
    id: 'u-1',
    email: 'u@example.com',
    firstName: 'T',
    lastName: 'U',
    role: UserRole.ADMIN,
    tenantId: 't-1',
    primaryBranchId: 'b-1',
    allowedBranchIds: [],
  } as never);
});

describe('BranchSelectPage', () => {
  it('lists every visible branch with HQ badge', () => {
    renderPage();
    expect(screen.getByText('Kadıköy')).toBeInTheDocument();
    expect(screen.getByText('Beşiktaş')).toBeInTheDocument();
    expect(screen.getByText('Depo')).toBeInTheDocument();
    expect(screen.getByText('Headquarters')).toBeInTheDocument();
  });

  it('filters to the allow-list when one is present', () => {
    // A scoped ADMIN (explicit allow-list) is NOT wildcard — mirrors what a
    // real hydrateFromUser() would compute for this allowedBranchIds value.
    useBranchScopeStore.setState({ allowedBranchIds: ['b-2'], isWildcard: false });
    renderPage();
    expect(screen.getByText('Beşiktaş')).toBeInTheDocument();
    expect(screen.queryByText('Kadıköy')).not.toBeInTheDocument();
  });

  // Backend BranchGuard's wildcard rule is ADMIN-only — a MANAGER (or any
  // non-ADMIN) with an empty allow-list is a data bug, not wildcard access.
  it('shows zero branches for a non-wildcard user with an empty allow-list', () => {
    useBranchScopeStore.getState().hydrateFromUser({
      id: 'u-2',
      email: 'm@example.com',
      firstName: 'M',
      lastName: 'G',
      role: UserRole.MANAGER,
      tenantId: 't-1',
      primaryBranchId: 'b-1',
      allowedBranchIds: [],
    } as never);
    expect(useBranchScopeStore.getState().isWildcard).toBe(false);
    renderPage();
    expect(screen.queryByText('Kadıköy')).not.toBeInTheDocument();
    expect(screen.queryByText('Beşiktaş')).not.toBeInTheDocument();
    expect(screen.getByText('No branches you can access')).toBeInTheDocument();
  });

  it('selecting a branch stores it, marks it chosen and navigates back', () => {
    h.locationState = { from: '/admin/reports' };
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Beşiktaş/ }));
    const s = useBranchScopeStore.getState();
    expect(s.branchId).toBe('b-2');
    expect(s.branchChosen).toBe(true);
    expect(h.navigate).toHaveBeenCalledWith('/admin/reports', { replace: true });
  });

  it('falls back to /dashboard when there is no origin', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Beşiktaş/ }));
    expect(h.navigate).toHaveBeenCalledWith('/dashboard', { replace: true });
  });

  it('does not select a non-active branch but keeps it focusable', () => {
    renderPage();
    const suspended = screen.getByRole('button', { name: /Depo/ });
    // aria-disabled (not the `disabled` attribute) so keyboard/SR users still
    // reach it; the click is ignored by choose().
    expect(suspended).toHaveAttribute('aria-disabled', 'true');
    expect(suspended).not.toBeDisabled();
    fireEvent.click(suspended);
    expect(useBranchScopeStore.getState().branchId).not.toBe('b-3');
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it('shows the manage link for ADMIN', () => {
    renderPage();
    expect(screen.getByRole('link', { name: /Manage Branches/ })).toHaveAttribute(
      'href',
      '/admin/branches',
    );
  });

  it('hides the manage link for non-admin roles', () => {
    h.user = { role: 'WAITER' };
    renderPage();
    expect(screen.queryByRole('link', { name: /Manage Branches/ })).not.toBeInTheDocument();
  });

  it('offers a back affordance only when a branch was already chosen (voluntary visit)', () => {
    useBranchScopeStore.setState({ branchChosen: true });
    renderPage();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument();
  });

  it('offers logout (not back) in forced first-entry mode so the user is never trapped', () => {
    useBranchScopeStore.setState({ branchChosen: false });
    renderPage();
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    const logoutBtn = screen.getByRole('button', { name: 'Logout' });
    fireEvent.click(logoutBtn);
    expect(h.logout).toHaveBeenCalled();
  });

  describe('flying to the branch', () => {
    const from = { name: 'Kadıköy', lat: 40.99, lng: 29.03 };
    const to = { name: 'Moda', lat: 40.98, lng: 29.02 };
    beforeEach(() => {
      h.branches = { data: [mkBranch({ id: 'b-1' }), mkBranch({ id: 'b-2', name: 'Moda' })], isLoading: false };
      useBranchScopeStore.setState({ branchId: 'b-1', isWildcard: true, branchChosen: true });
      h.places = { 'b-1': from, 'b-2': to };
    });

    it('leaves the current branch and lands on the chosen one', () => {
      renderPage();
      fireEvent.click(screen.getByRole('button', { name: /Moda/ }));
      expect(useArrivalStore.getState().flight).toEqual({ from, to });
      expect(h.navigate).toHaveBeenCalled();
    });

    it('has the neighbourhoods at hand before the flight begins', () => {
      h.townOf.mockClear();
      renderPage();
      // The one it leaves.
      expect(h.townOf.mock.calls).toEqual([[from]]);
      fireEvent.pointerEnter(screen.getByRole('button', { name: /Moda/ }));
      expect(h.townOf).toHaveBeenLastCalledWith(to);
    });

    it('switches without a flight when the branch is not on the map', () => {
      h.places = { 'b-1': from };
      renderPage();
      fireEvent.click(screen.getByRole('button', { name: /Moda/ }));
      expect(useArrivalStore.getState().flight).toBeNull();
      expect(useBranchScopeStore.getState().branchId).toBe('b-2');
    });
  });
});
