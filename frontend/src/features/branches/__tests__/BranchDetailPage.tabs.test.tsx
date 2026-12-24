import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const h = vi.hoisted(() => ({ active: 'b1', setBranchId: vi.fn(), fiscal: true }));

const branch = {
  id: 'b1', name: 'Merkez', code: 'M1', timezone: 'Europe/Istanbul', status: 'active', isHeadquarters: false,
  address: null,
};
vi.mock('../branchesApi', () => ({
  useGetBranch: () => ({ data: branch, isLoading: false, isError: false }),
  useUpdateBranch: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('../BranchOverview', () => ({ default: () => <div>OVERVIEW</div> }));
vi.mock('../../screens/ScreensSection', () => ({ default: ({ branchId }: { branchId: string }) => <div>SCREENS {branchId}</div> }));
vi.mock('../../arrival/useVenuePlace', () => ({
  useVenuePlaces: () => ({ find: () => undefined, branches: [{ id: 'b1' }, { id: 'b2' }] }),
}));
vi.mock('../../health/healthApi', () => ({ useGetHealthOverview: () => ({ data: [] }) }));
vi.mock('../../../hooks/useCurrency', () => ({ useGetTenantSettings: () => ({ data: { name: 'Lokanta' } }) }));
vi.mock('../../devices/DeviceManagerSection', () => ({ default: () => <div>MESH</div> }));
vi.mock('../../devices/BrowserPrintSettings', () => ({ default: () => <div>PRINT</div> }));
vi.mock('../../devices/HardwareDevicesSection', () => ({ default: () => <div>HARDWARE</div> }));
vi.mock('../BranchNetworkSection', () => ({ default: () => <div>NETWORK</div> }));
vi.mock('../../../pages/settings/PaymentTerminalsSettingsPage', () => ({
  PaymentTerminalsPanel: () => <div>TERMINALS</div>,
}));
vi.mock('../../fiscal/FiscalDevicesPanel', () => ({ FiscalDevicesPanel: () => <div>YAZARKASA</div> }));
vi.mock('../../../store/branchScopeStore', () => ({
  useBranchScopeStore: (sel: (s: unknown) => unknown) => sel({ branchId: h.active, setBranchId: h.setBranchId }),
}));
vi.mock('../../../contexts/SubscriptionContext', () => ({
  useSubscription: () => ({ hasIntegration: () => h.fiscal }),
}));
vi.mock('@/lib/tauri', () => ({ isTauri: () => false, HardwareService: {} }));

import BranchDetailPage from '../BranchDetailPage';

// A fresh tree each time: the same element would let React skip the re-render.
const page = (search = '') => (
  <MemoryRouter initialEntries={[`/admin/branches/b1${search}`]}>
    <Routes>
      <Route path="/admin/branches/:id" element={<BranchDetailPage />} />
    </Routes>
  </MemoryRouter>
);

describe('BranchDetailPage tabs', () => {
  beforeEach(() => {
    h.active = 'b1';
    h.fiscal = true;
    h.setBranchId.mockClear();
  });

  it('opens on the overview and at the tab a link asks for', () => {
    const { unmount } = render(page());
    expect(screen.getByText('OVERVIEW')).toBeInTheDocument();
    unmount();
    render(page('?tab=screens'));
    expect(screen.getByText('SCREENS b1')).toBeInTheDocument();
  });

  it.each([
    ['terminals', 'TERMINALS'],
    ['fiscal', 'YAZARKASA'],
    ['printers', 'PRINT'],
  ])('never shows %s of a branch the panel is not working in', (tab, content) => {
    const { rerender } = render(page(`?tab=${tab}`));
    expect(screen.getByText(content)).toBeInTheDocument();

    // The top bar moved to another branch while the tab was open.
    h.active = 'b2';
    rerender(page(`?tab=${tab}`));
    expect(screen.queryByText(content)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Switch to this branch' }));
    expect(h.setBranchId).toHaveBeenCalledWith('b1');
  });

  it('still shows the screens of another branch: they are written with its own id', () => {
    h.active = 'b2';
    render(page('?tab=screens'));
    expect(screen.getByText('SCREENS b1')).toBeInTheDocument();
  });

  it('keeps invoices reachable when the package has no cash register', () => {
    h.fiscal = false;
    render(page('?tab=fiscal'));
    expect(screen.getByRole('button', { name: 'Open invoice settings' })).toBeInTheDocument();
    expect(screen.queryByText('YAZARKASA')).toBeNull();
    expect(screen.getByText('See packages')).toBeInTheDocument();
  });
});
