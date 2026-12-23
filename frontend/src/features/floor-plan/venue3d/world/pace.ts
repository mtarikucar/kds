import { FrameMeter, Governor, qualitiesFor, type Quality } from '../frameMeter';

/** What this device turned out to manage; the next view starts there. */
let governor: Governor | null = null;
let measured = false;

/** Directions of light to give the graphics chip next, when the last `share` took it `ms`: one more while it is quick, half as many when it is late. */
export const shareAfter = (share: number, ms: number) =>
  ms < 22 ? Math.min(12, share + 1) : ms > 34 ? Math.max(1, Math.floor(share / 2)) : share;

/** Watches how long frames take: a simpler picture when they are not quick enough. */
export class Pace {
  private meter: FrameMeter | null = null;
  private nextCheck = 0;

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
  /** Is it known what the device can do? Until then nothing extra is asked of it. */
  get measured() {
    return measured;
  }
  /** Every frame counts just now, also those in which nothing moves. */
  get watching() {
    return !!this.meter;
  }
  /** What came before says nothing about the device: it rested, or something covered the view. */
  pause() {
    this.meter = null;
  }

  /** After each frame; `busy`: light was worked out in it, so it says nothing about the picture. */
  tick(now: number, busy: boolean): 'change' | 'give-up' | null {
    if (busy && measured) {
      this.meter = null;
      return null;
    }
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
