import { FrameMeter, Governor, qualitiesFor, type Quality } from '../frameMeter';

/** What this device turned out to manage; the next view starts there. */
let governor: Governor | null = null;
let measured = false;

/**
 * Watches how long frames take: more light work while they are quick, a
 * simpler picture when they are not.
 */
export class Pace {
  private meter: FrameMeter | null = null;
  private nextCheck = 0;
  private since = 0;
  private looks = 3;

  constructor() {
    governor ??= new Governor(qualitiesFor(window.devicePixelRatio || 1));
  }

  get quality(): Quality {
    return governor!.quality;
  }
  /** Picture points per CSS pixel. */
  get sharpness() {
    return Math.min(window.devicePixelRatio || 1, this.quality.dpr);
  }
  /** Is it known what the device can do? */
  get measured() {
    return measured;
  }
  /** Every frame counts just now, also those in which nothing moves. */
  get watching() {
    return !!this.meter;
  }
  /** Directions of light to work out in the next frame; nothing extra before the device was measured. */
  get light() {
    return measured ? this.looks : 0;
  }

  /** What came before says nothing about the device: it rested, or something covered the view. */
  pause() {
    this.meter = null;
  }

  /** After each frame; `busy`: light was worked out in it. */
  tick(now: number, busy: boolean): 'change' | 'give-up' | null {
    if (busy && measured) {
      this.meter = null;
      const ms = this.since ? now - this.since : 16;
      this.since = now;
      this.looks = ms < 22 ? Math.min(12, this.looks + 1) : ms > 34 ? Math.max(1, Math.floor(this.looks / 2)) : this.looks;
      return null;
    }
    this.since = 0;
    if (!this.meter) {
      if (now < this.nextCheck) return null;
      this.meter = new FrameMeter();
    }
    const ms = this.meter.tick(now, document.hidden);
    if (ms === null) return null;
    this.meter = null;
    const verdict = governor!.judge(ms);
    measured = verdict !== 'change';
    this.nextCheck = measured ? now + 15_000 : now;
    return verdict === 'keep' ? null : verdict;
  }
}
