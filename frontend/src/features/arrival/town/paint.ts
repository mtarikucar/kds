import { COVER, ROAD, type Point, type Ring, type TownMap } from './map';

/** The ground from straight above: streets, squares, lawns. One picture that lies over the hills. */

const COVERS: Record<number, string> = {
  [COVER.grass]: '#a3b077', [COVER.park]: '#96a869', [COVER.wood]: '#869b60', [COVER.sport]: '#8fa67c',
  [COVER.plaza]: '#ddd3c6', [COVER.parking]: '#b3aaa2', [COVER.platform]: '#d2c8bc', [COVER.bare]: '#cbb79b', [COVER.water]: '#7fa3a2',
};
const EDGES: Record<number, string> = { [COVER.sport]: '#e9e6dc', [COVER.plaza]: '#cbbfb0', [COVER.water]: '#d8cfc3' };
const BASE = '#cabfb3';
const KERB = '#ddd4c9';
const WAY: Record<number, string> = {
  [ROAD.main]: '#918b87', [ROAD.street]: '#a19a95', [ROAD.lane]: '#b5aaa0', [ROAD.foot]: '#d6cabc', [ROAD.steps]: '#cfc3b5',
};

/** `size`: points along one side; `reach`: metres from the middle to an edge of the picture; `mid`: what is in the middle. */
export function paintGround(map: TownMap, size: number, reach: number, mid: Point = [0, 0]): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d', { alpha: false })!;
  const k = size / (2 * reach);
  g.setTransform(k, 0, 0, k, (reach - mid[0]) * k, (reach - mid[1]) * k);
  g.fillStyle = BASE;
  g.fillRect(mid[0] - reach, mid[1] - reach, 2 * reach, 2 * reach);
  const path = (r: Ring, close = false) => {
    r.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    if (close) g.closePath();
  };
  for (const { kind, at } of map.covers) {
    g.beginPath();
    for (const r of at) path(r, true);
    g.fillStyle = COVERS[kind] ?? BASE;
    g.fill('evenodd');
    const edge = EDGES[kind];
    if (edge) {
      g.lineWidth = 0.6;
      g.strokeStyle = edge;
      g.stroke();
    }
  }
  const stroke = (kinds: readonly number[], width: (w: number, kind: number) => number, color: (kind: number) => string, dash: number[] = [], cap: CanvasLineCap = 'round') => {
    g.lineJoin = 'round';
    g.lineCap = cap;
    g.setLineDash(dash);
    for (const r of map.roads) {
      if (!kinds.includes(r.kind)) continue;
      g.beginPath();
      path(r.at);
      g.lineWidth = width(r.width, r.kind);
      g.strokeStyle = color(r.kind);
      g.stroke();
    }
    g.setLineDash([]);
  };
  const driven = [ROAD.lane, ROAD.street, ROAD.main];
  stroke([ROAD.foot], (w) => w + 0.5, () => '#c3b6a7');
  stroke([ROAD.foot], (w) => w, () => WAY[ROAD.foot]);
  stroke(driven, (w, kind) => w + (kind === ROAD.lane ? 1.6 : 4.4), () => '#bdb1a4');
  stroke(driven, (w, kind) => w + (kind === ROAD.lane ? 1.1 : 3.8), () => KERB);
  for (const kind of driven) stroke([kind], (w) => w, () => WAY[kind]);
  // Steps: a line for every one of them.
  stroke([ROAD.steps], (w) => w + 0.4, () => '#b9ab9b');
  stroke([ROAD.steps], (w) => w, () => '#dccfc0', [0.55, 0.3], 'butt');
  // Rails in a bed of slabs.
  stroke([ROAD.tram], (w) => w, () => '#b9aea3', [], 'butt');
  for (const side of [2.05, 1.15]) stroke([ROAD.tram], () => side, () => (side > 2 ? '#6d6764' : '#b9aea3'), [], 'butt');
  stroke([ROAD.rail], (w) => w + 1.4, () => '#a59a90', [], 'butt');
  stroke([ROAD.rail], () => 1.8, () => '#746d69', [], 'butt');
  stroke([ROAD.rail], () => 1.3, () => '#a59a90', [], 'butt');
  // Lanes and crossings.
  g.lineCap = 'butt';
  g.setLineDash([3, 4.5]);
  for (const r of map.roads) {
    if (r.kind !== ROAD.main || r.width < 6) continue;
    g.beginPath();
    path(r.at);
    g.lineWidth = 0.22;
    g.strokeStyle = '#ece7df';
    g.stroke();
  }
  g.setLineDash([]);
  g.fillStyle = '#f1ece4';
  for (const { at: [x, z], angle, width } of map.crossings) {
    g.save();
    g.translate(x, z);
    g.rotate(angle);
    for (let v = -width / 2 + 0.45; v < width / 2 - 0.3; v += 1.05) g.fillRect(-1.6, v, 3.2, 0.55);
    g.restore();
  }
  return canvas;
}

/** Light of the street lamps in the evening: a soft pool under each of them. */
export function paintGlow(map: TownMap, size: number, reach: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d', { alpha: false })!;
  const k = size / (2 * reach);
  g.setTransform(k, 0, 0, k, reach * k, reach * k);
  g.fillStyle = '#000';
  g.fillRect(-reach, -reach, 2 * reach, 2 * reach);
  const pool = document.createElement('canvas');
  pool.width = pool.height = 64;
  const p = pool.getContext('2d')!;
  const round = p.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, a] of [[0, 1], [0.18, 0.72], [0.45, 0.27], [0.75, 0.06], [1, 0]]) round.addColorStop(at, `rgba(255,186,112,${a})`);
  p.fillStyle = round;
  p.fillRect(0, 0, 64, 64);
  g.globalCompositeOperation = 'lighter';
  const EVERY: Record<number, [every: number, wide: number, strong: number]> = {
    [ROAD.main]: [23, 21, 0.85], [ROAD.street]: [21, 15, 0.66], [ROAD.lane]: [19, 12, 0.6], [ROAD.foot]: [24, 10, 0.42], [ROAD.steps]: [14, 9, 0.5],
  };
  for (const { kind, width, at } of map.roads) {
    const lamp = EVERY[kind];
    if (!lamp) continue;
    const [every, wide, strong] = lamp;
    let left = every * 0.4;
    let side = 1;
    at.forEach((a, i) => {
      const b = at[i + 1];
      if (!b) return;
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let s = left;
      for (; s < long; s += every) {
        side = -side;
        const [u, v] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
        const aside = (side * width) / 2;
        g.globalAlpha = strong;
        g.drawImage(pool, a[0] + u * s - v * aside - wide, a[1] + v * s + u * aside - wide, 2 * wide, 2 * wide);
      }
      left = s - long;
    });
  }
  return canvas;
}
