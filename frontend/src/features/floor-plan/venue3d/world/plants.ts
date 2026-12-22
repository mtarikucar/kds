import { MeshBuilder, type Placing, type Prefab, type Vec3 } from './mesh';

/** Greenery of the 3D venue, leaf by leaf. Made once, set down many times. */

const { sin, cos, PI } = Math;
const GREEN = ['#3f7d3c', '#4f9148', '#5da352', '#357036'];

/** One leaf along +z from the origin; `cuts` open it like a monstera's. */
function leaf(b: MeshBuilder, length: number, width: number, bend: number, cuts: number, p: Placing) {
  const nv = cuts ? cuts * 3 + 3 : 6;
  b.sheet(4, nv, (u, v) => {
    const t = v * nv;
    const notch = cuts && t > 2 && t < nv - 1 && Math.round(t) % 3 === 0 && Math.abs(t - Math.round(t)) < 0.02 ? 0.5 : 0;
    const wide = width * Math.pow(sin(PI * Math.pow(Math.min(1, v * 0.985 + 0.015), 0.62)), 0.75) * (1 - notch * Math.abs(u - 0.5) * 2);
    const side = (u - 0.5) * 2;
    const z = v * length - (cuts ? (1 - Math.abs(side) * 0.6) * 0.0 + Math.abs(side) * 0.16 * length * (1 - v) : 0);
    return [side * wide * 0.5, Math.abs(side) * width * 0.16 - bend * v * v * length + sin(v * PI) * 0.03 * length, z];
  }, p, true);
}

/** Big cut leaves on arching stems, out of a basket. */
export function monstera(size = 1, seed = 1): Prefab {
  const b = new MeshBuilder();
  const n = 11;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    b.sway = 0;
    const a = i * 2.4 + seed;
    const high = 0.34 + 0.62 * k + 0.08 * sin(i * 5.1 + seed);
    const out = 0.34 - 0.2 * k + 0.05 * cos(i * 3.3);
    const top: Vec3 = [cos(a) * out, high, sin(a) * out];
    b.paint({ tint: '#5f9a4c' }).tube([[cos(a) * 0.03, 0, sin(a) * 0.03], [cos(a) * out * 0.4, high * 0.62, sin(a) * out * 0.4], top], 0.009, 5);
    const big = 0.36 - 0.1 * k + 0.05 * sin(i * 7.7);
    b.paint({ tint: GREEN[i % 4], gloss: 0.35 });
    b.sway = 0.35;
    leaf(b, big, big * 0.98, 0.34 + 0.2 * sin(i * 1.9), 4, { at: top, turn: [0.12 - 0.5 * k, PI / 2 - a, 0] });
  }
  return scaled(b, size);
}

/** Upright blades. */
export function snakePlant(size = 1): Prefab {
  const b = new MeshBuilder();
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4;
    const out = 0.03 + 0.1 * Math.sqrt(i / 13);
    const high = 0.75 - 0.3 * (i / 13) + 0.08 * sin(i * 4.2);
    b.paint({ tint: ['#4c8350', '#5f9a5b', '#3d7147'][i % 3], gloss: 0.25 });
    b.sheet(2, 5, (u, v) => {
      const s = (u - 0.5) * 2;
      const w = 0.036 * (v < 0.6 ? 0.75 + 0.45 * v : 1.02 * (1 - v) / 0.4 + 0.02);
      const twist = 0.5 * v;
      return [s * w * cos(twist), v * high, s * w * sin(twist) + Math.abs(s) * 0.012 + v * v * 0.12];
    }, { at: [cos(a) * out, 0, sin(a) * out], turn: [0, PI / 2 - a, 0] }, true);
  }
  return scaled(b, size);
}

const smallLeaf = (b: MeshBuilder, size: number, p: Placing, both = true) =>
  b.sheet(2, 2, (u, v) => {
    const s = (0.5 - u) * 2;
    return [s * size * 0.36 * sin(PI * Math.pow(v * 0.97 + 0.03, 0.7)), Math.abs(s) * size * 0.1 - v * v * size * 0.18, v * size];
  }, p, both);

