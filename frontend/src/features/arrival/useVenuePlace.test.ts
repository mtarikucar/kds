import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Branch } from '../branches/branchesApi';
import { canFly, resetEntry, restFromFlying, takeEntry } from './arrivalStore';
import { placeOf } from './useVenuePlace';

const drawnBy = vi.hoisted(() => ({ now: 'chip' }));
vi.mock('../floor-plan/venue3d/graphics', () => ({ graphics: () => drawnBy.now }));

const branch = (o: Partial<Branch>) => ({ id: 'a', name: 'Main', isHeadquarters: false, latitude: null, longitude: null, ...o }) as Branch;
const restaurant = { name: 'Lokanta', latitude: 39.9, longitude: 32.8 };

describe('placeOf', () => {
  it('uses the branch location first', () => {
    const hq = branch({ isHeadquarters: true, latitude: 41, longitude: 29 });
    expect(placeOf(hq, [hq, branch({ id: 'b' })], restaurant)).toEqual({ name: 'Main', of: 'Lokanta', lat: 41, lng: 29 });
  });

  it('falls back to the restaurant only for the main branch', () => {
    const hq = branch({ isHeadquarters: true });
    const other = branch({ id: 'b', name: 'Moda' });
    expect(placeOf(hq, [hq, other], restaurant)).toMatchObject({ lat: 39.9, lng: 32.8 });
    // Landing at another branch's address would be worse than no landing.
    expect(placeOf(other, [hq, other], restaurant)).toBeNull();
  });

  it('calls a lone branch by the name of the restaurant', () => {
    const only = branch({});
    expect(placeOf(only, [only], restaurant)).toEqual({ name: 'Lokanta', lat: 39.9, lng: 32.8 });
  });
});

describe('when to fly', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    drawnBy.now = 'chip';
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'deviceMemory');
  });

  it('lands once per sign-in', () => {
    expect(takeEntry()).toBe(true);
    expect(takeEntry()).toBe(false);
    resetEntry();
    expect(takeEntry()).toBe(true);
  });

  it('stays on the ground for people who work in 2D', () => {
    expect(canFly()).toBe(true);
    localStorage.setItem('dashboard.venueView', '2d');
    expect(canFly()).toBe(false);
  });

  it('stays on the ground where a flight would only be in the way', () => {
    drawnBy.now = 'software';
    expect(canFly()).toBe(false);
    drawnBy.now = 'none';
    expect(canFly()).toBe(false);
    drawnBy.now = 'chip';
    expect(canFly()).toBe(true);

    Object.assign(navigator, { deviceMemory: 2 });
    expect(canFly()).toBe(false);
    Object.assign(navigator, { deviceMemory: 8 });
    expect(canFly()).toBe(true);

    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(canFly()).toBe(false);
    online.mockRestore();
    expect(canFly()).toBe(true);
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') }));
    expect(canFly()).toBe(false);
  });

  it('leaves a device alone for three days that could not keep up', () => {
    vi.useFakeTimers();
    restFromFlying();
    expect(canFly()).toBe(false);
    vi.advanceTimersByTime(2.9 * 24 * 3600_000);
    expect(canFly()).toBe(false);
    vi.advanceTimersByTime(0.2 * 24 * 3600_000);
    expect(canFly()).toBe(true);
    // Somebody has set the clock back by a year since.
    localStorage.setItem('arrival.tired', String(Date.now() + 365 * 24 * 3600_000));
    expect(canFly()).toBe(true);
  });
});
