import type { Point } from './map';

/** Things by where they are: who asks about a place hears only of what is near it. */
export class Cells<T> {
  private cells = new Map<number, T[]>();

  /** `size`: metres from one side of a cell to the other. */
  constructor(private size: number) {}

  private key = (i: number, j: number) => (i + 512) * 1024 + j + 512;

  /** `at`: its corners; it is known up to `more` metres around them. */
  put(thing: T, at: Point[], more = 0) {
    const cell = (v: number) => Math.floor(v / this.size);
    const xs = at.map((p) => p[0]);
    const zs = at.map((p) => p[1]);
    for (let i = cell(Math.min(...xs) - more); i <= cell(Math.max(...xs) + more); i++) for (let j = cell(Math.min(...zs) - more); j <= cell(Math.max(...zs) + more); j++) {
      const list = this.cells.get(this.key(i, j));
      if (list) list.push(thing);
      else this.cells.set(this.key(i, j), [thing]);
    }
  }

  at([x, z]: Point): readonly T[] {
    return this.cells.get(this.key(Math.floor(x / this.size), Math.floor(z / this.size))) ?? [];
  }
}

/** Metres from a place to the line between two others. */
export function toLine([x, z]: Point, [a, b]: Point, [c, d]: Point): number {
  const [u, v] = [c - a, d - b];
  const k = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1)));
  return Math.hypot(x - a - u * k, z - b - v * k);
}
