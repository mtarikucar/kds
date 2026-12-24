import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import type { Branch } from '../branches/branchesApi';
import { canFly, entryLeft, resetEntry, restFromFlying, takeEntry, useArrivalStore } from './arrivalStore';
import { placeOf, useLandOnEntry } from './useVenuePlace';

const drawnBy = vi.hoisted(() => ({ now: 'chip' }));
vi.mock('../floor-plan/venue3d/graphics', () => ({ graphics: () => drawnBy.now }));
/** What the server has answered so far. */
const told = vi.hoisted(() => ({ branches: undefined as unknown, restaurant: undefined as unknown }));
vi.mock('../branches/branchesApi', () => ({ useListBranches: () => ({ data: told.branches }) }));
vi.mock('../../hooks/useCurrency', () => ({ useGetTenantSettings: () => ({ data: told.restaurant, isError: false }) }));

const branch = (o: Partial<Branch>) => ({ id: 'a', name: 'Main', isHeadquarters: false, latitude: null, longitude: null, ...o }) as Branch;
const restaurant = { name: 'Lokanta', latitude: 39.9, longitude: 32.8 };

describe('placeOf', () => {
  it('uses the branch location first', () => {
    const hq = branch({ name: 'Moda', isHeadquarters: true, latitude: 41, longitude: 29 });
    expect(placeOf(hq, [hq, branch({ id: 'b' })], restaurant)).toEqual({ name: 'Moda', of: 'Lokanta', lat: 41, lng: 29 });
  });

  it('falls back to the restaurant only for the main branch', () => {
    const hq = branch({ isHeadquarters: true });
    const other = branch({ id: 'b', name: 'Moda' });
    expect(placeOf(hq, [hq, other], restaurant)).toMatchObject({ lat: 39.9, lng: 32.8 });
    // Landing at another branch's address would be worse than no landing.
    expect(placeOf(other, [hq, other], restaurant)).toBeNull();
  });

  it('calls a lone branch, and one that nobody has named yet, by the name of the restaurant', () => {
    const lone = branch({ name: 'Moda' });
    expect(placeOf(lone, [lone], restaurant)).toEqual({ name: 'Lokanta', lat: 39.9, lng: 32.8 });
    const hq = branch({ isHeadquarters: true });
    expect(placeOf(hq, [hq, branch({ id: 'b', name: 'Moda' })], restaurant)).toEqual({ name: 'Lokanta', lat: 39.9, lng: 32.8 });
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

  it('lands again the next day in a tab that stays signed in, and not in the middle of a night of work', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 9) });
    expect(takeEntry()).toBe(true);
    vi.setSystemTime(new Date(2026, 11, 25, 2));
    expect(entryLeft()).toBe(false);
    vi.setSystemTime(new Date(2026, 11, 25, 9));
    expect(takeEntry()).toBe(true);
    expect(takeEntry()).toBe(false);
  });

  it('flies for whoever asks for it, unless the device cannot', () => {
    localStorage.setItem('dashboard.venueView', '2d');
    restFromFlying();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') }));
    expect(canFly()).toBe(false);
    expect(canFly(true)).toBe(true);
    drawnBy.now = 'software';
    expect(canFly(true)).toBe(false);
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

describe('useLandOnEntry', () => {
  const answers = (o: Partial<Branch> = {}) => {
    told.branches = [branch(o)];
    told.restaurant = { name: 'Lokanta' };
  };
  const flight = () => useArrivalStore.getState().flight;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    sessionStorage.clear();
    drawnBy.now = 'chip';
    told.branches = told.restaurant = undefined;
    useArrivalStore.getState().end();
    useBranchScopeStore.setState({ branchId: 'a' });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for the place, and lands there once', () => {
    const { result, rerender, unmount } = renderHook(() => useLandOnEntry(true));
    expect(result.current).toBe(true);
    // A phone that has just signed in.
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current).toBe(true);
    answers({ latitude: 41, longitude: 29 });
    rerender();
    expect(result.current).toBe(false);
    expect(flight()).toEqual({ from: null, to: { name: 'Lokanta', lat: 41, lng: 29 } });

    unmount();
    useArrivalStore.getState().end();
    renderHook(() => useLandOnEntry(true));
    expect(flight()).toBeNull();
  });

  it('keeps the landing for later as long as the restaurant is not on the map', () => {
    answers();
    const { result } = renderHook(() => useLandOnEntry(true));
    expect(result.current).toBe(false);
    expect(flight()).toBeNull();
    expect(entryLeft()).toBe(true);
  });

  it('opens the dashboard without an answer, and keeps the landing', () => {
    const { result } = renderHook(() => useLandOnEntry(true));
    act(() => vi.advanceTimersByTime(4100));
    expect(result.current).toBe(false);
    expect(flight()).toBeNull();
    expect(entryLeft()).toBe(true);
  });

  it('never keeps waiters waiting, who are not told where the branches are', () => {
    const { result } = renderHook(() => useLandOnEntry(false));
    expect(result.current).toBe(false);
  });
});
