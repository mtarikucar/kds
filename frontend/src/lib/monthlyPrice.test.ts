import { describe, expect, it } from 'vitest';
import {
  cyclePriceCents,
  deriveMonthlyPriceCents,
  effectiveMonthlyPriceCents,
  yearlySavingCents,
} from './monthlyPrice';

describe('monthlyPrice (mirror of the backend helper)', () => {
  it('derives yearly / 12 × 1.2 rounded to the nearest 10 TL', () => {
    expect(deriveMonthlyPriceCents(490_000)).toBe(49_000);
    expect(deriveMonthlyPriceCents(249_900)).toBe(25_000);
    expect(deriveMonthlyPriceCents(129_000)).toBe(13_000);
    expect(deriveMonthlyPriceCents(0)).toBe(0);
  });

  it('prefers the operator override and has no monthly price for one-time products', () => {
    expect(
      effectiveMonthlyPriceCents({ billing: 'annual', priceCents: 490_000, monthlyPriceCents: 45_000 }),
    ).toBe(45_000);
    expect(effectiveMonthlyPriceCents({ billing: 'oneTime', priceCents: 10_000 })).toBeNull();
    expect(cyclePriceCents({ billing: 'annual', priceCents: 490_000 }, 'annual')).toBe(490_000);
    expect(cyclePriceCents({ billing: 'annual', priceCents: 490_000 }, 'monthly')).toBe(49_000);
  });

  it('computes the yearly saving', () => {
    expect(yearlySavingCents({ billing: 'annual', priceCents: 490_000 })).toBe(98_000);
  });
});
