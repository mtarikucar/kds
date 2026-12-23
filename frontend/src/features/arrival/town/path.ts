/**
 * The way of the camera: low and wide around the disc of a town, then in one go
 * down to the venue in the middle of it, until it stands exactly where the
 * camera of the venue stands. To another branch it goes up the same way it
 * comes down, and over to the next disc. Pure maths: everything here is a
 * function of time.
 */

export type Vec = [x: number, y: number, z: number];

/** What the camera sees. */
export interface Shot {
  /** The place it looks at. */
  at: Vec;
  /** Where it stands from there, radians: around the vertical, from +z towards +x, and up from the ground. */
  around: number;
  up: number;
  /** Metres from the lower to the upper edge of the screen, right where it looks. */
  high: number;
  /** Tangent of half the angle it sees between those edges: small for a long lens. */
  lens: number;
  /** Where the place it looks at appears, in pixels from the middle of the screen. */
  x: number;
  y: number;
}

/** How far the camera is from the place it looks at. */
export const distanceOf = ({ high, lens }: Pick<Shot, 'high' | 'lens'>) => high / (2 * lens);

const { PI, cos, exp, log, max, min, sin, tan } = Math;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clip = (k: number) => min(1, max(0, k));
const smooth = (k: number) => clip(k) ** 2 * (3 - 2 * clip(k));

/** Starts and arrives gently. */
export const glide = (s: number) => clip(s) ** 3 * (10 - 15 * clip(s) + 6 * clip(s) ** 2);

/** The orbit: wide open, close over the roofs. */
const WIDE = tan((34 * PI) / 360);
const LOW = (17 * PI) / 180;
const FIRST_UP = (25 * PI) / 180;
/** Radians a second at first, and as far as it goes while the venue keeps it waiting. */
const TURN = 0.17;
const MOST_TURN = 1.7;
/** Seconds until it has come down to its lowest. */
const SETTLE = 5;

export interface Orbit {
  radius: number;
  /** Width by height of the screen. */
  aspect: number;
  /** Where it begins. */
  from: number;
}

/** So much is in the picture: the greater part of the disc, on a phone held upright most of its width. */
export const heightOf = ({ radius, aspect }: Pick<Orbit, 'radius' | 'aspect'>) => max(1.28 * radius, (1.5 * radius) / aspect);
/** There it is seen from this much further above, so that it fills the screen. */
const UPRIGHT = (15 * PI) / 180;

/** Around the disc, `t` seconds after the start. */
export function orbit(o: Orbit, t: number): Shot {
  const high = heightOf(o);
  const k = smooth(t / SETTLE);
  const upright = clip((1.05 - o.aspect) / 0.5);
  return {
    // On an upright screen there is room above it.
    at: [0, high * 0.07, 0],
    around: o.from + MOST_TURN * (1 - exp((-TURN * t) / MOST_TURN)),
    up: mix(FIRST_UP, LOW, k) + UPRIGHT * upright,
    high: high * mix(1.16, 1, 1 - (1 - clip(t / SETTLE)) ** 3),
    lens: WIDE,
    x: 0,
    y: 0,
  };
}
/** How fast it turns there. */
export const orbitSpeed = (t: number) => TURN * exp((-TURN * t) / MOST_TURN);
/** Radians a second it turns while it waits above a disc, and by how much it has turned `t` seconds after it stood still. */
export const DRIFT = 0.07;
export const drifted = (t: number) => t - (1 - exp(-2.5 * t)) / 2.5;
/** Above the disc without turning, as low as the orbit gets. */
export const hover = (o: Orbit): Shot => ({ ...orbit(o, SETTLE), around: o.from });

/** Where to begin so that the way down turns by about a third of a circle more, from a good side. */
export const startOf = (end: number) => end - 2.55;

/** Seconds from the orbit down to the venue. */
export const DIVE = 4;
/** It looks into the streets from this much further above on its way. */
const OVER = (27 * PI) / 180;

/** On the way from the orbit to the venue: `s` from 0 to 1. `spin`: radians a second it turned by before. */
export function dive(from: Shot, to: Shot, spin: number, s: number, seconds = DIVE): Shot {
  const k = glide(s);
  const high = exp(mix(log(from.high), log(to.high), k));
  // What it looks at moves over the screen as little as possible: by as much as is still to go.
  const rest = max(0, high - to.high) / max(1e-6, from.high - to.high);
  const t = clip(s);
  // It goes on turning as fast as it did and comes to rest at the end.
  const around = from.around + (to.around - from.around) * t * t * (3 - 2 * t) + spin * seconds * t * (1 - t) ** 2;
  return {
    at: [mix(to.at[0], from.at[0], rest), mix(to.at[1], from.at[1], rest), mix(to.at[2], from.at[2], rest)],
    around,
    up: mix(from.up, to.up, smooth(t)) + OVER * sin(PI * clip(t / 0.92)) ** 2,
    high,
    lens: exp(mix(log(from.lens), log(to.lens), glide(t * 1.02))),
    x: mix(from.x, to.x, k),
    y: mix(from.y, to.y, k),
  };
}

