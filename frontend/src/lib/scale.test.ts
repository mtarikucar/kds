import { describe, expect, it } from 'vitest';
import { parseScaleLine } from './scale';

describe('parseScaleLine', () => {
  it('reads common scale formats', () => {
    expect(parseScaleLine('ST,GS,+  0.450kg')).toBe(450);
    expect(parseScaleLine('  450 g')).toBe(450);
    expect(parseScaleLine('1,250 kg')).toBe(1250);
    expect(parseScaleLine('0.075')).toBe(75);
    expect(parseScaleLine('820')).toBe(820);
  });
  it('ignores empty or zero readings', () => {
    expect(parseScaleLine('ST,GS,+  0.000kg')).toBeNull();
    expect(parseScaleLine('US,NT')).toBeNull();
  });
});
