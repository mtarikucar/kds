import { describe, expect, it } from 'vitest';
import { FrameMeter, judge } from './frameMeter';

/** Feeds frames of the given lengths and returns the verdict and frames used. */
function run(frames: (i: number) => number, hidden: (i: number) => boolean = () => false) {
  const meter = new FrameMeter();
  let now = 0;
  for (let i = 0; i < 500; i++) {
    now += frames(i);
    const ms = meter.tick(now, hidden(i));
    if (ms !== null) return { ms, frames: i + 1 };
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

describe('judge', () => {
  it('first drops the extras, then 3D itself', () => {
    expect(judge('full', 16)).toBe('keep');
    expect(judge('full', 300)).toBe('lighten');
    expect(judge('light', 60)).toBe('keep');
    expect(judge('light', 300)).toBe('give-up');
  });
});
