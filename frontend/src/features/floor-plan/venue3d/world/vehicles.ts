import { MeshBuilder, curve, type Paint, type Prefab, type Vec3 } from './mesh';

/**
 * What drives past a venue: small round toy cars, a delivery van and the
 * courier's scooter. All of them look along +x and stand on y = 0. Bodies are
 * one skin drawn over cross sections, windows lie on that same skin.
 */

const { PI, abs, asin, cos, max, min, sign, sin, sqrt } = Math;

const DARK: Paint = { tint: '#2f2a28', gloss: 0.25 };
const TYRE: Paint = { tint: '#38322f', gloss: 0.12 };
const CAP: Paint = { tint: '#e6dfd6', gloss: 0.55 };
const GLASS: Paint = { tint: '#46545a', gloss: 1 };
const HEAD: Paint = { tint: '#fff3df', gloss: 0.7, glow: 0.18 };
const TAIL: Paint = { tint: '#b3372a', gloss: 0.6 };

/** How far a round box still reaches out at `k` (-1..1) from its middle, 1..0; the higher `n`, the squarer it is. */
const reach = (k: number, n: number) => max(0, 1 - abs(k) ** n) ** (1 / n);
/** The same outline by its angle: cosine and sine of a rounded square. */
const square = (a: number, n: number): [number, number] => [corner(cos(a), n), corner(sin(a), n)];
/** Next to nothing is nothing: otherwise pin-pricks stay open where many corners meet. */
const corner = (k: number, n: number) => (abs(k) < 1e-9 ? 0 : sign(k) * abs(k) ** (2 / n));
const between = (a: number, b: number, k: number) => a + (b - a) * k;

interface Hull {
  long: number;
  wide: number;
  /** Heights: its underside, where it is widest, and its top along x. */
  foot: number;
  belt: number;
  top: (x: number) => number;
  /** Middles of the wheels along x. */
  wheels: [number, number];
}
const WHEEL = 0.235;
/** Room around a wheel. */
const ARCH = 0.285;

/** The lower part of a car, bonnet and boot included, with round openings for the wheels. */
function hull(b: MeshBuilder, { long, wide, foot, belt, top, wheels }: Hull) {
  const a = long / 2;
  const ends = [0, 0.008, 0.03, 0.07, 0.13, 0.22, 0.34].flatMap((k) => [-a + k, a - k]);
  const arches = wheels.flatMap((c) => [-1.012, -1, -0.95, -0.81, -0.59, -0.31, 0, 0.31, 0.59, 0.81, 0.95, 1, 1.012].map((k) => c + k * ARCH));
  const xs = [...ends, ...arches, 0].sort((p, q) => p - q).filter((x, i, all) => !i || x - all[i - 1] > 1e-4);
  const [side, over] = [4, 10];
  const skin = (u: number, v: number): Vec3 => {
    const k = u * (xs.length - 1);
    const i = min(xs.length - 2, Math.floor(k));
    const x = between(xs[i], xs[i + 1], k - i);
    // Both ends are drawn in to the middle of the nose, rounder above than below.
    const [mid, high, out] = [belt - 0.03, reach(x / a, 4.5), (wide / 2) * reach(x / a, 5)];
    const roof = mid + (top(x) - mid) * high;
    const waist = mid + (belt - mid) * high;
    let low = mid - (mid - foot) * (0.8 + 0.2 * reach(x / a, 6));
    for (const c of wheels) if (abs(x - c) < ARCH) low = max(low, WHEEL + sqrt(ARCH * ARCH - (x - c) ** 2));
    const turn = waist + (roof - waist) * 0.72;
    const rows = 2 * side + over;
    const q = v * rows;
    const s = q <= rows / 2 ? 1 : -1;
    const up = min(q, rows - q) / side;
    if (up <= 1) {
      const y = between(min(low, turn), turn, up);
      const z = y > waist ? reach((y - waist) / max(1e-6, roof - waist), 4) : 1 - 0.07 * ((waist - y) / (belt - foot)) ** 2;
      return [x, y, s * out * z];
    }
    const from = asin(0.72 ** 2);
    const [c, h] = square(between(from, PI - from, (q - side) / over), 4);
    return [x, waist + (roof - waist) * h, out * c];
  };
  b.sheet(xs.length - 1, 2 * side + over, skin);
  // Nobody looks through between the wheels.
  b.paint(DARK).box(long * 0.84, 0.32, wide - 0.4, 0.02, { at: [0, foot + 0.15, 0] });
}

