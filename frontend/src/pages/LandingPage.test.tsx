import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LandingPage from './LandingPage';

const h = vi.hoisted(() => ({ token: null as string | null }));
vi.mock('../store/authStore', () => ({
  useAuthStore: (sel: (s: { accessToken: string | null }) => unknown) => sel({ accessToken: h.token }),
}));

beforeEach(() => {
  h.token = null;
});

function renderAt(path = '/') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/dashboard" element={<div>DASHBOARD</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('LandingPage (marketing homepage)', () => {
  it('says what it is and offers the two next steps above the fold', () => {
    renderAt();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Adisyon, mutfak ekranı ve QR menü/);
    const signUp = screen.getAllByRole('link', { name: /14 gün ücretsiz dene/ })[0];
    expect(signUp).toHaveAttribute('href', '/register');
    expect(screen.getByRole('link', { name: /Kayıt olmadan demoyu dene/ })).toHaveAttribute('href', '/demo');
  });

  it('shows the start steps, a human to call, the FAQ and honest integrations', () => {
    renderAt();
    expect(screen.getByText('Üç adımda ilk siparişinizi alın')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Beni arayın' })).toBeInTheDocument();
    expect(screen.getAllByText(/0850 840 73 03/).length).toBeGreaterThan(0);
    expect(screen.getByText('Sıkça sorulan sorular')).toBeInTheDocument();
    expect(screen.getByText('Yemeksepeti')).toBeInTheDocument();
    expect(screen.getByText('Migros Yemek')).toBeInTheDocument();
  });

  it('redirects logged-in visitors to the app', () => {
    h.token = 'access-token';
    renderAt();
    expect(screen.getByText('DASHBOARD')).toBeInTheDocument();
  });
});
