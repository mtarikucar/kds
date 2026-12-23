import { describe, expect, it } from 'vitest';
import {
  COMES_UP, TWIST, ahead, cross, dive, hover, lookout, orbit, risenAfter, roomAt, sinksAt, startOf, stillTo, type Shot,
} from './path';

const wide = { radius: 600, aspect: 16 / 9, from: 0 };
const venue: Shot = { at: [3, 1, -2], around: Math.PI / 4, up: 0.5, high: 14, lens: 0.1, x: 40, y: -25 };
const steps = Array.from({ length: 401 }, (_, i) => i / 400);

function expectSame(a: Shot, b: Shot) {
  a.at.forEach((v, i) => expect(v).toBeCloseTo(b.at[i], 6));
  for (const k of ['around', 'up', 'high', 'lens', 'x', 'y'] as const) expect(a[k], k).toBeCloseTo(b[k], 6);
}

describe('the way down', () => {
  const from = orbit({ ...wide, from: startOf(venue.around) }, 6);
  const to = { ...venue, around: ahead(from.around, venue.around, TWIST) };

  it('begins where the camera is and ends exactly where the camera of the venue stands', () => {
    expectSame(dive(from, to, 0.1, 0), from);
    expectSame(dive(from, to, 0.1, 1), to);
    expect(Math.cos(to.around)).toBeCloseTo(Math.cos(venue.around), 9);
  });

  it('only ever comes closer, without a jump', () => {
    const way = steps.map((s) => dive(from, to, 0.1, s));
    way.slice(1).forEach((shot, i) => {
      expect(shot.high).toBeLessThanOrEqual(way[i].high + 1e-9);
      expect(Math.abs(shot.around - way[i].around)).toBeLessThan(0.02);
      expect(Math.abs(shot.up - way[i].up)).toBeLessThan(0.02);
      expect(shot.up).toBeLessThan(Math.PI / 2);
    });
  });

  it('makes room for the venue before it comes up, and clears the picture before it stands still', () => {
    const rooms = steps.map((s) => roomAt(stillTo(dive(from, to, 0.1, s), to), to.high));
    expect(rooms[0]).toBeNull();
    const last = rooms[rooms.length - 1]!;
    expect(last.open).toBe(1);
    // Nothing of the town is left in the picture: it is as wide as four times its height at most.
    expect(last.sunk).toBeGreaterThan(to.high * 4);
    expect(last.gone).toBeGreaterThan(to.high * 3);
    // Never does a house stand on ground that has gone.
    for (const r of rooms) if (r) expect(r.sunk).toBeGreaterThanOrEqual(r.gone);
    // Its own house has gone down halfway at least when the venue comes up.
    expect(roomAt(COMES_UP, to.high)!.open).toBeGreaterThan(0.5);
  });
});

describe('above a town', () => {
  it('shows most of the disc, on a phone as well', () => {
    for (const aspect of [16 / 9, 4 / 3, 390 / 844]) {
      const { high } = orbit({ ...wide, aspect }, 8);
      expect(high * aspect, `${aspect}`).toBeGreaterThanOrEqual(1.5 * wide.radius - 1e-6);
      expect(high).toBeGreaterThan(wide.radius);
    }
  });

  it('slows down while it waits, and never goes round for ever', () => {
    const turned = (t: number) => orbit(wide, t).around;
    expect(turned(2) - turned(1)).toBeGreaterThan(turned(21) - turned(20));
    expect(turned(1000)).toBeLessThan(Math.PI);
  });

  it('goes over to the next one from where it is to where it should be', () => {
    const a = orbit(wide, 7);
    const b = { ...hover({ ...wide, radius: 500, from: 2 }), at: [1800, 30, -400] as Shot['at'] };
    expectSame(cross(a, b, 0.2, 0), a);
    expectSame(cross(a, b, 0.2, 1), b);
    expect(cross(a, b, 0.2, 0.5).high).toBeGreaterThan(Math.max(a.high, b.high));
  });

  it('turns so that the other town comes into sight, but not too far', () => {
    for (const heading of [-3, -1.5, 0, 0.4, 1.9, 3.1]) {
      const turn = Math.abs(lookout(0.7, heading) - 0.7);
      expect(turn).toBeGreaterThan(0.6);
      expect(turn).toBeLessThan(1.8);
    }
  });
});

describe('the venue', () => {
  it('comes up out of the ground and stands', () => {
    expect(risenAfter(0)).toBe(0);
    expect(risenAfter(2)).toBeCloseTo(1, 3);
    expect(Math.max(...steps.map((s) => risenAfter(s * 2)))).toBeLessThan(1.15);
  });

  it('is gone before the town closes over it', () => {
    expect(sinksAt(0)).toBe(1);
    expect(sinksAt(COMES_UP + 0.2)).toBe(0);
  });
});
