import * as THREE from 'three';
import { BRASS, METAL, WHITE, type Finish } from './furnish';
import { MeshBuilder, curve, type Paint, type Vec3 } from './mesh';

/** What stands about on the pavement in front of a venue; sizes in metres, fronts towards the house (-z). */

const { PI, cos, sin, sqrt } = Math;

/** Runs `make` with the things it builds standing at a place of the street. */
function standing(b: MeshBuilder, [x, y, z]: Vec3, turn: number, make: () => void) {
  const before = b.frame;
  b.frame = new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
  make();
  b.frame = before;
}

/** A ring lying flat around the vertical. */
const ring = (r: number, n: number, y = 0): Vec3[] => Array.from({ length: n + 1 }, (_, i) => [cos((i * 2 * PI) / n) * r, y, sin((i * 2 * PI) / n) * r]);

export function lampPost(b: MeshBuilder, x: number, y: number, z: number) {
  b.paint(METAL).lathe([[0, 0], [0.088, 0], [0.092, 0.012], [0.086, 0.045], [0.052, 0.085], [0.046, 0.3], [0.03, 0.37], [0.0235, 0.5], [0.0205, 2.2], [0.036, 2.225], [0.056, 2.262], [0.05, 2.272]], 14, { at: [x, y, z] });
  b.paint({ tint: '#fff3e0', gloss: 0.5, glow: 0.3 }).ball(0.128, 16, { at: [x, y + 2.385, z] });
  b.paint(METAL).lathe([[0.066, 0], [0.05, 0.022], [0.012, 0.034], [0.009, 0.06], [0, 0.064]], 12, { at: [x, y + 2.496, z] });
}

/** Oak on black steel, looking at the house. */
export function bench(b: MeshBuilder, x: number, y: number, z: number, f: Finish) {
  standing(b, [x, y, z], PI, () => {
    b.paint(METAL);
    for (const s of [-0.52, 0.52]) {
      b.tube(curve([[s, 0, 0.19], [s, 0.3, 0.175], [s, 0.375, 0.13], [s, 0.375, -0.13], [s, 0.43, -0.185], [s, 0.74, -0.255]], 11), 0.0135, 6);
      b.tube([[s, 0, -0.2], [s, 0.2, -0.165], [s, 0.375, -0.13]], 0.0135, 6);
    }
    b.paint(f.wood);
    for (const k of [0.148, 0.05, -0.048]) b.box(1.36, 0.028, 0.088, 0.009, { at: [0, 0.401, k] });
    for (const [h, k] of [[0.535, -0.187], [0.665, -0.215]]) b.box(1.36, 0.092, 0.026, 0.009, { at: [0, h, k], turn: [-0.22, 0, 0] });
  });
}

export function bin(b: MeshBuilder, x: number, y: number, z: number) {
  b.paint({ tint: '#4a544d', gloss: 0.35 }).lathe([[0, 0], [0.125, 0], [0.135, 0.012], [0.15, 0.45], [0.142, 0.462], [0.12, 0.46], [0.11, 0.4], [0, 0.4]], 18, { at: [x, y, z] });
  b.paint(METAL).tube(ring(0.146, 18, 0.468).map(([a, h, c]): Vec3 => [a + x, h + y, c + z]), 0.0105, 5);
}

/** A ring of dough with sesame. */
const SIMIT = Array.from({ length: 9 }, (_, i): [number, number] => {
  const a = -PI / 2 + (i * 2 * PI) / 8;
  return [0.058 + cos(a) * 0.0215, 0.02 + sin(a) * 0.018];
});

