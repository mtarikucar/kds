import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({
  posSettings: { data: undefined as any, isLoading: false },
  updateAsync: vi.fn(),
  triggerSave: vi.fn(),
  retry: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  gateway: { enabled: true } as any,
}));

vi.mock('../../features/pos/posApi', () => ({
  useGetPosSettings: () => h.posSettings,
  useUpdatePosSettings: () => ({ mutateAsync: h.updateAsync }),
}));
vi.mock('../../features/merchantGateway/merchantGatewayApi', () => ({
  useMerchantGateway: () => ({ data: h.gateway }),
}));
vi.mock('../../components/settings/OnlineOrderSettings', () => ({
  default: () => null,
}));
vi.mock('../../components/settings/MealCardSettings', () => ({
  default: () => null,
}));
vi.mock('../../components/settings/ReviewQrSettings', () => ({
  default: () => null,
}));
vi.mock('../../features/merchantGateway/MerchantGatewayCard', () => ({
  default: () => <div data-testid="merchant-gateway-card" />,
}));
vi.mock('../../store/authStore', () => ({
  useAuthStore: (sel: (s: any) => unknown) => sel({ user: { role: 'ADMIN' } }),
}));
vi.mock('../../hooks/useAutoSave', () => ({
  useAutoSave: () => ({ status: 'idle', setValue: h.triggerSave, retry: h.retry }),
}));
vi.mock('sonner', () => ({
  toast: {
    error: (m: string) => h.toastError(m),
    success: (m: string) => h.toastSuccess(m),
  },
}));
vi.mock('../../components/settings/SettingsToggle', () => ({
  SettingsToggle: ({
    label,
    checked,
    onChange,
  }: {
    label: string;
    checked: boolean;
    onChange: (v: boolean) => void;
  }) => (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  ),
  SettingsSelect: ({ label }: { label: string }) => (
    <div data-testid="settings-select">{label}</div>
  ),
  SettingsInput: ({
    label,
    value,
    onChange,
    error,
  }: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    error?: string;
  }) => (
    <label>
      {label}
      <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      {error && <span>{error}</span>}
    </label>
  ),
}));
vi.mock('../../components/settings/SettingsSection', () => ({
  SettingsSection: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SettingsDivider: () => <hr />,
  SettingsGroup: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

import POSSettingsPage from './POSSettingsPage';
import { parseChargeInput } from './parseChargeInput';

beforeEach(() => {
  h.posSettings.data = {
    enableTablelessMode: false,
    enableTwoStepCheckout: true,
    showProductImages: true,
    enableCustomerOrdering: true,
    enableCustomerSelfPay: false,
    defaultMapView: '2d',
    requireServedForDineInPayment: false,
  };
  h.posSettings.isLoading = false;
  h.triggerSave.mockReset();
  h.toastError.mockReset();
});

describe('POSSettingsPage', () => {
  it('shows the loading state', () => {
    h.posSettings.isLoading = true;
    render(<POSSettingsPage />, { wrapper: MemoryRouter });
    expect(screen.getByText('posSettings.loading')).toBeInTheDocument();
  });

  it('renders the heading', () => {
    render(<POSSettingsPage />, { wrapper: MemoryRouter });
    expect(
      screen.getByRole('heading', { name: 'posSettings.title' }),
    ).toBeInTheDocument();
  });

  it('blocks disabling two-step checkout while customer ordering is on', () => {
    render(<POSSettingsPage />, { wrapper: MemoryRouter });
    const twoStep = screen.getByRole('checkbox', {
      name: 'twoStepCheckout.title',
    });
    fireEvent.click(twoStep); // attempt to turn off
    expect(h.toastError).toHaveBeenCalledWith(
      'twoStepCheckout.cannotDisableWithCustomerOrdering',
    );
    expect(h.triggerSave).not.toHaveBeenCalled();
  });

  it('saves an allowed toggle change', () => {
    render(<POSSettingsPage />, { wrapper: MemoryRouter });
    const tableless = screen.getByRole('checkbox', {
      name: 'enableTablelessMode',
    });
    fireEvent.click(tableless);
    expect(h.triggerSave).toHaveBeenCalledWith(
      expect.objectContaining({ enableTablelessMode: true }),
    );
  });

  it("won't switch pay-at-table on before the restaurant connects its own account", () => {
    h.gateway = { enabled: false };
    render(<POSSettingsPage />, { wrapper: MemoryRouter });
    fireEvent.click(screen.getByRole('checkbox', { name: 'customerSelfPay.title' }));
    expect(h.triggerSave).not.toHaveBeenCalled();
    expect(h.toastError).toHaveBeenCalledWith('merchantGateway.requiredForSelfPay');
    expect(screen.getByTestId('merchant-gateway-card')).toBeInTheDocument();
    h.gateway = { enabled: true };
  });

  it('switches pay-at-table on once the account is connected', () => {
    h.gateway = { enabled: true };
    render(<POSSettingsPage />, { wrapper: MemoryRouter });
    fireEvent.click(screen.getByRole('checkbox', { name: 'customerSelfPay.title' }));
    expect(h.triggerSave).toHaveBeenCalledWith(
      expect.objectContaining({ enableCustomerSelfPay: true }),
    );
  });

  it('saves a cover charge per guest and rejects a bad value', () => {
    render(<POSSettingsPage />, { wrapper: MemoryRouter });
    const [cover, service] = screen.getAllByRole('textbox');
    fireEvent.change(cover, { target: { value: '25,50' } });
    expect(h.triggerSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ coverChargePerGuest: 25.5 }),
    );
    h.triggerSave.mockClear();
    fireEvent.change(service, { target: { value: '75' } });
    expect(h.triggerSave).not.toHaveBeenCalled();
    expect(service).toHaveValue('75');
    expect(screen.getByText(/charges\.invalidPercent|0 ile 50/)).toBeInTheDocument();
  });
});

describe('parseChargeInput', () => {
  it('accepts comma decimals and blank as zero, rejects junk and out of range', () => {
    expect(parseChargeInput('12,5', 100)).toBe(12.5);
    expect(parseChargeInput('', 100)).toBe(0);
    expect(parseChargeInput('abc', 100)).toBeNull();
    expect(parseChargeInput('1.234', 100)).toBeNull();
    expect(parseChargeInput('101', 100)).toBeNull();
  });
});
