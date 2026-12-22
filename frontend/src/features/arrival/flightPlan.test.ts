import { describe, expect, it } from 'vitest';
import { landing, metresBetween, planFlight, zoomToSee } from './flightPlan';

const kizilay = { name: 'Kızılay', lat: 39.92077, lng: 32.85411 };
const kadikoy = { name: 'Kadıköy', lat: 40.98985, lng: 29.02535 };
const nextDoor = { name: 'Yan sokak', lat: 39.9215, lng: 32.8549 };

describe('planFlight', () => {
  it('signing in: dives onto the venue without ever climbing', () => {
    const shots = planFlight({ from: null, to: kizilay });
    expect(shots.every((s) => s.center[0] === kizilay.lng && s.center[1] === kizilay.lat)).toBe(true);
    const zooms = shots.map((s) => s.zoom);
    expect(zooms).toEqual([...zooms].sort((a, b) => a - b));
    expect(shots[shots.length - 1]).toEqual(landing(kizilay));
  });

  it('changing branch: straight up, across at the top, down on the other one', () => {
    const shots = planFlight({ from: kizilay, to: kadikoy });
    const crossing = shots.findIndex((s) => s.center[0] === kadikoy.lng);
    expect(shots.slice(0, crossing).every((s) => s.center[0] === kizilay.lng)).toBe(true);
    expect(shots[crossing].zoom).toBe(Math.min(...shots.map((s) => s.zoom)));
    expect(shots[crossing].zoom).toBe(shots[crossing - 1].zoom);
    expect(shots[shots.length - 1].center).toEqual([kadikoy.lng, kadikoy.lat]);
  });

  it('climbs only as high as the distance needs', () => {
    const top = (to: typeof kizilay) => Math.min(...planFlight({ from: kizilay, to }).map((s) => s.zoom));
    expect(top(nextDoor)).toBeGreaterThan(top(kadikoy) + 4);
  });
});

it('measures the distance between two cities', () => {
  expect(metresBetween(kizilay, kadikoy) / 1000).toBeCloseTo(346, -1);
  expect(zoomToSee(0, 40)).toBe(13.5);
  expect(zoomToSee(20_000_000, 40)).toBe(4.5);
});