/** The simit seller's red cart: a glass case on two big wheels under a striped roof. */
export function cart(b: MeshBuilder, x: number, y: number, z: number) {
  const red: Paint = { tint: '#a8402f', gloss: 0.45 };
  const cream: Paint = { tint: '#efe3cc', gloss: 0.3 };
  standing(b, [x, y, z], 0, () => {
    b.paint(red).box(1.08, 0.36, 0.52, 0.035, { at: [0, 0.5, 0] }, 0.3);
    b.paint(cream);
    for (const s of [-1, 1]) b.box(0.9, 0.2, 0.012, 0.005, { at: [0, 0.5, s * 0.259] });
    b.paint(red);
    for (const s of [-1, 1]) for (const k of [-0.225, 0, 0.225]) b.box(0.012, 0.19, 0.012, 0.003, { at: [k, 0.5, s * 0.264] });
    b.paint(WHITE).box(1.16, 0.03, 0.6, 0.011, { at: [0, 0.697, 0] }, 0.3);
    // Two big wheels with spokes, a leg, a handle to push it.
    for (const s of [-1, 1]) {
      const at: Vec3 = [0.14, 0.25, s * 0.31];
      b.paint(METAL).lathe([[0.215, -0.018], [0.246, -0.016], [0.25, 0], [0.246, 0.016], [0.215, 0.018], [0.215, -0.018]], 24, { at, turn: [PI / 2, 0, 0] });
      b.paint(BRASS);
      for (let i = 0; i < 4; i++) b.box(0.43, 0.014, 0.01, 0, { at, turn: [0, 0, (i * PI) / 4] });
      b.lathe([[0, -0.026], [0.036, -0.022], [0.04, 0], [0.036, 0.022], [0, 0.026]], 10, { at, turn: [PI / 2, 0, 0] });
      b.paint(METAL).tube([[-0.44, 0.34, s * 0.2], [-0.46, 0, s * 0.2]], 0.013, 6);
      b.tube([[-0.5, 0.58, s * 0.2], [-0.74, 0.7, s * 0.2]], 0.012, 6);
    }
    b.paint({ tint: '#a97b51', surface: 'wood', gloss: 0.3 }).tube([[-0.74, 0.7, -0.24], [-0.74, 0.7, 0.24]], 0.016, 8);
    // Simit in stacks, and on a pole.
    b.paint({ tint: '#b06f34', gloss: 0.3 });
    for (let i = 0; i < 5; i++) {
      for (const [k, q] of [[0, -0.13], [1, 0.12]]) {
        const n = 3 + ((i * 2 + k) % 4);
        for (let j = 0; j < n; j++) b.lathe(SIMIT, 12, { at: [-0.4 + i * 0.2 + sin(j * 2.1 + i) * 0.006, 0.713 + j * 0.036, q + cos(j * 1.7) * 0.006] });
      }
    }
    b.paint(METAL);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.tube([[sx * 0.54, 0.7, sz * 0.26], [sx * 0.54, 1.5, sz * 0.26]], 0.0105, 6);
    b.tube([[-0.54, 1.1, -0.26], [-0.54, 1.1, 0.26], [0.54, 1.1, 0.26], [0.54, 1.1, -0.26], [-0.54, 1.1, -0.26]], 0.006, 4);
    awning(b, 0.66, 0.4, 1.46, 1.66, red, cream);
  });
}

/** A roof of striped cloth over `w` and `d` to both sides, from the height of its edge to that of its ridge along x. */
function awning(b: MeshBuilder, w: number, d: number, low: number, high: number, a: Paint, c: Paint) {
  const n = 9;
  const across = 6;
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [-w + (2 * w * i) / n, -w + (2 * w * (i + 1)) / n];
    b.paint({ ...(i % 2 ? c : a), gloss: 0 });
    b.sheet(1, across, (u, v) => {
      const q = v * 2 - 1;
      return [x0 + (x1 - x0) * u, low + (high - low) * sqrt(1 - q * q * 0.94), d * q];
    }, {}, true);
    // What hangs down ends in a round tongue.
    for (const s of [-1, 1]) {
      b.sheet(4, 2, (u, v) => {
        const k = u * 2 - 1;
        const top = low + (high - low) * sqrt(0.06);
        return [x0 + (x1 - x0) * u, top - v * (0.075 + 0.045 * sqrt(1 - k * k * 0.98)), s * (d + 0.004 + v * 0.012)];
      }, {}, true);
    }
  }
}

/** Two bicycles side by side at a low rail. */
export function bicycles(b: MeshBuilder, x: number, y: number, z: number) {
  standing(b, [x, y, z], 0, () => {
    b.paint(METAL);
    for (const k of [-0.5, 0.5]) b.tube(curve([[k, 0, -0.17], [k, 0.36, -0.17], [k, 0.43, -0.1], [k, 0.43, 0.1], [k, 0.36, 0.17], [k, 0, 0.17]], 12), 0.015, 6);
  });
  bicycle(b, [x - 0.28, y, z - 0.1], PI / 2 + 0.06, '#3f6f73');
  bicycle(b, [x + 0.32, y, z - 0.06], PI / 2 - 0.05, '#c07a3a');
}

