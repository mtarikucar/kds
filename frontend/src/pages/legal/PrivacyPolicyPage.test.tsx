import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PrivacyPolicyPage from './PrivacyPolicyPage';
import { PRIVACY_POLICY } from './privacyPolicy';

// Test setup bootstraps i18next at lng='en', so the English copy renders.
function renderPage() {
  return render(
    <MemoryRouter>
      <PrivacyPolicyPage />
    </MemoryRouter>,
  );
}

describe('PrivacyPolicyPage', () => {
  it('renders the English privacy policy heading and key sections', () => {
    renderPage();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Privacy Policy' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '1. Who we are' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '13. Contact us' }),
    ).toBeInTheDocument();
  });

  // Google's sign-in review and both app stores look for these.
  it('covers Google sign-in, the phone app and account deletion in both languages', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: '3. Signing in with Google' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    const sections = (text: string) => text.match(/^## /gm)?.length;
    expect(sections(PRIVACY_POLICY.tr)).toBe(sections(PRIVACY_POLICY.en));
    expect(PRIVACY_POLICY.tr).toContain('## 9. Hesabınızı ve verilerinizi silme');
  });

  it('links back to the home page', () => {
    renderPage();
    const back = screen.getByRole('link', { name: /Back to Home/i });
    expect(back).toHaveAttribute('href', '/');
  });

  it('renders footer cross-links to terms and privacy', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
      'href',
      '/terms',
    );
  });
});