interface Cabin {
  /** Heights of its foot and its roof. */
  low: number;
  high: number;
  /** Back and front, below and above. */
  back: [number, number];
  front: [number, number];
  /** Half its width, below and above. */
  half: [number, number];
  /** How square it is from above, and seen from the side. */
  plan: number;
  roof: number;
}

/** Everything above the belt, as one round box. */
class Skin {
  constructor(private c: Cabin) {}

  /** Middle, half its length and half its width at `h` (0..1 of its height). */
  private at(h: number, r = reach(h, this.c.roof)): [number, number, number] {
    const { back, front, half } = this.c;
    const [x0, x1] = [between(...back, h), between(...front, h)];
    return [(x0 + x1) / 2, ((x1 - x0) / 2) * r, between(...half, h) * r];
  }
  private height = (h: number) => between(this.c.low, this.c.high, h);

  draw(b: MeshBuilder) {
    // Close rows where it turns into the roof.
    const rows = [0, 0.22, 0.42, 0.6, 0.78, 0.95, 1.12, 1.3, 1.45, PI / 2];
    b.sheet(28, rows.length - 1, (u, v) => {
      const k = min(rows.length - 1.0001, v * (rows.length - 1));
      const a = between(rows[Math.floor(k)], rows[Math.floor(k) + 1], k % 1);
      const [r, h] = square(a, this.c.roof);
      const [mid, long, half] = this.at(min(1, h), max(0, r));
      const [c, s] = square(u * 2 * PI, this.c.plan);
      return [mid + long * c, this.height(h), -half * s];
    });
  }

  /** A place on its side (`s` 1: +z), a hair above the paint. */
  side(s: number, x: number, h: number, lift = 0.007): Vec3 {
    const [mid, long, half] = this.at(h);
    return [x, this.height(h), s * (half * reach((x - mid) / long, this.c.plan) + lift)];
  }

  /** A place on its front (`s` 1) or its back. */
  end(s: number, z: number, h: number, lift = 0.007): Vec3 {
    const [mid, long, half] = this.at(h);
    return [mid + s * (long * reach(z / half, this.c.plan) + lift), this.height(h), z];
  }

  /** Left and right end of what is free on a side at `h`, `in0` and `in1` metres from its back and front. */
  span(h: number, in0: number, in1: number): [number, number] {
    const [mid, long] = this.at(h, 1);
    return [mid - long + in0, mid + long - in1];
  }

  wide(h: number) {
    return this.at(h)[2];
  }
}

/** A round-cornered patch on some skin: `at` takes -1..1 twice. Seen from outside `u` runs to the right. Its rings keep it from cutting the corners of what it lies on. */
function patch(b: MeshBuilder, at: (u: number, v: number) => Vec3, n = 5, around = 20, rings = 4) {
  b.sheet(around, rings, (u, v) => {
    const [c, s] = square(u * 2 * PI, n);
    // The first ring is the rim, so that the outside stays outside.
    return at(c * (1 - v), s * (1 - v));
  });
}

