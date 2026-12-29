import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../lib/api', () => ({ api, default: api }));
vi.mock('react-i18next', async (orig) => ({
  ...(await orig<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (k: string, o?: Record<string, string>) => [k, ...Object.values(o ?? {})].join(' '),
  }),
}));
vi.mock('../../features/auth/authApi', () => ({
  useProfile: () => ({ data: { tenantName: 'Lezzet' } }),
  useLogout: () => ({ mutate: vi.fn(), isPending: false }),
}));

import ConnectAssistantPage, { leave } from './ConnectAssistantPage';
import { useAuthStore } from '../../store/authStore';
import type { User } from '../../types';

const ASK = {
  clientName: 'Claude',
  clientHost: null,
  host: 'claude.ai',
  onThisDevice: false,
  access: 'write',
};

function open(role = 'ADMIN', search = '?request=r1') {
  useAuthStore.setState({
    user: { id: 'u', email: 'a@b.c', role } as unknown as User,
    isAuthenticated: true,
    demoMode: false,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/connect-assistant${search}`]}>
        <ConnectAssistantPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ConnectAssistantPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue({ data: ASK });
    api.post.mockResolvedValue({ data: { redirect: 'https://claude.ai/cb?code=1' } });
    vi.spyOn(leave, 'to').mockImplementation(() => {});
  });

  it('shows who asks and where access goes, and starts from view only', async () => {
    open();
    expect(await screen.findByText('consent.title Claude')).toBeInTheDocument();
    expect(screen.getByText('Lezzet')).toBeInTheDocument();
    expect(screen.getByText('claude.ai')).toBeInTheDocument();
    expect(screen.getByText('consent.nameWarning')).toBeInTheDocument();
    fireEvent.click(screen.getByText('consent.allow'));
    await waitFor(() => expect(leave.to).toHaveBeenCalledWith('https://claude.ai/cb?code=1'));
    expect(api.post).toHaveBeenCalledWith('/v1/assistants/requests/r1/approve', { access: 'read' });
  });

  it('allows changes only when chosen', async () => {
    open('MANAGER');
    fireEvent.click(await screen.findByLabelText(/consent\.write/));
    fireEvent.click(screen.getByText('consent.allow'));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/v1/assistants/requests/r1/approve', { access: 'write' }),
    );
  });

  it('offers no change right to an assistant that asked to read', async () => {
    api.get.mockResolvedValue({ data: { ...ASK, access: 'read' } });
    open();
    await screen.findByText('consent.read');
    expect(screen.queryByText('consent.write')).toBeNull();
  });

  it('refuses without giving anything', async () => {
    open();
    fireEvent.click(await screen.findByText('consent.deny'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/v1/assistants/requests/r1/deny'));
    expect(await screen.findByText('consent.denied')).toBeInTheDocument();
  });

  it('tells a waiter why not, without asking the server', () => {
    open('WAITER');
    expect(screen.getByText('consent.wrongRole')).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('explains a stale request and a broken one', async () => {
    api.get.mockRejectedValue({ response: { status: 404 } });
    open();
    expect(await screen.findByText('consent.expired')).toBeInTheDocument();
    open('ADMIN', '?error=invalid_client');
    expect(screen.getByText('consent.unknown')).toBeInTheDocument();
  });
});
