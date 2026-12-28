import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({ offer: null as unknown }));
vi.mock('../../features/licensing/licensingApi', async () => {
  const actual = await vi.importActual<typeof import('../../features/licensing/licensingApi')>(
    '../../features/licensing/licensingApi',
  );
  const row = (code: string, priceCents: number) => ({ code, priceCents, currency: 'TRY' });
  return {
    ...actual,
    useCatalogPricing: () => ({
      data: [row('license_annual', 420_000), row('plan_standard', 170_000), row('plan_pro', 400_000)],
    }),
    useFounderOffer: () => ({ data: h.offer }),
  };
});

import Packages from './Packages';

const offer = {
  code: 'KURUCU',
  bundleCodes: ['license_annual', 'plan_standard', 'plan_pro'],
  bundleCents: 499_000,
  extras: {},
  renewalBundleCents: 695_000,
  validUntil: '2027-01-31T21:00:00.000Z',
  maxRedemptions: 10,
  remaining: 10,
};
const show = () =>
  render(
    <MemoryRouter>
      <Packages />
    </MemoryRouter>,
  );

describe('home page packages', () => {
  beforeEach(() => {
    h.offer = null;
  });

  it('shows the founder price with its terms on the Pro card only', () => {
    h.offer = offer;
    show();
    const lines = screen.getAllByTestId('home-founder');
    expect(lines).toHaveLength(1);
    const card = lines[0].closest('article')!;
    expect(card).toHaveTextContent('Pro');
    expect(card).toHaveTextContent('₺4.990 / ilk yıl');
    expect(lines[0]).toHaveTextContent(
      '₺9.900 Kurucu fiyatı, KURUCU koduyla: ilk 10 işletmeye, 31 Ocak 2027 gününe kadar, yıllık ödemede. İkinci yıl ₺6.950.',
    );
    expect(screen.getByText('₺4.200')).toBeInTheDocument();
  });

  it.each([null, { ...offer, remaining: 0 }])('shows the list price when the offer is gone', (o) => {
    h.offer = o;
    show();
    expect(screen.queryByTestId('home-founder')).toBeNull();
    expect(screen.getByText('₺9.900')).toBeInTheDocument();
  });
});