function wheels(b: MeshBuilder, along: number[], out: number, r = WHEEL, w = 0.17) {
  const k = r / WHEEL;
  for (const x of along) {
    for (const s of [-1, 1]) {
      const p = { at: [x, r, s * (out - w / 2)] as Vec3, turn: [(s * PI) / 2, 0, 0] as Vec3 };
      b.paint(TYRE).lathe([[0.12 * k, -w / 2], [0.2 * k, -w / 2], [r - 0.012, -w * 0.36], [r, -w * 0.18], [r, w * 0.18], [r - 0.012, w * 0.36], [0.196 * k, w / 2], [0.15 * k, w * 0.44]], 18, p);
      b.paint(CAP).lathe([[0.152 * k, w * 0.4], [0.142 * k, w * 0.5], [0.1 * k, w * 0.52], [0.052 * k, w * 0.47], [0.046 * k, w * 0.6], [0, w * 0.63]], 14, p);
    }
  }
}

/** Lamps, bumpers, a plate and mirrors: what all cars have. */
function trim(b: MeshBuilder, h: Hull, skin: Skin, mirror: number) {
  const a = h.long / 2;
  const nose = (z: number, s: number, out = 0): number => s * (a * reach((2 * z) / h.wide, 5) + out);
  for (const s of [-1, 1]) {
    b.paint(CAP).tube(curve([-0.47, -0.36, -0.18, 0, 0.18, 0.36, 0.47].map((k): Vec3 => [nose(k * h.wide, s, 0.004), h.foot + 0.085, k * h.wide]), 12), 0.042, 8);
    for (const z of [-1, 1]) {
      const w = z * (h.wide / 2 - 0.23);
      if (s > 0) b.paint(HEAD).ball(0.084, 12, { at: [nose(w, 1, -0.035), h.belt + 0.03, w], scale: [0.62, 1, 1] });
      else b.paint(TAIL).ball(0.07, 10, { at: [nose(w, -1, 0.03), h.belt + 0.03, w], scale: [0.5, 1.25, 0.9] });
    }
    b.paint({ tint: '#f4efe8', gloss: 0.3 }).box(0.014, 0.07, 0.25, 0.005, { at: [nose(0, s, 0.047), h.foot + 0.09, 0] });
  }
  // Air for the radiator.
  b.paint(DARK).slab(0.05, 0.03, 0.3, 0.024, { at: [nose(0, 1, -0.018), h.belt - 0.035, 0], turn: [0, 0, -PI / 2] }, 0.008);
  for (const s of [-1, 1]) {
    const [x, y, z] = skin.side(s, mirror, 0.12);
    b.paint(DARK).ball(0.052, 10, { at: [x, y + 0.02, z + s * 0.055], scale: [0.75, 0.85, 1.15] });
  }
}

function car(tint: string, taxi = false): Prefab {
  const b = new MeshBuilder();
  const paint: Paint = { tint, gloss: 0.6 };
  const h: Hull = {
    long: 2.72, wide: 1.32, foot: 0.15, belt: 0.43, wheels: [-0.82, 0.84],
    // The bonnet falls a little towards the nose.
    top: (x) => 0.7 - 0.05 * max(0, (x - 0.35) / 1) ** 2,
  };
  hull(b.paint(paint), h);
  const skin = new Skin({ low: 0.6, high: 1.22, back: [-1.22, -0.98], front: [0.66, 0.28], half: [0.6, 0.52], plan: 5, roof: 4.6 });
  skin.draw(b.paint(paint));
  // Windows: front, back, and two on each side.
  b.paint(GLASS);
  const [low, high] = [0.17, 0.81];
  const up = (v: number) => between(low, high, (v + 1) / 2);
  patch(b, (u, v) => skin.end(1, -u * (skin.wide(up(v)) - 0.13), up(v), 0.01));
  patch(b, (u, v) => skin.end(-1, u * (skin.wide(up(v)) - 0.14), up(v), 0.01));
  for (const s of [-1, 1]) {
    for (const [from, to] of [[0, 0.47], [0.53, 1]]) {
      patch(b, (u, v) => {
        const [x0, x1] = skin.span(up(v), 0.17, 0.16);
        const k = between(from, to, (s * u + 1) / 2);
        return skin.side(s, between(x0, x1, k), up(v));
      });
    }
    b.paint(CAP);
    for (const x of [-0.52, 0.18]) b.tube([[x - 0.055, 0.595, s * 0.64], [x + 0.055, 0.595, s * 0.64]], 0.0115, 6);
    b.paint(GLASS);
  }
  trim(b, h, skin, 0.46);
  wheels(b, h.wheels, h.wide / 2 + 0.005);
  if (taxi) {
    b.paint(DARK).box(0.12, 0.02, 0.3, 0.006, { at: [-0.32, 1.225, 0] });
    b.paint({ tint: '#fff2d2', gloss: 0.5, glow: 0.25 }).slab(0.36, 0.1, 0.12, 0.035, { at: [-0.32, 1.234, 0], turn: [0, PI / 2, 0] }, 0.012);
    // Chequers along the belt.
    b.paint(DARK);
    for (const s of [-1, 1]) for (let i = 0; i < 18; i++) b.box(0.045, 0.045, 0.006, 0, { at: [-0.4 + i * 0.045, 0.445 + (i % 2) * 0.045, s * 0.66] });
  }
  return b.take();
}

