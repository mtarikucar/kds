import { describe, expect, it } from 'vitest';
import { eveningAt } from './daylight';

const at = (month: number, hour: number, minute = 0) => eveningAt(new Date(2026, month - 1, 21, hour, minute));

describe('eveningAt', () => {
  it('is day at noon and dark at night, all year', () => {
    for (let m = 1; m <= 12; m++) {
      expect(at(m, 13), `month ${m}`).toBe(0);
      expect(at(m, 23), `month ${m}`).toBe(1);
      expect(at(m, 3), `month ${m}`).toBe(1);
    }
  });

  it('gets dark early in winter and late in summer', () => {
    expect(at(12, 18, 30)).toBe(1);
    expect(at(6, 18, 30)).toBe(0);
    expect(at(6, 21, 30)).toBeGreaterThan(0.8);
  });

  it('goes over slowly instead of switching', () => {
    const evening = Array.from({ length: 13 }, (_, i) => at(12, 16, 0 + i * 10));
    evening.slice(1).forEach((v, i) => {
      expect(v).toBeGreaterThanOrEqual(evening[i]);
      expect(v - evening[i]).toBeLessThan(0.25);
    });
    expect(evening.some((v) => v > 0.2 && v < 0.8)).toBe(true);
  });
});
