import { describe, it, expect } from 'vitest';
import { toCustomerDisplayLines } from './customerDisplayLines';

describe('toCustomerDisplayLines', () => {
  it('formats line totals with modifiers and lists the picks', () => {
    const lines = toCustomerDisplayLines(
      [
        {
          id: 'p1',
          name: 'Burger',
          price: '100',
          quantity: 2,
          lineId: 'L1',
          modifiers: [
            { modifierId: 'm1', name: 'Cheddar', priceAdjustment: 15, quantity: 1 },
            { modifierId: 'm2', name: 'Bacon', priceAdjustment: 10, quantity: 2 },
          ],
        } as any,
      ],
      (n) => n.toFixed(2),
    );
    expect(lines).toEqual([
      { key: 'L1', name: 'Burger', quantity: 2, detail: 'Cheddar, 2× Bacon', lineTotal: '270.00' },
    ]);
  });
});
