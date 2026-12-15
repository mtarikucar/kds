import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const rotate = vi.fn().mockResolvedValue({ token: 'tok123' });
const testCall = vi.fn().mockResolvedValue({ ingested: 1 });

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../lib/api-error', () => ({ getApiErrorMessage: (_e: unknown, f: string) => f }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../../lib/api', () => ({ api: { defaults: { baseURL: 'https://api.example.com/api' } } }));
vi.mock('../../store/authStore', () => ({
  useAuthStore: (sel: any) => sel({ user: { role: 'ADMIN', tenantId: 't1' } }),
}));
vi.mock('./callerApi', () => ({
  callerSettingsKey: ['caller', 'settings'],
  useCallerSettings: () => ({ data: { configured: false, rotatedAt: null } }),
  rotateCallerToken: () => rotate(),
  sendTestCall: (p: string) => testCall(p),
}));

import CallerSetupCard from './CallerSetupCard';

describe('CallerSetupCard', () => {
  it('creates the PBX address once and shows it to copy', async () => {
    render(<CallerSetupCard />);
    fireEvent.click(screen.getByText('hummytummy.callerSetup.create'));
    await waitFor(() =>
      expect((screen.getByTestId('caller-hook-url') as HTMLInputElement).value).toBe(
        'https://api.example.com/api/v1/caller/hook/t1/tok123',
      ),
    );
  });

  it('sends a test call for a typed number', async () => {
    render(<CallerSetupCard />);
    fireEvent.change(screen.getByPlaceholderText('0532 000 00 00'), {
      target: { value: '0532 111 22 33' },
    });
    fireEvent.click(screen.getByText('hummytummy.callerSetup.test'));
    await waitFor(() => expect(testCall).toHaveBeenCalledWith('0532 111 22 33'));
  });
});