/** A slim trunk under a loose head of small leaves: an olive, a ficus. */
export function littleTree(height = 1.5, head = 0.45, seed = 1, greens = GREEN): Prefab {
  const b = new MeshBuilder();
  const top = height - head * 0.75;
  b.paint({ tint: '#8a6a4c', surface: 'wood' });
  b.tube([[0, 0, 0], [0.03, top * 0.45, 0.02], [-0.02, top * 0.8, 0], [0.01, top + head * 0.25, 0]], (k) => 0.036 - 0.016 * k, 7);
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + seed;
    b.tube([[0, top * 0.8, 0], [cos(a) * head * 0.3, top + head * 0.05, sin(a) * head * 0.3], [cos(a) * head * 0.62, top + head * (0.1 + 0.1 * (i % 3)), sin(a) * head * 0.62]], (k) => 0.016 - 0.009 * k, 5);
  }
  const n = 150;
  b.sway = 0.6;
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    const lump = 0.78 + 0.22 * sin(a * 3 + seed) * cos(y * 5 + seed) + (i % 3) * 0.06 - (i % 5 === 0 ? 0.3 : 0);
    b.paint({ tint: greens[(i * 7) % greens.length], gloss: 0.12 });
    smallLeaf(b, head * 0.42, {
      at: [cos(a) * r * head * lump * 0.8, top + head * 0.35 + y * head * 0.78 * lump, sin(a) * r * head * lump * 0.8],
      turn: [-0.6 * y - 0.1 + 0.5 * sin(i * 3.7), PI / 2 - a + 0.7 * sin(i * 1.3), 0],
    });
  }
  return b.take();
}

/** Vines that hang over the edge of a shelf (towards +z). */
export function trailing(length = 0.6, seed = 1): Prefab {
  const b = new MeshBuilder();
  b.sway = 0.2;
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4;
    b.paint({ tint: GREEN[i % 4], gloss: 0.2 });
    smallLeaf(b, 0.12, { at: [cos(a) * 0.05, 0.05 + 0.04 * sin(i * 2.2), sin(a) * 0.05], turn: [-0.5 + 0.4 * sin(i), PI / 2 - a, 0] }, false);
  }
  for (let s = 0; s < 4; s++) {
    const x = (s - 1.5) * 0.055;
    const long = length * (0.55 + 0.45 * Math.abs(sin(s * 2.1 + seed)));
    const n = Math.round(long / 0.052);
    for (let i = 0; i < n; i++) {
      const k = i / n;
      b.paint({ tint: GREEN[(i + s) % 4], gloss: 0.2 });
      smallLeaf(b, 0.085 - 0.03 * k, {
        at: [x + 0.03 * sin(i * 0.9 + s), 0.03 - long * k, 0.1 + 0.02 * sin(i * 0.7 + s)],
        turn: [0.9, (i % 2 ? 1 : -1) * 1.0 + 0.3 * sin(i * 2.7), 0],
      }, false);
    }
  }
  return b.take();
}

/** A leaf folded along the middle, for hedges and street trees. Nobody looks at those from below. */
const plainLeaf = (b: MeshBuilder, long: number, wide: number, p: Placing) =>
  b.sheet(2, 1, (u, v) => {
    const s = (0.5 - u) * 2;
    return [s * wide * (0.36 - 0.06 * v), Math.abs(s) * wide * 0.12 - long * 0.12 * v, long * v * (1 - 0.35 * Math.abs(s))];
  }, p);

/** A round bush: a dark heart with a coat of leaves. */
export function bush(r = 0.3, leaves = 46, greens = GREEN): Prefab {
  const b = new MeshBuilder();
  b.paint({ tint: '#3c6a38' }).ball(r * 0.78, 8, { at: [0, r * 0.75, 0] });
  b.sway = 0.4;
  for (let i = 0; i < leaves; i++) {
    const y = 1 - (1.6 * (i + 0.5)) / leaves;
    const q = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    b.paint({ tint: greens[(i * 5) % greens.length], gloss: 0.1 });
    plainLeaf(b, r * 0.62, r * 0.72, { at: [cos(a) * q * r * 0.7, r * 0.75 + y * r * 0.72, sin(a) * q * r * 0.7], turn: [-0.9 * y - 0.1 + 0.4 * sin(i * 2.9), PI / 2 - a + 0.6 * sin(i * 1.7), 0] });
  }
  return b.take();
}

