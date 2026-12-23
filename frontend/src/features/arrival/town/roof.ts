import { turning, type Point, type Ring } from './map';

/** Roofs over any outline: sloping up from every wall, as on most houses with tiles. */

const cross = ([a, b]: Point, [c, d]: Point, [e, f]: Point) => (c - a) * (f - d) - (d - b) * (e - c);

/** Cuts an outline at its inner corners until no piece has any left. */
export function pieces(ring: Ring, depth = 0): Ring[] {
  const n = ring.length;
  if (n < 4 || depth > 5) return [ring];
  let worst = -0.6;
  let at = -1;
  ring.forEach((p, i) => {
    const a = ring[(i + n - 1) % n];
    const b = ring[(i + 1) % n];
    const lean = cross(a, p, b) / (Math.hypot(p[0] - a[0], p[1] - a[1]) + Math.hypot(b[0] - p[0], b[1] - p[1]) || 1);
    if (lean < worst) {
      worst = lean;
      at = i;
    }
  });
  if (at < 0) return [ring];
  // On along the wall before it, or back along the one after it, whichever is the shorter cut.
  const p = ring[at];
  let best: { far: number; i: number; hit: Point } | null = null;
  for (const from of [ring[(at + n - 1) % n], ring[(at + 1) % n]]) {
    const l = Math.hypot(p[0] - from[0], p[1] - from[1]) || 1;
    const d: Point = [(p[0] - from[0]) / l, (p[1] - from[1]) / l];
    for (let i = 0; i < n; i++) {
      if (i === at || (i + 1) % n === at) continue;
      const [a, b] = [ring[i], ring[(i + 1) % n]];
      const e: Point = [b[0] - a[0], b[1] - a[1]];
      const k = d[0] * e[1] - d[1] * e[0];
      if (Math.abs(k) < 1e-6) continue;
      const w: Point = [a[0] - p[0], a[1] - p[1]];
      const far = (w[0] * e[1] - w[1] * e[0]) / k;
      const on = (w[0] * d[1] - w[1] * d[0]) / k;
      if (far > 0.3 && on >= -1e-6 && on <= 1 + 1e-6 && (!best || far < best.far)) best = { far, i, hit: [p[0] + d[0] * far, p[1] + d[1] * far] };
    }
  }
  if (!best) return [ring];
  const { i, hit } = best;
  const walk = (from: number, to: number) => {
    const out: Ring = [];
    for (let k = from; ; k = (k + 1) % n) {
      out.push(ring[k]);
      if (k === to) return out;
    }
  };
  const clean = (r: Ring) => r.filter((q, k) => { const m = r[(k + 1) % r.length]; return Math.hypot(q[0] - m[0], q[1] - m[1]) > 0.15; });
  return [clean([...walk(at, i), hit]), clean([...walk((i + 1) % n, at), hit])].filter((r) => r.length > 2 && Math.abs(turning(r)) > 2).flatMap((r) => pieces(r, depth + 1));
}

export interface Slope { at: [x: number, z: number, inward: number][] }

/** One slope for each wall of an outline without inner corners: its corners, with how far in from the walls each lies. */
export function slopes(outline: Ring): Slope[] {
  const ring = straight(outline);
  const found = shrunk(ring);
  // Seen from above the slopes are the outline, no more and no less. Where walls hardly turn, that can go wrong: then all of them lean to one tip.
  const seen = found.reduce((sum, { at }) => sum + turning(at.map(([x, z]): Point => [x, z])), 0);
  const all = turning(ring);
  if (Math.abs(seen + all) < Math.abs(all) * 0.01 && found.every(({ at }) => at.every((p) => Number.isFinite(p[0] + p[1] + p[2]) && p[2] > -0.01))) return found;
  const tip = ring.reduce((m, p): Point => [m[0] + p[0] / ring.length, m[1] + p[1] / ring.length], [0, 0] as Point);
  const inward = ring.reduce((least, a, i) => {
    const b = ring[(i + 1) % ring.length];
    return Math.min(least, Math.abs(cross(a, b, tip)) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1));
  }, Infinity);
  return ring.map((a, i) => { const b = ring[(i + 1) % ring.length]; return { at: [[a[0], a[1], 0], [tip[0], tip[1], inward], [b[0], b[1], 0]] }; });
}

/** Without the corners at which a wall goes on nearly straight. */
function straight(ring: Ring): Ring {
  const out = ring.filter((p, i) => {
    const [a, b] = [ring[(i + ring.length - 1) % ring.length], ring[(i + 1) % ring.length]];
    return Math.abs(cross(a, p, b)) > 0.035 * Math.hypot(p[0] - a[0], p[1] - a[1]) * Math.hypot(b[0] - p[0], b[1] - p[1]);
  });
  return out.length > 2 ? out : ring;
}

function shrunk(ring: Ring): Slope[] {
  const n = ring.length;
  // n·p - t = c: the line of a wall that has moved inward by t.
  const walls = ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [x, z] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    return { x, z, c: x * a[0] + z * a[1], left: [[a[0], a[1], 0]] as [number, number, number][], right: [[b[0], b[1], 0]] as [number, number, number][] };
  });
  type Wall = (typeof walls)[number];
  const meet = (a: Wall, b: Wall, c: Wall): [number, number, number] | null => {
    const det = (p: number[], q: number[], r: number[]) => p[0] * (q[1] * r[2] - q[2] * r[1]) - q[0] * (p[1] * r[2] - p[2] * r[1]) + r[0] * (p[1] * q[2] - p[2] * q[1]);
    const X = [a.x, b.x, c.x];
    const Z = [a.z, b.z, c.z];
    const T = [-1, -1, -1];
    const C = [a.c, b.c, c.c];
    const d = det(X, Z, T);
    if (Math.abs(d) < 1e-7) return null;
    return [det(C, Z, T) / d, det(X, C, T) / d, det(X, Z, C) / d];
  };
  const live = [...walls];
  let now = 0;
  while (live.length > 2) {
    let next: { i: number; at: [number, number, number] } | null = null;
    live.forEach((w, i) => {
      const at = meet(live[(i + live.length - 1) % live.length], w, live[(i + 1) % live.length]);
      if (at && at[2] >= now - 1e-4 && (!next || at[2] < next.at[2])) next = { i, at };
    });
    if (!next) break;
    const { i, at } = next as { i: number; at: [number, number, number] };
    now = at[2];
    live[(i + live.length - 1) % live.length].right.push(at);
    live[(i + 1) % live.length].left.push(at);
    live[i].left.push(at);
    live.splice(i, 1);
  }
  return walls.map((w) => {
    const all = [...w.left, ...[...w.right].reverse()];
    return { at: all.filter((p, i) => { const q = all[(i + 1) % all.length]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 0.02; }) };
  });
}

/** Moves every wall outward by `by` (inward below 0); corners stay sharp. */
export function moved(ring: Ring, by: number): Ring {
  const n = ring.length;
  return ring.map((p, i) => {
    const a = ring[(i + n - 1) % n];
    const b = ring[(i + 1) % n];
    const out = ([x0, z0]: Point, [x1, z1]: Point): Point => { const l = Math.hypot(x1 - x0, z1 - z0) || 1; return [(z1 - z0) / l, -(x1 - x0) / l]; };
    const [u, v] = [out(a, p), out(p, b)];
    const k = 1 + u[0] * v[0] + u[1] * v[1];
    // Around a very sharp corner a wall would run off.
    const m = by / Math.max(0.35, k);
    return [p[0] + (u[0] + v[0]) * m, p[1] + (u[1] + v[1]) * m];
  });
}
