import { ON_TIME_MS } from './frameMeter';

/**
 * Whether a device gets the street around the venue. The street is company for
 * the picture and nothing else, so it is the last thing to come and the first
 * to go: it comes where the venue alone leaves enough time to spare, and goes
 * as soon as frames are late, the battery is nearly empty or the device has
 * its hands full with something else.
 */

/** What the device says about itself just now. */
export interface Hints {
  /** The processor draws, there is no graphics chip. */
  software: boolean;
  /** Gigabytes of memory, where the browser tells. */
  memory?: number;
  /** The battery is nearly empty and nobody charges it. */
  empty: boolean;
  /** For a while now it has had more to do than it manages. */
  strained: boolean;
}

/** How the device gets on with the venue alone. */
export interface Run {
  /** Four out of five frames took no longer than this. */
  ms: number;
  /** It shows the venue at its best, nothing had to be given up. */
  full: boolean;
  /** Directions of light the chip works out in a sixtieth of a second; one of them costs it about as much as one picture. */
  looks: number;
  /** What the page itself has to do for one frame, milliseconds. */
  work: number;
}

/** What is remembered from one visit to the next: how often it was too much in a row, and until when nobody tries again. */
export interface Past {
  fails: number;
  until: number;
}

const LEAST_MEMORY = 4;
const LEAST_LOOKS = 2.5;
const MOST_WORK_MS = 8;

const MINUTE = 60_000;
/** After the first, the second and every further time it was too much. */
const PAUSES = [3 * MINUTE, 15 * MINUTE, 3 * 24 * 60 * MINUTE];
/** Once it has gone well for this long, earlier times no longer count. */
const PROVEN = 10 * MINUTE;

export class StreetRule {
  /** Since when there may be one; null while there may not. */
  private since: number | null = null;

  constructor(private past: Past, private remember: (past: Past) => void) {}

  /** May there be a street at `now`? `run` is null until it is known. */
  may(now: number, { software, memory = LEAST_MEMORY, empty, strained }: Hints, run: Run | null): boolean {
    if (this.since !== null) {
      if (strained) this.fail(now);
      if (empty) this.since = null;
    } else if (!software && memory >= LEAST_MEMORY && !empty && !strained && now >= this.past.until && run && this.spare(run)) {
      this.since = now;
    }
    return this.since !== null;
  }

  private spare({ ms, full, looks, work }: Run) {
    return full && ms <= ON_TIME_MS && looks >= LEAST_LOOKS && work <= MOST_WORK_MS;
  }

  /** It is too much for the device after all. `badly`: so much that the whole view broke down. */
  fail(now: number, badly = false) {
    if (this.since === null) return;
    const before = now - this.since > PROVEN ? 0 : this.past.fails;
    const fails = badly ? PAUSES.length : Math.min(before + 1, PAUSES.length);
    this.since = null;
    this.past = { fails, until: now + PAUSES[fails - 1] };
    this.remember(this.past);
  }
}

const KEY = 'dashboard.venueStreet';

/** The rule for this device, with what it remembers from earlier visits. */
export function streetRule(): StreetRule {
  let past: Past = { fails: 0, until: 0 };
  try {
    const { fails, until } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Past>;
    // Somebody may have set the clock back since: no pause is longer than the longest.
    if (fails! > 0 && until! > 0) past = { fails: fails!, until: Math.min(until!, Date.now() + PAUSES[PAUSES.length - 1]) };
  } catch {
    // Private mode, or something else wrote there: it starts afresh.
  }
  return new StreetRule(past, (p) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(p));
    } catch {
      // Then it is forgotten with the page.
    }
  });
}
