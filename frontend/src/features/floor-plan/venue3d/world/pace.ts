import { FrameMeter, Governor, ON_TIME_MS, qualitiesFor, type Quality } from '../frameMeter';

/** What this device turned out to manage; the next view starts there. */
let governor: Governor | null = null;
let measured = false;
/** Four out of five frames of the venue alone took no longer than this. */
let usual = Infinity;

/** This often it is checked whether the device still manages. */
const CHECK_MS = 15_000;

/** Directions of light to give the graphics chip next, when the last `share` took it `ms`: one more while it is quick, half as many when it is late. */
export const shareAfter = (share: number, ms: number) =>
  ms < ON_TIME_MS ? Math.min(12, share + 1) : ms > 34 ? Math.max(1, Math.floor(share / 2)) : share;

/** Watches how long frames take: a simpler picture when they are not quick enough. */
export class Pace {
  private meter: FrameMeter | null = null;
  private nextCheck = 0;
  /** Was the street there, and how often in a row were frames late with it? */
  private street = false;
  private late = 0;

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
  /** Milliseconds four out of five frames of the venue alone keep within. */
  get usual() {
    return usual;
  }
  /** The venue is shown at its best: nothing had to be given up. */
  get full() {
    return governor!.step === 0;
  }
  /** Every frame counts just now, also those in which nothing moves. */
  get watching() {
    return !!this.meter;
  }
  /** What came before says nothing about the device: it rested, or something covered the view. */
  pause() {
    this.meter = null;
  }

  /**
   * After each frame; `busy`: light was worked out in it, so it says nothing
   * about the picture. With the `street` there it has to go first when frames
   * are late: nothing else is given up for it.
   */
  tick(now: number, busy: boolean, street = false): 'change' | 'give-up' | 'no-street' | null {
    if (street !== this.street) {
      this.street = street;
      this.late = 0;
      this.meter = null;
      this.nextCheck = now;
    }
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
    const { most } = this.meter;
    this.meter = null;
    if (street) {
      // Once may be a coincidence; then it is checked again right away.
      this.late = most > ON_TIME_MS ? this.late + 1 : 0;
      this.nextCheck = this.late === 1 ? now : now + CHECK_MS;
      return this.late > 1 ? 'no-street' : null;
    }
    usual = most;
    const verdict = governor!.judge(ms);
    measured = verdict !== 'change';
    this.nextCheck = measured ? now + CHECK_MS : now;
    return verdict === 'keep' ? null : verdict;
  }
}
