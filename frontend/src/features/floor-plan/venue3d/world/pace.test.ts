import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pace as PaceOf } from './pace';

/** What a device can do is remembered by the module: a fresh one for each test. */
let Pace: typeof PaceOf;
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('devicePixelRatio', 2);
  ({ Pace } = await import('./pace'));
});

/** Runs frames of `ms` until there is something to say, at most `n`. */
function run(pace: PaceOf, ms: number, n = 200, busy = false) {
  for (let i = 0; i < n; i++) {
    clock += ms;
    const verdict = pace.tick(clock, busy);
    if (verdict) return verdict;
  }
  return null;
}
let clock = 0;

describe('Pace', () => {
  it('keeps the sharp picture on a quick device and then works light out faster and faster', () => {
    const pace = new Pace();
    expect([pace.sharpness, pace.measured, pace.light]).toEqual([2, false, 0]);
    expect(run(pace, 16)).toBeNull();
    expect([pace.sharpness, pace.measured]).toEqual([2, true]);
    const first = pace.light;
    run(pace, 16, 30, true);
    expect(pace.light).toBeGreaterThan(first);
    run(pace, 60, 10, true);
    expect(pace.light).toBe(1);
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