/** The same direction as `end`, reached from `now` by a turn as close as possible to `turn`. */
export function ahead(now: number, end: number, turn: number): number {
  const full = 2 * PI;
  return end + full * Math.round((now + turn - end) / full);
}
/** The way down turns by about this much, so that it is no straight fall. */
export const TWIST = (106 * PI) / 180;

/** Seconds up from a venue to the orbit, and from one disc to the next. */
export const RISE = 2.9;
export const CROSS = 2.9;
/** On the way over it goes this much further up and shows this much more of the table. */
const LIFT = (13 * PI) / 180;
const WIDER = 0.55;

/** From above one disc to above the next: `s` from 0 to 1. `spin`: radians a second it turned by before. */
export function cross(from: Shot, to: Shot, spin: number, s: number): Shot {
  const k = glide(s);
  const t = clip(s);
  const over = sin(PI * t) ** 2;
  return {
    at: [mix(from.at[0], to.at[0], k), mix(from.at[1], to.at[1], k), mix(from.at[2], to.at[2], k)],
    around: mix(from.around, to.around, k) + spin * CROSS * t * (1 - t) ** 2,
    up: mix(from.up, to.up, k) + LIFT * over,
    high: exp(mix(log(from.high), log(to.high), k)) * (1 + WIDER * over),
    lens: mix(from.lens, to.lens, k),
    x: 0,
    y: 0,
  };
}

/** It leaves a venue with at least this much of a turn, and with this much at most. */
const [LEAST_TURN, MOST_SWING] = [(38 * PI) / 180, (100 * PI) / 180];
/**
 * Where to stand above the first disc so that the next one, which lies towards
 * `heading` (radians from +z towards +x), comes into sight ahead: behind the
 * first one as far as the turn from `now` allows, a little to one side.
 */
export function lookout(now: number, heading: number): number {
  const wish = ahead(now, heading + PI, 0) - now;
  const aside = wish > 0 ? wish - 0.5 : wish + 0.5;
  const turn = min(MOST_SWING, max(LEAST_TURN, Math.abs(aside)));
  return now + (wish < 0 ? -turn : turn);
}

/** How far it still is, whatever the size of the venue: 0 at the end, 1 where the picture shows e times as much, 2 where it shows e times as much again. */
export const stillTo = (shot: Pick<Shot, 'high'>, to: Pick<Shot, 'high'>) => log(shot.high / to.high);

/** What has become of the town, in metres around the venue. */
export interface Room {
  /** Within this the houses have sunk into the ground; those at its edge stand. */
  sunk: number;
  /** Within this the ground has gone as well. */
  gone: number;
  /** How far the venue's own house is taken down, from its roof: 0 … 1. */
  open: number;
}
/** First a clearing for the venue, so wide that no house stands in the way; at the very end all that is left of the picture. */
const CLEARING = { from: 2.4, to: 1.5, wide: 2.8, least: 62 };
const ALL = { from: 1, to: 0.35, wide: 5, least: 116 };
const GROUND = { from: 1.05, to: 0.06, wide: 4, least: 104 };
const ROOF = { from: 2.3, to: 1.55 };
/** The venue comes up here. */
export const COMES_UP = 1.65;

const past = (still: number, { from, to }: { from: number; to: number }) => smooth((from - still) / (from - to));
/** `still`: see `stillTo`; `high`: metres the picture shows from top to bottom in the end. `null`: nobody has touched the town. */
export function roomAt(still: number, high: number): Room | null {
  if (still >= CLEARING.from) return null;
  const all = max(ALL.least, high * ALL.wide);
  const clearing = max(CLEARING.least, high * CLEARING.wide);
  return {
    sunk: mix(clearing * past(still, CLEARING), all, past(still, ALL)),
    gone: max(GROUND.least, high * GROUND.wide) * past(still, GROUND),
    open: past(still, ROOF),
  };
}
/** How high it stands after so many seconds: a little too tall at first, then it settles. */
export const risenAfter = (t: number) => (t <= 0 ? 0 : 1 - exp(-6 * t) * (cos(8 * t) + 0.75 * sin(8 * t)));
/** On the way up the venue goes back into the ground, before its own house closes over it. */
export const sinksAt = (still: number) => 1 - smooth((still - 1.15) / 0.6);