/** Brings the vegetables. */
function van(tint: string, band: string): Prefab {
  const b = new MeshBuilder();
  const paint: Paint = { tint, gloss: 0.5 };
  const h: Hull = {
    long: 3.16, wide: 1.4, foot: 0.17, belt: 0.5, wheels: [-0.94, 1.0],
    top: (x) => 0.86 - 0.1 * max(0, (x - 0.9) / 0.6) ** 2,
  };
  hull(b.paint(paint), h);
  const skin = new Skin({ low: 0.68, high: 1.68, back: [-1.52, -1.5], front: [1.36, 0.92], half: [0.675, 0.62], plan: 7, roof: 7 });
  skin.draw(b.paint(paint));
  b.paint(GLASS);
  const up = (from: number, to: number, v: number) => between(from, to, (v + 1) / 2);
  patch(b, (u, v) => skin.end(1, -u * (skin.wide(up(0.2, 0.82, v)) - 0.15), up(0.2, 0.82, v), 0.01));
  for (const s of [-1, 1]) {
    b.paint(GLASS);
    patch(b, (u, v) => {
      const y = up(0.26, 0.82, v);
      return skin.side(s, between(0.42, skin.span(y, 0, 0.17)[1], (s * u + 1) / 2), y);
    });
    // A broad band, and a cup of coffee on a round sign.
    const sign = (x: number, y: number, lift: number) => skin.side(s, -0.56 + s * x, 0.57 + y, lift);
    const [red, pale]: Paint[] = [{ tint: band, gloss: 0.45 }, { tint, gloss: 0.4 }];
    b.paint(red);
    b.sheet(8, 2, (u, v) => skin.side(s, -0.5 + s * (u * 2 - 1) * 0.86, between(0.07, 0.17, v), 0.009));
    patch(b, (u, v) => sign(u * 0.29, v * 0.27, 0.007), 2, 28, 2);
    b.paint(pale);
    patch(b, (u, v) => sign(0.13 + u * 0.062, 0.0 + v * 0.058, 0.0095), 2, 12, 1);
    patch(b, (u, v) => sign(-0.02 + u * (0.125 - 0.035 * max(0, -v) ** 2), -0.02 + v * 0.1, 0.0125), 5, 16, 1);
    patch(b, (u, v) => sign(-0.02 + u * 0.17, -0.155 + v * 0.017, 0.0095), 4, 10, 1);
    for (const x of [-0.065, 0.025]) patch(b, (u, v) => sign(x + u * 0.013 + 0.012 * sin(v * 3), 0.16 + v * 0.045, 0.0095), 3, 8, 1);
    b.paint(red);
    patch(b, (u, v) => sign(0.135 + u * 0.033, 0.0 + v * 0.03, 0.0115), 2, 10, 1);
    b.paint(DARK).tube([[0.36, 0.72, s * 0.682], [0.47, 0.72, s * 0.682]], 0.0125, 6);
  }
  trim(b, h, skin, 0.98);
  // Two doors at the back.
  b.paint(DARK).tube([[-1.512, 0.72, 0], [-1.512, 1.52, 0]], 0.006, 5);
  b.tube([[-1.515, 0.98, 0.06], [-1.515, 1.1, 0.06]], 0.013, 6);
  wheels(b, h.wheels, h.wide / 2 + 0.005);
  return b.take();
}

