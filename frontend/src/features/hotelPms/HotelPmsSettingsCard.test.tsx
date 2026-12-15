import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
let role = 'ADMIN';
vi.mock('../../store/authStore', () => ({
  useAuthStore: (sel: any) => sel({ user: { role } }),
}));
const save = vi.fn();
// Stable like react-query's cached data (a fresh object each render would
// re-run the form's sync effect and wipe what the user typed).
const SETTINGS = {
  data: {
    provider: 'hotelrunner',
    enabled: false,
    hrId: '',
    posId: '',
    hasToken: false,
    departmentId: '',
    revenueAccountId: '',
    lastSyncedAt: null,
  },
};
vi.mock('./hotelPmsApi', () => ({
  useHotelPmsSettings: () => SETTINGS,
  useSaveHotelPmsSettings: () => ({ mutate: save, isPending: false }),
  useHotelPmsCodes: () => ({ mutate: vi.fn(), isPending: false, data: undefined, isSuccess: false }),
  useHotelPmsPostings: () => ({ data: [] }),
  useRetryPmsCancel: () => ({ mutate: vi.fn(), isPending: false }),
}));

import HotelPmsSettingsCard from './HotelPmsSettingsCard';

describe('HotelPmsSettingsCard', () => {
  beforeEach(() => {
    role = 'ADMIN';
    save.mockReset();
  });

  it('renders nothing for a manager', () => {
    role = 'MANAGER';
    const { container } = render(<HotelPmsSettingsCard />);
    expect(container.innerHTML).toBe('');
  });

  it('saves HR ID, POS ID and token', () => {
    render(<HotelPmsSettingsCard />);
    const inputs = screen.getAllByRole('textbox');
    fireEvent.change(inputs[0], { target: { value: '67890' } });
    fireEvent.change(inputs[1], { target: { value: '745' } });
    const token = document.querySelector('input[type="password"]') as HTMLInputElement;
    fireEvent.change(token, { target: { value: 'secret' } });
    fireEvent.click(screen.getByText('hotelPms.save'));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ hrId: '67890', posId: '745', token: 'secret', enabled: true }),
      expect.anything(),
    );
  });
});
