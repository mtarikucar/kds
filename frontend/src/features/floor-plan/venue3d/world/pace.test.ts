import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shareAfter, type Pace as PaceOf } from './pace';

/** What a device can do is remembered by the module: a fresh one for each test. */
let Pace: typeof PaceOf;
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('devicePixelRatio', 2);
  ({ Pace } = await import('./pace'));
});

/** Runs frames of `ms` until there is something to say, at most `n`. */
function run(pace: PaceOf, ms: number, n = 200, busy = false, street = false) {
  for (let i = 0; i < n; i++) {
    clock += ms;
    const verdict = pace.tick(clock, busy, street);
    if (verdict) return verdict;
  }
  return null;
}
let clock = 0;

describe('Pace', () => {
  it('keeps the sharp picture on a quick device, also when light is worked out slowly', () => {
    const pace = new Pace();
    expect([pace.sharpness, pace.measured]).toEqual([2, false]);
    expect(run(pace, 16)).toBeNull();
    expect([pace.sharpness, pace.measured]).toEqual([2, true]);
    run(pace, 60, 300, true);
    expect(run(pace, 16)).toBeNull();
    expect(pace.sharpness).toBe(2);
  });

  it('gives the chip more light work while it is quick, less when it is late, and never none', () => {
    const shares = (ms: number, from: number, n: number) => Array.from({ length: n }, () => (from = shareAfter(from, ms)));
    expect(shares(16, 4, 10)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 12, 12]);
    // A screen of 90 pictures a second, every second one drawn.
    expect(shares(22.3, 4, 2)).toEqual([5, 6]);
    expect(shares(33, 7, 2)).toEqual([7, 7]);
    expect(shares(80, 12, 5)).toEqual([6, 3, 1, 1, 1]);
  });

  it('gives sharpness up before anything else, and the next view starts there', () => {
    const pace = new Pace();
    expect(run(pace, 32)).toBe('change');
    expect(pace.sharpness).toBe(1.5);
    expect(pace.quality.rich).toBe(true);
    expect(new Pace().sharpness).toBe(1.5);
  });

  it('says so when the device cannot draw 3D at all', () => {
    const pace = new Pace();
    expect(run(pace, 400)).toBe('change');
    expect(pace.quality).toMatchObject({ dpr: 0.7, rich: false });
    expect(run(pace, 400)).toBe('give-up');
  });

  it('knows how the venue alone gets on, and whether something had to be given up for that', () => {
    const pace = new Pace();
    expect(pace.usual).toBe(Infinity);
    run(pace, 16);
    expect([pace.usual, pace.full]).toEqual([16, true]);
    run(pace, 30, 2000);
    expect(pace.full).toBe(false);
  });

  it('takes the street away before anything else, and only when frames are late twice in a row', () => {
    const pace = new Pace();
    run(pace, 16);
    // Checked as soon as it is there: a hiccup, then all is well again.
    expect(run(pace, 33, 29, false, true)).toBeNull();
    expect(run(pace, 16, 200, false, true)).toBeNull();
    expect(run(pace, 33, 3000, false, true)).toBe('no-street');
    expect([pace.sharpness, pace.full, pace.usual]).toEqual([2, true, 16]);
    // Without it the picture alone is judged again, at once.
    expect(run(pace, 32, 40)).toBe('change');
  });

  it('does not blame the device for a pause', () => {
    const pace = new Pace();
    run(pace, 16, 10);
    expect(pace.watching).toBe(true);
    pace.pause();
    clock += 60_000;
    expect(run(pace, 16)).toBeNull();
    expect(pace.sharpness).toBe(2);
  });
});
