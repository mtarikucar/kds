import { describe, it, expect } from 'vitest';
import { formatTime, readablePhone } from './utils';

describe('formatTime (24h)', () => {
  it('renders 14:30 as "14:30"', () => {
    expect(formatTime('14:30')).toBe('14:30');
  });

  it('zero-pads a single-digit hour: 9:00 -> "09:00"', () => {
    expect(formatTime('9:00')).toBe('09:00');
    expect(formatTime('09:00')).toBe('09:00');
  });

  it('renders midnight as "00:00" (not 12h AM)', () => {
    expect(formatTime('00:00')).toBe('00:00');
  });

  it('renders 23:30 as "23:30"', () => {
    expect(formatTime('23:30')).toBe('23:30');
  });

  it('returns malformed input unchanged (no NaN:undefined)', () => {
    expect(formatTime('xxx')).toBe('xxx');
    expect(formatTime('25:00')).toBe('25:00');
    expect(formatTime('12:99')).toBe('12:99');
  });

  it('returns empty for null/undefined/empty', () => {
    expect(formatTime(null)).toBe('');
    expect(formatTime(undefined)).toBe('');
    expect(formatTime('')).toBe('');
  });
});

describe('readablePhone', () => {
  it('spaces a number out and leaves what it cannot read alone', () => {
    expect(readablePhone('+905321112233')).toBe('+90 532 111 22 33');
    expect(readablePhone('dahili 4')).toBe('dahili 4');
  });
});
