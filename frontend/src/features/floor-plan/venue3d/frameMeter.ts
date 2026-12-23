/** What to draw with: sharpness, and whether the extras are worth their price. */
export interface Quality {
  /** Picture points per CSS pixel, at most. */
  dpr: number;
  /** Fine light, good clothes. */
  rich: boolean;
}

const STEPS: Quality[] = [
  { dpr: 2, rich: true },
  { dpr: 1.5, rich: true },
  { dpr: 1, rich: true },
  { dpr: 1, rich: false },
  { dpr: 0.7, rich: false },
];
/** Best first; the last one is for devices that can barely draw 3D. `device`: picture points per CSS pixel it has. */
export function qualitiesFor(device: number): Quality[] {
  const seen = STEPS.map((q) => ({ ...q, dpr: Math.min(q.dpr, device) }));
  return seen.filter((q, i) => !i || q.dpr !== seen[i - 1].dpr || q.rich !== seen[i - 1].rich);
}

/** Slower than this (40 frames a second) and the picture gets a little less sharp. */
export const SMOOTH_MS = 25;
/** No frame is missing: at most this long lies between two, also where every second one of a quicker screen is drawn. */
export const ON_TIME_MS = 23;
/** Slower than this with everything given up, and 3D is no use on the device. */
export const GIVE_UP_MS = 100;

const WARM_UP = 4;
const SAMPLES = 24;
const ENOUGH = 5;
const MAX_MS = 2500;

/** Collects the time between consecutive frames; `tick` returns the median once it is sure. */
export class FrameMeter {
  /** Four out of five frames took no longer than this; known once `tick` is sure. */
  most = 0;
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
    this.most = sorted[Math.floor(sorted.length * 0.8)];
    return sorted[Math.floor(sorted.length / 2)];
  }
}

export type Verdict = 'keep' | 'change' | 'give-up';

/**
 * Finds the best picture a device can keep moving: steps down until it runs
 * smoothly. When not even the last step helps, the picture was not what held
 * it back (a tablet that saves power draws 30 frames whatever one does), and
 * the sharp one comes back.
 */
export class Governor {
  step = 0;
  private start: { step: number; ms: number } | null = null;
  private settled = false;

  constructor(private steps: Quality[]) {}

  get quality(): Quality {
    return this.steps[this.step];
  }

  judge(ms: number): Verdict {
    if (ms <= SMOOTH_MS || (this.settled && ms <= 2 * SMOOTH_MS)) {
      this.start = null;
      return 'keep';
    }
    const last = this.steps.length - 1;
    if (this.step < last) {
      this.start ??= { step: this.step, ms };
      // Hopelessly slow: no need to try every step on the way.
      this.step = ms > GIVE_UP_MS ? last : this.step + 1;
      return 'change';
    }
    this.settled = true;
    const { start } = this;
    this.start = null;
    if (start && start.ms <= 2 * SMOOTH_MS && ms > start.ms * 0.85) {
      this.step = start.step;
      return 'change';
    }
    return ms > GIVE_UP_MS ? 'give-up' : 'keep';
  }
}