/** A street tree: trunk, a few boughs, and clouds of leaves. `r`: radius of its head. */
export function streetTree(height = 2.9, r = 0.95, seed = 1, greens = GREEN): Prefab {
  const b = new MeshBuilder();
  const top = height - r * 1.5;
  b.paint({ tint: '#8a6f56', surface: 'wood' });
  b.tube([[0, 0, 0], [0.03, top * 0.4, 0.02], [-0.03, top * 0.85, 0], [0.02, height - r, 0]], (k) => 0.085 - 0.035 * k, 8);
  const clouds: [number, number, number, number][] = [[0, height - r * 0.72, 0, 0.72]];
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * PI) / 5 + seed;
    const y = height - r * (1.05 + 0.18 * sin(i * 2.3 + seed));
    b.tube([[0, top * 0.85, 0], [cos(a) * r * 0.3, y - r * 0.25, sin(a) * r * 0.3], [cos(a) * r * 0.5, y, sin(a) * r * 0.5]], (k) => 0.04 - 0.02 * k, 6);
    clouds.push([cos(a) * r * 0.52, y, sin(a) * r * 0.52, 0.56 + 0.07 * sin(i * 1.7 + seed)]);
  }
  clouds.forEach(([x, y, z, k], c) => {
    const q = r * k;
    b.sway = 0.35;
    b.paint({ tint: '#47793f' }).ball(q * 0.86, 9, { at: [x, y, z] });
    b.sway = 0.9;
    const n = c ? 58 : 84;
    for (let i = 0; i < n; i++) {
      const v = 1 - (1.86 * (i + 0.5)) / n;
      const w = Math.sqrt(1 - v * v);
      const a = i * 2.39996 + c;
      // Leaves on the inside of the head are never seen.
      const [lx, lz] = [x + cos(a) * w * q * 0.84, z + sin(a) * w * q * 0.84];
      if (c && Math.hypot(lx, lz) < Math.hypot(x, z) * 0.55) continue;
      b.paint({ tint: greens[(i * 7 + c) % greens.length], gloss: 0.08 });
      plainLeaf(b, q * 0.4, q * 0.5, { at: [lx, y + v * q * 0.84, lz], turn: [-0.8 * v - 0.15 + 0.5 * sin(i * 3.1), PI / 2 - a + 0.7 * sin(i * 1.9), 0] });
    }
  });
  return b.take();
}

function scaled(b: MeshBuilder, size: number): Prefab {
  const s = b.take();
  if (size !== 1) for (let i = 0; i < s.position.length; i++) s.position[i] *= size;
  return s;
}

export type Pot = 'basket' | 'white' | 'clay' | 'black';

/** Pot with earth in it; returns the height the plant starts at. */
export function pot(b: MeshBuilder, kind: Pot, r: number, h: number, p: Placing = {}): number {
  const at = p.at ?? [0, 0, 0];
  if (kind === 'basket') {
    b.paint({ tint: '#c79a62', surface: 'wicker' }).lathe([[0, 0], [r * 0.72, 0], [r * 0.8, 0.02], [r * 1.02, h * 0.45], [r * 0.96, h * 0.86], [r, h], [r * 0.9, h], [r * 0.86, h * 0.86], [0, h * 0.86]], 20, { at });
    for (const s of [-1, 1]) {
      b.tube([[s * r * 0.95, h * 0.86, -0.07], [s * r * 1.06, h * 1.06, -0.05], [s * r * 1.06, h * 1.06, 0.05], [s * r * 0.95, h * 0.86, 0.07]], 0.012, 5, { at });
    }
  } else {
    const tint = { white: '#f1ede6', clay: '#c27a58', black: '#34322f' }[kind];
    b.paint({ tint, gloss: kind === 'clay' ? 0 : 0.2 }).lathe([[0, 0], [r * 0.68, 0], [r * 0.72, 0.012], [r * 0.98, h * 0.94], [r, h], [r * 0.9, h], [r * 0.87, h * 0.9], [0, h * 0.9]], 20, { at });
  }
  b.paint({ tint: '#4f3a2c' }).lathe([[r * 0.88, h * 0.89], [0, h * 0.92]], 16, { at });
  return h * 0.9;
}