/** Looks along +x, leans a little to one side. */
function bicycle(b: MeshBuilder, at: Vec3, turn: number, tint: string) {
  standing(b, at, turn, () => {
    b.frame.multiply(new THREE.Matrix4().makeRotationX(0.12));
    const [r, back, front] = [0.225, -0.38, 0.4];
    for (const c of [back, front]) {
      b.paint({ tint: '#34302e', gloss: 0.2 }).tube(ring(r - 0.012, 22).map(([p, , q]): Vec3 => [c + p, r + q, 0]), 0.0135, 6);
      b.paint({ tint: '#bdb6b0', gloss: 0.7 });
      for (let i = 0; i < 5; i++) b.box(2 * r - 0.03, 0.0035, 0.0035, 0, { at: [c, r, 0], turn: [0, 0, (i * PI) / 5] });
      b.cyl(0.018, 0.018, 0.06, 8, { at: [c, r, -0.03], turn: [PI / 2, 0, 0] }, 0.003);
    }
    const [crank, seat, head, neck]: Vec3[] = [[-0.02, 0.21, 0], [-0.14, 0.56, 0], [0.27, 0.58, 0], [0.295, 0.49, 0]];
    b.paint({ tint, gloss: 0.6 });
    for (const [p, q] of [[crank, seat], [seat, head], [crank, neck], [[back, r, 0] as Vec3, crank], [[back, r, 0] as Vec3, seat]]) b.tube([p, q], 0.0125, 6);
    b.tube(curve([head, neck, [front - 0.015, 0.32, 0], [front, r, 0]], 7), 0.0125, 6);
    b.paint(METAL).tube([seat, [-0.158, 0.63, 0]], 0.009, 6);
    b.tube(curve([[0.24, 0.68, -0.2], [0.29, 0.7, -0.1], [0.262, 0.69, 0], [0.29, 0.7, 0.1], [0.24, 0.68, 0.2]], 12), 0.009, 6);
    b.tube([head, [0.262, 0.69, 0]], 0.0095, 6);
    b.cyl(0.05, 0.05, 0.01, 14, { at: [crank[0], crank[1], 0.024], turn: [PI / 2, 0, 0] }, 0.002);
    b.paint({ tint: '#7a4b34', gloss: 0.35 }).ball(0.058, 12, { at: [-0.165, 0.645, 0], scale: [1.7, 0.42, 1] });
    // A basket for the bread.
    b.paint({ tint: '#a07b4f', surface: 'wicker', gloss: 0.15 }).lathe([[0.066, 0], [0.09, 0.13], [0.096, 0.134], [0.082, 0.13], [0.062, 0.012], [0, 0.01]], 14, { at: [0.375, 0.56, 0], scale: [1, 1, 1.25] });
  });
}

/** Sits by the door and waits for somebody to drop something. */
export function cat(b: MeshBuilder, x: number, y: number, z: number) {
  const fur: Paint = { tint: '#d59b62' };
  const pale: Paint = { tint: '#f1e3d3' };
  standing(b, [x, y, z], 0.75, () => {
    b.paint(fur);
    b.lathe([[0, 0], [0.074, 0.004], [0.092, 0.04], [0.086, 0.1], [0.062, 0.175], [0.04, 0.215], [0, 0.23]], 14, { scale: [0.92, 1, 1.12] });
    b.ball(0.074, 14, { at: [0, 0.258, 0.022], scale: [1.1, 0.92, 0.96] });
    for (const s of [-1, 1]) {
      b.lathe([[0.027, 0], [0.013, 0.027], [0, 0.044]], 7, { at: [s * 0.044, 0.303, 0.014], turn: [0, 0, -s * 0.22], scale: [1, 1, 0.6] });
      b.tube([[s * 0.026, 0.14, 0.07], [s * 0.028, 0.06, 0.088], [s * 0.028, 0.008, 0.094]], 0.0175, 7);
      b.ball(0.04, 9, { at: [s * 0.062, 0.036, 0.03], scale: [0.7, 0.9, 1.2] });
    }
    b.tube(curve([[0.02, 0.02, -0.08], [0.09, 0.022, -0.09], [0.135, 0.022, -0.01], [0.105, 0.024, 0.075]], 10), (k) => 0.02 - 0.007 * k, 7);
    b.paint(pale);
    b.ball(0.046, 10, { at: [0, 0.15, 0.052], scale: [0.86, 1.25, 0.62] });
    b.ball(0.031, 10, { at: [0, 0.24, 0.075], scale: [1.15, 0.78, 0.8] });
    for (const s of [-1, 1]) b.ball(0.019, 8, { at: [s * 0.028, 0.01, 0.103], scale: [1, 0.62, 1.2] });
    b.paint({ tint: '#3a231a', gloss: 0.8 });
    for (const s of [-1, 1]) b.ball(0.0085, 8, { at: [s * 0.031, 0.269, 0.0875], scale: [1, 1.15, 0.55] });
    b.paint({ tint: '#b5694f' }).ball(0.0068, 6, { at: [0, 0.2535, 0.0985], scale: [1.2, 0.8, 0.7] });
  });
}
