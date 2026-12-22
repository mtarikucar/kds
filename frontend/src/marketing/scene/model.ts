/**
 * The rules of the little restaurant on the public pages: what each table is
 * waiting for, what is on its bill, and what one tap does. Pure and free of
 * three.js, so it is tested without a graphics card and the page can show the
 * same numbers when the 3D view cannot run.
 */

export type TableState = 'empty' | 'coming' | 'order' | 'kitchen' | 'eating' | 'bill';
export type TableShape = 'rect' | 'round' | 'duo';

export interface OrderLine {
  name: string;
  qty: number;
  price: number;
}

export interface SceneTable {
  no: number;
  x: number;
  z: number;
  shape: TableShape;
  seats: number;
  state: TableState;
  lines: OrderLine[];
  /** Seconds spent in the current state. */
  since: number;
}

/** Position in metres; the hall is 14 × 10 with a 14 × 4 terrace in front. */
const LAYOUT: [number, number, TableShape, number][] = [
  [-5.4, 0.3, 'rect', 4], [-2.5, 0.3, 'round', 4], [2.5, 0.3, 'rect', 4], [5.4, 0.3, 'round', 4],
  [-5.4, 3.3, 'round', 4], [-2.5, 3.3, 'rect', 4], [2.5, 3.3, 'round', 4], [5.4, 3.3, 'rect', 4],
  [-5, 7.35, 'duo', 2], [-2.5, 7.35, 'duo', 2], [2.5, 7.35, 'duo', 2], [5, 7.35, 'duo', 2],
];

const MENU: [string, number][] = [
  ['Kuzu tandır', 620], ['Fırın pide', 340], ['Humus', 180], ['Izgara levrek', 590],
  ['Çoban salata', 190], ['Mercimek çorbası', 140], ['Künefe', 260], ['Ayran', 70],
  ['Limonata', 110], ['Türk kahvesi', 95],
];

const OPENING: TableState[] = [
  'eating', 'bill', 'order', 'eating', 'empty', 'order', 'eating', 'empty', 'eating', 'empty', 'bill', 'empty',
];

export const seated = (t: SceneTable) => t.state !== 'empty' && t.state !== 'coming';
export const waiting = (t: SceneTable) => t.state === 'order' || t.state === 'bill';
export const totalOf = (t: Pick<SceneTable, 'lines'>) => t.lines.reduce((sum, l) => sum + l.qty * l.price, 0);
export const formatTl = (n: number) => `${n.toLocaleString('tr-TR')} TL`;

/** Repeatable randomness: every visitor meets the same opening scene. */
export function createRandom(seed = 7) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function makeOrder(random: () => number, seats: number): OrderLine[] {
  const left = [...MENU];
  const count = seats > 2 ? 4 : 3;
  return Array.from({ length: count }, () => {
    const [name, price] = left.splice(Math.floor(random() * left.length), 1)[0];
    return { name, price, qty: 1 + Math.floor(random() * Math.min(3, seats)) };
  });
}

export interface Restaurant {
  tables: SceneTable[];
  /** Taken today. */
  till: number;
}

export function openRestaurant(random: () => number, state?: TableState): Restaurant {
  return {
    till: 8460,
    tables: LAYOUT.map(([x, z, shape, seats], i) => ({
      no: i + 1, x, z, shape, seats, state: state ?? OPENING[i], lines: makeOrder(random, seats), since: 0,
    })),
  };
}

/** What the visitor's tap does at a table that waits for something. */
export function serve(r: Restaurant, no: number): 'sent' | 'paid' | null {
  const t = r.tables.find((x) => x.no === no);
  if (!t) return null;
  if (t.state === 'order') {
    t.state = 'kitchen';
    t.since = 0;
    return 'sent';
  }
  if (t.state === 'bill') {
    r.till += totalOf(t);
    t.state = 'empty';
    t.since = 0;
    return 'paid';
  }
  return null;
}
