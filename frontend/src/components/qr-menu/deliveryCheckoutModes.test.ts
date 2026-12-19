import { describe, expect, it } from 'vitest';
import {
  deliveryFeeFor,
  distanceKm,
  isPickupInfoComplete,
} from './deliveryCheckoutUtils';

describe('online pickup / delivery helpers', () => {
  it('pickup needs only a name and a phone', () => {
    expect(isPickupInfoComplete({ name: 'Ali', phone: '0555 111 22 33', address: '' })).toBe(true);
    expect(isPickupInfoComplete({ name: 'A', phone: '0555 111 22 33', address: '' })).toBe(false);
    expect(isPickupInfoComplete({ name: 'Ali', phone: '123', address: '' })).toBe(false);
  });

  it('charges the fee below the free threshold only', () => {
    expect(deliveryFeeFor(100, 30, 300)).toBe(30);
    expect(deliveryFeeFor(300, 30, 300)).toBe(0);
    expect(deliveryFeeFor(1000, 30, 0)).toBe(30);
    expect(deliveryFeeFor(100, 0, 0)).toBe(0);
  });

  it('measures distance like the server (haversine)', () => {
    const d = distanceKm({ latitude: 39.9, longitude: 32.8 }, { latitude: 40.0, longitude: 32.8 });
    expect(d).toBeGreaterThan(11);
    expect(d).toBeLessThan(11.2);
  });
});
