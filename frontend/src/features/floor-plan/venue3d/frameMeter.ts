export type Quality = 'full' | 'light';

/** Slower than this (20 frames a second) and shadows and sharpness go. */
export const LIGHTEN_MS = 50;
/** Slower than this even without them, and 3D is no use on the device. */
export const GIVE_UP_MS = 100;

const WARM_UP = 4;
const SAMPLES = 20;
const ENOUGH = 5;
const MAX_MS = 2500;

/** Collects the time between consecutive frames; `tick` returns the median once it is sure. */
export class FrameMeter {
  private last: number | null = null;
  private seen = 0;
  private total = 0;
  private times: number[] = [];

  tick(now: number, hidden = false): number | null {
    const step = this.last === null ? null : now - this.last;
    this.last = hidden ? null : now;
    // A background tab is not drawn: its pause says nothing about the device.
    if (hidden || step === null) return null;
    // The first frames still compile shaders and upload textures.
    if (++this.seen <= WARM_UP) return null;
    this.times.push(step);
    this.total += step;
    if (this.times.length < SAMPLES && !(this.times.length >= ENOUGH && this.total > MAX_MS)) return null;
    const sorted = [...this.times].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }
}

export function judge(quality: Quality, msPerFrame: number): 'keep' | 'lighten' | 'give-up' {
  if (quality === 'full') return msPerFrame > LIGHTEN_MS ? 'lighten' : 'keep';
  return msPerFrame > GIVE_UP_MS ? 'give-up' : 'keep';
}
