import { describe, it, expect } from 'vitest';
import {
  cvvValid,
  digitsOnly,
  formatCardNumber,
  formatExpiry,
  luhnValid,
  ownerValid,
  parseExpiry,
} from './cardValidation';

describe('cardValidation', () => {
  it('accepts Luhn-valid numbers and rejects the rest', () => {
    expect(luhnValid('4355 0843 5508 4358')).toBe(true); // PayTR test card
    expect(luhnValid('5571135571135575')).toBe(true);
    expect(luhnValid('4355084355084357')).toBe(false);
    expect(luhnValid('1234')).toBe(false);
    expect(luhnValid('')).toBe(false);
  });

  it('groups the number in fours and caps it at 19 digits', () => {
    expect(formatCardNumber('4355084355084358')).toBe('4355 0843 5508 4358');
    expect(formatCardNumber('4355-0843 55ab')).toBe('4355 0843 55');
    expect(digitsOnly(formatCardNumber('1'.repeat(25)))).toHaveLength(19);
  });

  it('formats and parses MM/YY, rejecting past and impossible dates', () => {
    const now = new Date(2026, 11, 15); // December 2026
    expect(formatExpiry('1230')).toBe('12/30');
    expect(formatExpiry('1')).toBe('1');
    expect(parseExpiry('12/30', now)).toEqual({ month: '12', year: '30' });
    expect(parseExpiry('12/26', now)).toEqual({ month: '12', year: '26' }); // valid through month end
    expect(parseExpiry('11/26', now)).toBeNull();
    expect(parseExpiry('13/30', now)).toBeNull();
    expect(parseExpiry('00/30', now)).toBeNull();
    expect(parseExpiry('1/3', now)).toBeNull();
  });

  it('wants a 3-digit CVV, or 4 for Amex', () => {
    expect(cvvValid('000', '4355084355084358')).toBe(true);
    expect(cvvValid('0000', '4355084355084358')).toBe(false);
    expect(cvvValid('1234', '378282246310005')).toBe(true);
    expect(cvvValid('12a', '4355084355084358')).toBe(false);
  });

  it('checks the cardholder name', () => {
    expect(ownerValid('Ayşe Yılmaz')).toBe(true);
    expect(ownerValid('A')).toBe(false);
    expect(ownerValid('John 123')).toBe(false);
  });
});
