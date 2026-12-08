import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AuthLayout from './AuthLayout';

// --- mocks --------------------------------------------------------------

// i18n: echo the key (or the string fallback) so we can assert on stable text.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: any) => (typeof fallback === 'string' ? fallback : key),
    i18n: { language: 'en' },
  }),
  // i18n/config (imported transitively via RTL_LANGUAGES) calls .use(initReactI18next).
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('../LanguageSwitcher', () => ({
  default: () => <div data-testid="lang-switcher" />,
}));

function renderLayout() {
  return render(
    <MemoryRouter>
      <AuthLayout variant="login">
        <div>form goes here</div>
      </AuthLayout>
    </MemoryRouter>,
  );
}

describe('AuthLayout brand panel', () => {
  it('shows the product headline and the four feature points', () => {
    renderLayout();
    expect(screen.getByText('auth:branding.panel.loginTitle')).toBeInTheDocument();
    for (const n of [1, 2, 3, 4]) {
      expect(screen.getByText(`auth:branding.panel.point${n}`)).toBeInTheDocument();
    }
  });

  it('has no mascot image and no decorative emoji', () => {
    const { container } = renderLayout();
    expect(container.querySelector('img')).toBeNull();
    expect((container.textContent ?? '').replace(/\u00a9/g, '')).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('AuthLayout legal footer', () => {
  // Google OAuth verification requires the homepage (hummytummy.com → /login,
  // which renders this layout) to carry a crawlable link to the privacy policy.
  it('renders a Privacy Policy link pointing at /privacy', () => {
    renderLayout();
    const link = screen.getByRole('link', { name: 'Privacy Policy' });
    expect(link).toHaveAttribute('href', '/privacy');
  });

  it('renders a Terms of Service link pointing at /terms', () => {
    renderLayout();
    const link = screen.getByRole('link', { name: 'Terms of Service' });
    expect(link).toHaveAttribute('href', '/terms');
  });
});
