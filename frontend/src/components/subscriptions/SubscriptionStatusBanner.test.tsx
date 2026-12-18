import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RenewalBanner from './SubscriptionStatusBanner';

let ent: any;
vi.mock('../../contexts/SubscriptionContext', () => ({
  useEntitlements: () => ent,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const base = (over: Partial<any> = {}) => ({
  isLoading: false,
  license: { status: 'none' },
  renewal: null,
  hasFeature: () => false,
  snapshot: { trial: null },
  ...over,
});

const renderBanner = () =>
  render(
    <MemoryRouter>
      <RenewalBanner />
    </MemoryRouter>,
  );

describe('RenewalBanner — no package', () => {
  beforeEach(() => {
    ent = base();
  });

  it('asks a restaurant whose trial ran out to pick a package', () => {
    renderBanner();
    expect(screen.getByTestId('package-required-banner')).toBeInTheDocument();
  });

  it('stays quiet early in the trial', () => {
    ent = base({ snapshot: { trial: { endsAt: '', daysLeft: 10 } } });
    renderBanner();
    expect(screen.queryByTestId('package-required-banner')).toBeNull();
    expect(screen.queryByTestId('trial-ending-banner')).toBeNull();
  });

  it('warns in the last days of the trial', () => {
    ent = base({ snapshot: { trial: { endsAt: '', daysLeft: 2 } } });
    renderBanner();
    expect(screen.getByTestId('trial-ending-banner')).toBeInTheDocument();
  });

  it('stays quiet for an exempt account that has core access', () => {
    ent = base({ hasFeature: (k: string) => k === 'coreAccess' });
    renderBanner();
    expect(screen.queryByTestId('package-required-banner')).toBeNull();
  });
});
