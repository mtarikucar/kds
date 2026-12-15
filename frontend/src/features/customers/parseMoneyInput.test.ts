import { describe, it, expect } from 'vitest';
import { parseMoneyInput } from './parseMoneyInput';

describe('parseMoneyInput', () => {
  it('reads Turkish and dotted decimals', () => {
    expect(parseMoneyInput('1.250,50')).toBe(1250.5);
    expect(parseMoneyInput('1250,5')).toBe(1250.5);
    expect(parseMoneyInput('1250.50')).toBe(1250.5);
    expect(parseMoneyInput(' 300 ')).toBe(300);
  });

  it('rejects junk, negatives and three decimals', () => {
    expect(parseMoneyInput('')).toBeNull();
    expect(parseMoneyInput('abc')).toBeNull();
    expect(parseMoneyInput('-5')).toBeNull();
    expect(parseMoneyInput('1,234')).toBeNull();
  });
});
