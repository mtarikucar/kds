import { describe, it, expect } from 'vitest';
import { loyaltyPayable } from './LoyaltySection';

describe('loyaltyPayable', () => {
  it('uses all points when they cover less than the bill', () => {
    expect(loyaltyPayable(250, 100)).toEqual({ points: 250, amount: 25 });
  });
  it('caps at the amount due, in whole points', () => {
    expect(loyaltyPayable(5000, 42.37)).toEqual({ points: 423, amount: 42.3 });
  });
  it('returns zero when nothing is due', () => {
    expect(loyaltyPayable(100, 0)).toEqual({ points: 0, amount: 0 });
  });
});

describe('loyaltyPayable with a business rate', () => {
  it('uses the rate set in Loyalty rules', () => {
    expect(loyaltyPayable(100, 500, 0.5)).toEqual({ points: 100, amount: 50 });
    expect(loyaltyPayable(1000, 42.37, 0.25)).toEqual({ points: 169, amount: 42.25 });
  });
});
