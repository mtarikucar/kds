/**
 * Where one can walk on a storey: a grid of the free floor and the shortest
 * way across it. The figures use it today; a serving robot will need the same
 * map. Pure maths, in metres.
 */
export type Spot = [x: number, z: number];

const CELL = 0.2;
const DIAGONAL = Math.SQRT2;

export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  private blocked: Uint8Array;

  constructor(readonly width: number, readonly depth: number) {
    this.cols = Math.max(1, Math.ceil(width / CELL));
    this.rows = Math.max(1, Math.ceil(depth / CELL));
    this.blocked = new Uint8Array(this.cols * this.rows);
  }

  /** Blocks everything outside of these rooms. */
  keepTo(rooms: { x0: number; z0: number; x1: number; z1: number }[]) {
    this.each(0, 0, this.width, this.depth, (i, x, z) => {
      if (!rooms.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)) this.blocked[i] = 1;
    });
  }

  /** Blocks a box turned by `angle` (clockwise on the plan), grown by `margin`. */
  block(cx: number, cz: number, w: number, d: number, angle: number, margin: number) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const reach = Math.hypot(w, d) / 2 + margin;
    this.each(cx - reach, cz - reach, cx + reach, cz + reach, (i, x, z) => {
      const dx = x - cx;
      const dz = z - cz;
      if (Math.abs(dx * c + dz * s) <= w / 2 + margin && Math.abs(-dx * s + dz * c) <= d / 2 + margin) this.blocked[i] = 1;
    });
  }

  /** Opens a round patch again, e.g. a doorway in a wall. */
  clear(cx: number, cz: number, radius: number) {
    this.each(cx - radius, cz - radius, cx + radius, cz + radius, (i, x, z) => {
      if (Math.hypot(x - cx, z - cz) <= radius) this.blocked[i] = 0;
    });
  }

  private each(x0: number, z0: number, x1: number, z1: number, run: (index: number, x: number, z: number) => void) {
    const from = (n: number) => Math.max(0, Math.floor(n / CELL));
    for (let r = from(z0); r <= Math.min(this.rows - 1, Math.floor(z1 / CELL)); r++) {
      for (let c = from(x0); c <= Math.min(this.cols - 1, Math.floor(x1 / CELL)); c++) {
        run(r * this.cols + c, (c + 0.5) * CELL, (r + 0.5) * CELL);
      }
    }
  }

  private indexOf(x: number, z: number): number {
    const c = Math.min(this.cols - 1, Math.max(0, Math.floor(x / CELL)));
    const r = Math.min(this.rows - 1, Math.max(0, Math.floor(z / CELL)));
    return r * this.cols + c;
  }

  private spotOf(i: number): Spot {
    return [((i % this.cols) + 0.5) * CELL, (Math.floor(i / this.cols) + 0.5) * CELL];
  }

  free(x: number, z: number): boolean {
    return x >= 0 && z >= 0 && x <= this.width && z <= this.depth && !this.blocked[this.indexOf(x, z)];
  }

  /** Closest free spot, or null in a room without any. */
  nearest(x: number, z: number): Spot | null {
    let best = -1;
    let least = Infinity;
    for (let i = 0; i < this.blocked.length; i++) {
      if (this.blocked[i]) continue;
      const [cx, cz] = this.spotOf(i);
      const d = (cx - x) ** 2 + (cz - z) ** 2;
      if (d < least) {
        least = d;
        best = i;
      }
    }
    return best < 0 ? null : this.spotOf(best);
  }

  /** Is the straight line between two spots free? */
  private clearLine(a: Spot, b: Spot): boolean {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL / 2));
    for (let i = 0; i <= n; i++) {
      if (this.blocked[this.indexOf(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)]) return false;
    }
    return true;
  }

  /** Shortest way (A*), pulled straight where the floor allows it. Null when there is none. */
  path(from: Spot, to: Spot): Spot[] | null {
    const a = this.nearest(...from);
    const b = this.nearest(...to);
    if (!a || !b) return null;
    const start = this.indexOf(...a);
    const goal = this.indexOf(...b);
    const { cols, rows } = this;
    const cost = new Float32Array(cols * rows).fill(Infinity);
    const came = new Int32Array(cols * rows).fill(-1);
    const closed = new Uint8Array(cols * rows);
    const guess = (i: number) => {
      const dx = Math.abs((i % cols) - (goal % cols));
      const dy = Math.abs(Math.floor(i / cols) - Math.floor(goal / cols));
      return Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy);
    };
    // A binary heap of [estimate, cell].
    const heap: [number, number][] = [[guess(start), start]];
    const push = (item: [number, number]) => {
      heap.push(item);
      for (let i = heap.length - 1; i > 0; ) {
        const up = (i - 1) >> 1;
        if (heap[up][0] <= heap[i][0]) break;
        [heap[up], heap[i]] = [heap[i], heap[up]];
        i = up;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ; ) {
          let least = i;
          for (const k of [2 * i + 1, 2 * i + 2]) if (k < heap.length && heap[k][0] < heap[least][0]) least = k;
          if (least === i) break;
          [heap[least], heap[i]] = [heap[i], heap[least]];
          i = least;
        }
      }
      return top[1];
    };
    cost[start] = 0;
    while (heap.length) {
      const i = pop();
      if (i === goal) break;
      if (closed[i]) continue;
      closed[i] = 1;
      const c = i % cols;
      const r = Math.floor(i / cols);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if ((!dr && !dc) || c + dc < 0 || c + dc >= cols || r + dr < 0 || r + dr >= rows) continue;
          const j = i + dr * cols + dc;
          if (this.blocked[j]) continue;
          // No squeezing between two corners that touch.
          if (dr && dc && (this.blocked[i + dc] || this.blocked[i + dr * cols])) continue;
          const next = cost[i] + (dr && dc ? DIAGONAL : 1);
          if (next < cost[j]) {
            cost[j] = next;
            came[j] = i;
            push([next + guess(j), j]);
          }
        }
      }
    }
    if (start !== goal && came[goal] < 0) return null;
    const cells: Spot[] = [];
    for (let i = goal; i >= 0; i = came[i]) cells.unshift(this.spotOf(i));

    const way: Spot[] = [cells[0]];
    for (let at = 0; at < cells.length - 1; ) {
      let far = cells.length - 1;
      while (far > at + 1 && !this.clearLine(cells[at], cells[far])) far--;
      way.push(cells[far]);
      at = far;
    }
    return way;
  }
}