/** Where the courier sits on it. */
export const SADDLE: Vec3 = [-0.2, 0.13, 0];

function scooter(tint: string, box: string): Prefab {
  const b = new MeshBuilder();
  const paint: Paint = { tint, gloss: 0.6 };
  const [back, front] = [-0.42, 0.5];
  wheels(b, [back, front], 0.05, 0.155, 0.1);
  // Round over the wheel at the back, a flat floor, a shield bent around the legs.
  b.paint(paint).ball(0.3, 18, { at: [-0.36, 0.34, 0], scale: [1.12, 0.56, 0.58] });
  b.box(0.5, 0.045, 0.25, 0.018, { at: [0.12, 0.2, 0] });
  b.sheet(8, 8, (u, v) => {
    const a = (u * 2 - 1) * 1.05;
    const wide = 0.17 - 0.035 * v * v;
    return [between(0.36, 0.245, v) + 0.075 * cos(a), between(0.2, 0.66, v), -wide * sin(a)];
  }, {}, true);
  b.ball(0.17, 14, { at: [front, 0.225, 0], scale: [1.05, 0.62, 0.4] });
  b.paint(CAP).tube([[front, 0.17, 0.075], [front - 0.09, 0.36, 0.045], [front - 0.17, 0.6, 0]], 0.018, 6);
  b.paint(DARK).tube(curve([[0.3, 0.8, -0.27], [0.33, 0.785, -0.13], [0.335, 0.765, 0], [0.33, 0.785, 0.13], [0.3, 0.8, 0.27]], 12), 0.0165, 7);
  b.paint(paint).ball(0.085, 14, { at: [0.33, 0.745, 0], scale: [0.95, 0.9, 1.15] });
  b.paint(HEAD).ball(0.056, 12, { at: [0.4, 0.75, 0], scale: [0.6, 1, 1] });
  b.paint(TAIL).ball(0.04, 10, { at: [-0.69, 0.36, 0], scale: [0.5, 0.8, 1.4] });
  b.paint({ tint: '#4a3830', gloss: 0.35 }).slab(0.5, 0.07, 0.21, 0.09, { at: [-0.24, 0.54, 0] }, 0.03, 0.012);
  b.paint(DARK).box(0.3, 0.02, 0.26, 0.006, { at: [-0.6, 0.6, 0] });
  b.tube([[-0.42, 0.47, 0.07], [-0.62, 0.6, 0.07]], 0.01, 5).tube([[-0.42, 0.47, -0.07], [-0.62, 0.6, -0.07]], 0.01, 5);
  b.paint({ tint: box, gloss: 0.4 }).slab(0.36, 0.34, 0.38, 0.05, { at: [-0.62, 0.61, 0] }, 0.025);
  b.paint(CAP).slab(0.38, 0.03, 0.4, 0.055, { at: [-0.62, 0.9, 0] }, 0.008);
  return b.take();
}

export interface Vehicle {
  /** Half its length. */
  half: number;
  /** A person sits on it. */
  open?: true;
  make: () => Prefab;
}

export const VEHICLES: Vehicle[] = [
  { half: 1.36, make: () => car('#5f8784') },
  { half: 1.36, make: () => car('#dd9f2b', true) },
  { half: 1.36, make: () => car('#a4523c') },
  { half: 1.58, make: () => van('#ece3d4', '#b5563f') },
  { half: 0.75, open: true, make: () => scooter('#d9d2c6', '#d9672f') },
  { half: 1.36, make: () => car('#e4d8c5') },
];
