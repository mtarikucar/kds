import { beforeEach, describe, expect, it } from 'vitest';
import type { Branch } from '../branches/branchesApi';
import { canFly, resetEntry, takeEntry } from './arrivalStore';
import { placeOf } from './useVenuePlace';

const branch = (o: Partial<Branch>) => ({ id: 'a', name: 'Main', isHeadquarters: false, latitude: null, longitude: null, ...o }) as Branch;
const restaurant = { name: 'Lokanta', latitude: 39.9, longitude: 32.8 };

describe('placeOf', () => {
  it('uses the branch location first', () => {
    const hq = branch({ isHeadquarters: true, latitude: 41, longitude: 29 });
    expect(placeOf(hq, [hq, branch({ id: 'b' })], restaurant)).toEqual({ name: 'Main', lat: 41, lng: 29 });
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
    expect(placeOf(only, [only], restaurant)?.name).toBe('Lokanta');
  });
});

describe('when to fly', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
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
});
