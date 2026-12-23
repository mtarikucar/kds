import { describe, expect, it } from 'vitest';
import { FrameMeter, Governor, qualitiesFor, type Quality } from './frameMeter';

/** Feeds frames of the given lengths and returns the verdict and frames used. */
function run(frames: (i: number) => number, hidden: (i: number) => boolean = () => false) {
  const meter = new FrameMeter();
  let now = 0;
  for (let i = 0; i < 500; i++) {
    now += frames(i);
    const ms = meter.tick(now, hidden(i));
    if (ms !== null) return { ms, frames: i + 1, most: meter.most };
  }
  throw new Error('never decided');
}

describe('FrameMeter', () => {
  it('reads a smooth device as smooth, whatever the first frames cost', () => {
    expect(run((i) => (i < 5 ? 900 : 16)).ms).toBe(16);
  });

  it('is not fooled by a few hiccups', () => {
    expect(run((i) => (i % 5 === 0 ? 400 : 16)).ms).toBe(16);
  });

  it('knows whether more than a fifth of the frames are late, though most are not', () => {
    expect(run((i) => (i % 6 === 0 ? 33 : 16))).toMatchObject({ ms: 16, most: 16 });
    expect(run((i) => (i % 3 === 0 ? 33 : 16))).toMatchObject({ ms: 16, most: 33 });
  });

  it('decides early on a crawling device instead of torturing it', () => {
    const r = run(() => 600);
    expect(r.ms).toBe(600);
    expect(r.frames).toBeLessThanOrEqual(10);
  });

  it('does not count the time a tab spent in the background', () => {
    const away = (i: number) => i >= 8 && i < 12;
    expect(run((i) => (away(i) || i === 12 ? 60_000 : 16), away).ms).toBe(16);
  });
});

describe('qualitiesFor', () => {
  it('never offers more points than the screen has, nor the same picture twice', () => {
    expect(qualitiesFor(3).map((q) => q.dpr)).toEqual([2, 1.5, 1, 1, 0.7]);
    const plain = qualitiesFor(1);
    expect(plain).toEqual([{ dpr: 1, rich: true }, { dpr: 1, rich: false }, { dpr: 0.7, rich: false }]);
  });
});

describe('Governor', () => {
  /** A device on which a frame takes as long as `cost` says. */
  const settle = (cost: (q: Quality) => number) => {
    const governor = new Governor(qualitiesFor(2));
    for (let i = 0; i < 12; i++) {
      if (governor.judge(cost(governor.quality)) === 'give-up') return { governor, gaveUp: true };
    }
    return { governor, gaveUp: false };
  };

  it('leaves the best picture alone while it moves smoothly', () => {
    expect(settle(() => 16).governor.quality).toEqual({ dpr: 2, rich: true });
  });

  it('takes away just enough points to run smoothly', () => {
    // Paid by the point: 12 ms for a screen of one point per pixel.
    const { governor, gaveUp } = settle((q) => 12 * q.dpr ** 2);
    expect(governor.quality).toEqual({ dpr: 1, rich: true });
    expect(gaveUp).toBe(false);
  });

  it('goes back to the sharp picture when the plain one is no faster', () => {
    // A tablet that saves power shows 30 frames a second whatever is drawn.
    const { governor, gaveUp } = settle(() => 33);
    expect(governor.quality).toEqual({ dpr: 2, rich: true });
    expect(gaveUp).toBe(false);
  });

  it('keeps the plainest picture on a weak device, and gives up on one that crawls', () => {
    const weak = settle((q) => (q.rich ? 90 : 60));
    expect(weak.governor.quality.rich).toBe(false);
    expect(weak.gaveUp).toBe(false);
    expect(settle(() => 400).gaveUp).toBe(true);
  });

  it('drops straight to the plainest picture when the first one crawls', () => {
    const governor = new Governor(qualitiesFor(2));
    governor.judge(300);
    expect(governor.quality).toEqual({ dpr: 0.7, rich: false });
  });
});
