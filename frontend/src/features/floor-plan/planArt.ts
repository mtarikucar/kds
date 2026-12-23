import { FloorElementType, TableShape, TableStatus, type FloorMaterial, type FloorPlanTable } from '../../types';
import { computeSeatPositions, seatOutward } from './geometry';
import { GREENS, type FurniturePalette } from './palette';
import { hashOf, randomFrom } from './surfacePaint';
import { guestLook, takenSeats, type Seat } from './venue3d/life';

/**
 * The 2D plan, drawn from straight above: the same furniture, colours and
 * guests as the 3D venue. Every function draws one thing in its own frame:
 * (0, 0) is its top-left corner, `u` is the number of plan units in a metre.
 * Shadows are plain translucent shapes, because a blur on every chair makes
 * panning crawl.
 */
type G = CanvasRenderingContext2D;

export const STATUS_TONE: Record<TableStatus, string> = {
  [TableStatus.AVAILABLE]: '#10b981',
  [TableStatus.OCCUPIED]: '#ef4444',
  [TableStatus.RESERVED]: '#f59e0b',
};
export const SELECTED_TONE = '#0ea5e9';
export const INK = '#2c1226';
const CHINA = '#fbf8f2';
/** Joinery, steel and enamel, as in the 3D view. */
const FRAME = '#fbfaf7';
const EDGE = '#bfb6a9';
const STEEL = '#d3d5d4';
const FRONT = '#f3f0ea';
/** Darkness under things. */
const SHADE = '#3a2a22';

function box(g: G, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
}
function disc(g: G, x: number, y: number, r: number) {
  g.beginPath();
  g.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
}
function fill(g: G, tone: string, alpha = 1) {
  g.globalAlpha = alpha;
  g.fillStyle = tone;
  g.fill();
  g.globalAlpha = 1;
}
function line(g: G, tone: string, width: number, alpha = 1) {
  g.globalAlpha = alpha;
  g.strokeStyle = tone;
  g.lineWidth = width;
  g.stroke();
  g.globalAlpha = 1;
}
/** Two soft steps of darkness, down and to the left: the sun of the 3D view. */
function shadow(g: G, u: number, height: number, shape: (dx: number, dy: number, grow: number) => void) {
  const d = height * u;
  shape(-d * 0.55, d * 0.5, 0.02 * u);
  fill(g, SHADE, 0.09);
  shape(-d * 0.3, d * 0.3, 0);
  fill(g, SHADE, 0.13);
}

const mix = (hex: string, other: number, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const part = (shift: number) => Math.round(((n >> shift) & 255) * (1 - k) + other * k);
  return `rgb(${part(16)},${part(8)},${part(0)})`;
};
const lighter = (hex: string, k: number) => mix(hex, 255, k);
const darker = (hex: string, k: number) => mix(hex, 0, k);

/* ---------- tables ---------- */

function chair(g: G, u: number, p: FurniturePalette) {
  // The guest looks towards -y; the back of the chair is at +y.
  const s = 0.42 * u;
  shadow(g, u, 0.13, (dx, dy, grow) => box(g, -s / 2 + dx - grow, -s / 2 + dy - grow, s + 2 * grow, s * 1.06 + 2 * grow, 0.08 * u));
  box(g, -s / 2, -s / 2, s, s * 0.96, 0.09 * u);
  fill(g, p.chair);
  box(g, -s / 2 + 0.05 * u, -s / 2 + 0.04 * u, s - 0.1 * u, s * 0.62, 0.06 * u);
  fill(g, lighter(p.chair, 0.14));
  box(g, -s / 2 - 0.01 * u, s * 0.32, s + 0.02 * u, 0.1 * u, 0.05 * u);
  fill(g, darker(p.chair, 0.28));
}

function person(g: G, u: number, random: () => number) {
  const look = guestLook(random);
  // Arms reach for the table.
  g.lineCap = 'round';
  for (const side of [-1, 1]) {
    g.beginPath();
    g.moveTo(side * 0.2 * u, 0.02 * u);
    g.lineTo(side * 0.15 * u, -0.2 * u);
    line(g, look.wear === 'tee' ? look.skin : look.top, 0.085 * u);
    disc(g, side * 0.145 * u, -0.23 * u, 0.045 * u);
    fill(g, look.skin);
  }
  g.beginPath();
  g.ellipse(0, 0.03 * u, 0.245 * u, 0.135 * u, 0, 0, Math.PI * 2);
  fill(g, look.top);
  g.beginPath();
  g.ellipse(0, 0.0, 0.2 * u, 0.085 * u, 0, 0, Math.PI * 2);
  fill(g, '#ffffff', 0.12);
  disc(g, 0, -0.045 * u, 0.112 * u);
  fill(g, look.skin);
  disc(g, 0, -0.005 * u, 0.118 * u);
  fill(g, look.hair);
  if (look.hairStyle === 'bun') {
    disc(g, 0, 0.12 * u, 0.055 * u);
    fill(g, look.hair);
  } else if (look.hairStyle === 'long' || look.hairStyle === 'bob') {
    g.beginPath();
    g.ellipse(0, 0.07 * u, 0.11 * u, 0.1 * u, 0, 0, Math.PI * 2);
    fill(g, look.hair);
  }
}

const FOOD = ['#c96a35', '#7f9e4c', '#d9a05a', '#a8452f'];

function plate(g: G, u: number, n: number) {
  disc(g, -0.012 * u, 0.015 * u, 0.132 * u);
  fill(g, SHADE, 0.18);
  disc(g, 0, 0, 0.125 * u);
  fill(g, CHINA);
  disc(g, 0, 0, 0.09 * u);
  line(g, '#e2dacd', 0.012 * u);
  g.beginPath();
  g.ellipse(0.012 * u, 0, 0.066 * u, 0.054 * u, n, 0, Math.PI * 2);
  fill(g, FOOD[n % FOOD.length]);
  disc(g, -0.042 * u, 0.028 * u, 0.03 * u);
  fill(g, FOOD[(n + 1) % FOOD.length]);
  disc(g, 0.175 * u, -0.06 * u, 0.036 * u);
  fill(g, ['#f7d774', '#ffffff', '#e6733a'][n % 3], 0.92);
  disc(g, 0.175 * u, -0.06 * u, 0.036 * u);
  line(g, '#ffffff', 0.008 * u, 0.8);
}

/** Light around a table: its status, and whether it is the chosen one. */
function ring(g: G, w: number, h: number, round: boolean, u: number, tone: string, strength: number) {
  const pad = 0.46 * u;
  const shape = (grow: number) => (round ? disc(g, w / 2, h / 2, Math.min(w, h) / 2 + pad + grow) : box(g, -pad - grow, -pad - grow, w + 2 * (pad + grow), h + 2 * (pad + grow), 0.34 * u + grow));
  for (const [grow, alpha] of [[0.16, 0.08], [0.09, 0.12], [0.04, 0.16]] as const) {
    shape(grow * u);
    fill(g, tone, alpha * (0.35 + strength));
  }
  shape(0);
  fill(g, tone, 0.05 + 0.32 * strength);
  shape(-0.025 * u);
  line(g, tone, 0.05 * u, 0.95);
}

export function drawTable(g: G, table: FloorPlanTable, u: number, p: FurniturePalette, selected: boolean) {
  const { width: w, height: h, tableShape, status } = table;
  const round = tableShape === TableShape.ROUND;
  const busy = status === TableStatus.OCCUPIED;
  ring(g, w, h, round, u, selected ? SELECTED_TONE : STATUS_TONE[status] ?? STATUS_TONE[TableStatus.AVAILABLE], selected ? 1 : busy ? 0.75 : status === TableStatus.RESERVED ? 0.6 : 0);

  // Seats are laid out in centimetres, like in 3D.
  const cm = u / 100;
  const seats: (Seat & { ox: number; oy: number })[] = computeSeatPositions(tableShape, w / cm, h / cm, Math.min(table.capacity, 40)).map((s) => {
    const [ox, oy] = seatOutward(tableShape, w / cm, h / cm, s);
    return { x: s.x * cm + ox * 0.1 * u, z: s.y * cm + oy * 0.1 * u, heading: Math.atan2(ox, -oy) + Math.PI, ox, oy };
  });
  const at = (s: Seat, draw: () => void) => {
    g.save();
    g.translate(s.x, s.z);
    g.rotate(s.heading);
    draw();
    g.restore();
  };
  for (const s of seats) at(s, () => chair(g, u, p));

  // Table top.
  const top = (dx: number, dy: number, grow: number) =>
    round ? disc(g, w / 2 + dx, h / 2 + dy, Math.min(w, h) / 2 + grow) : box(g, dx - grow, dy - grow, w + 2 * grow, h + 2 * grow, 0.07 * u);
  shadow(g, u, 0.24, top);
  top(0, 0, 0);
  fill(g, p.wood);
  top(0, 0, -0.045 * u);
  fill(g, lighter(p.wood, 0.13));
  g.save();
  top(0, 0, -0.045 * u);
  g.clip();
  g.beginPath();
  const step = 0.17 * u;
  for (let y = step; y < h; y += step) {
    g.moveTo(0, y);
    g.lineTo(w, y);
  }
  line(g, p.wood, 0.012 * u, 0.55);
  g.restore();

  const taken = busy ? takenSeats({ id: table.id, seats }, table.capacity) : [];
  if (busy && table.activeOrderCount > 0) {
    taken.forEach((s, i) => {
      const o = s as (typeof seats)[number];
      const inset = 0.2 * u;
      let x = s.x;
      let y = s.z;
      if (round) {
        const r = Math.max(0.1 * u, Math.min(w, h) / 2 - inset);
        x = w / 2 + o.ox * r;
        y = h / 2 + o.oy * r;
      } else {
        x = Math.min(w - inset, Math.max(inset, x));
        y = Math.min(h - inset, Math.max(inset, y));
      }
      at({ x, z: y, heading: s.heading }, () => plate(g, u, i + table.number.length));
    });
  }
  taken.forEach((s, i) => at(s, () => person(g, u, randomFrom(hashOf(`${table.id}:${i}`)))));
}

/* ---------- walls and furniture ---------- */

interface Art {
  type: FloorElementType;
  w: number;
  h: number;
  u: number;
  p: FurniturePalette;
  wall: string;
  /** Counters: +1 when the guests stand below (+y of its long side), else -1. */
  guest: 1 | -1;
  fill?: string;
  /** A low wall round a garden: a planter with a hedge. */
  hedge?: boolean;
  seed: string;
}

export function drawElement(g: G, a: Art) {
  const { type, w, h, u, p, wall } = a;
  switch (type) {
    case FloorElementType.WALL: {
      if (a.hedge) {
        hedge(g, w, h, u, a.seed);
        return;
      }
      shadow(g, u, 0.42, (dx, dy, grow) => box(g, dx - grow, dy - grow, w + 2 * grow, h + 2 * grow, 0.02 * u));
      // Cut through: white inside, the colour of the paint around it.
      box(g, 0, 0, w, h, 0.015 * u);
      fill(g, darker(wall, 0.24));
      box(g, 0.022 * u, 0.022 * u, w - 0.044 * u, h - 0.044 * u, 0.01 * u);
      fill(g, '#ffffff');
      return;
    }
    case FloorElementType.WINDOW: {
      box(g, 0, 0, w, h, 0.01 * u);
      fill(g, EDGE);
      box(g, 0.02 * u, 0.02 * u, w - 0.04 * u, h - 0.04 * u, 0);
      fill(g, FRAME);
      box(g, 0.06 * u, h * 0.26, w - 0.12 * u, h * 0.48, 0);
      fill(g, '#bcd6e0');
      const n = Math.max(1, Math.round(w / (0.8 * u)));
      g.beginPath();
      for (let i = 1; i < n; i++) {
        g.moveTo((w * i) / n, 0.02 * u);
        g.lineTo((w * i) / n, h - 0.02 * u);
      }
      line(g, FRAME, 0.05 * u);
      return;
    }
    case FloorElementType.DOOR: {
      // The sill reaches as far as the wall (or the hedge) it interrupts.
      const sill = a.hedge ? Math.max(0, 0.42 * u - h) / 2 : 0.01 * u;
      box(g, 0, -sill, w, h + 2 * sill, 0);
      fill(g, lighter(p.wood, 0.2));
      for (const x of [0, w - 0.06 * u]) {
        box(g, x, -0.03 * u, 0.06 * u, h + 0.06 * u, 0.01 * u);
        fill(g, darker(p.wood, 0.25));
      }
      // One leaf, or two for a wide door, swung into the room.
      const leaves = w > 1.4 * u ? 2 : 1;
      const leaf = (w - 0.12 * u) / leaves;
      const s = -a.guest;
      const y = s < 0 ? h : 0;
      for (let i = 0; i < leaves; i++) {
        const hinge = i ? w - 0.06 * u : 0.06 * u;
        const dir = i ? -1 : 1;
        g.beginPath();
        g.moveTo(hinge, y);
        g.arc(hinge, y, leaf, dir > 0 ? 0 : Math.PI, s < 0 ? Math.PI / 2 : -Math.PI / 2, (dir > 0) === (s > 0));
        g.closePath();
        fill(g, p.wood, 0.2);
        line(g, darker(p.wood, 0.25), 0.02 * u, 0.7);
        box(g, hinge - (dir < 0 ? 0.05 * u : 0), s < 0 ? y : y - leaf, 0.05 * u, leaf, 0.02 * u);
        fill(g, darker(p.wood, 0.1));
      }
      return;
    }
    case FloorElementType.BAR:
      along(g, w, h, a.guest, (len, dep) => bar(g, len, dep, u, p));
      return;
    case FloorElementType.KITCHEN:
      kitchen(g, w, h, u, p);
      return;
    case FloorElementType.PLANT: {
      const r = Math.min(w, h) / 2;
      const random = randomFrom(hashOf(a.seed));
      const cx = w / 2;
      const cy = h / 2;
      shadow(g, u, 0.3, (dx, dy, grow) => disc(g, cx + dx, cy + dy, r * 1.15 + grow));
      disc(g, cx, cy, r * 0.8);
      fill(g, '#f1ede6');
      for (let i = 0; i < 13; i++) {
        const t = i * 2.4;
        const q = r * 0.95 * Math.sqrt((13 - i) / 13);
        disc(g, cx + Math.cos(t) * q * 0.8, cy + Math.sin(t) * q * 0.8, r * (0.36 + random() * 0.1));
        fill(g, darker(GREENS[i % GREENS.length], i < 5 ? 0.18 : 0));
        disc(g, cx + Math.cos(t) * q * 0.8 + r * 0.08, cy + Math.sin(t) * q * 0.8 - r * 0.1, r * 0.18);
        fill(g, '#d8ecb8', i < 5 ? 0.12 : 0.26);
      }
      return;
    }
    case FloorElementType.DECOR: {
      // A woven rug: plain, with two lines along its edge.
      const m = Math.min(w, h);
      box(g, -0.01 * u, 0.015 * u, w, h, 0.05 * u);
      fill(g, SHADE, 0.12);
      box(g, 0, 0, w, h, 0.05 * u);
      fill(g, p.rug);
      for (const [k, wide] of [[0.07, 0.03], [0.13, 0.012]] as const) {
        box(g, m * k, m * k, w - 2 * m * k, h - 2 * m * k, 0.03 * u);
        line(g, lighter(p.rug, 0.62), m * wide, 0.85);
      }
      return;
    }
    case FloorElementType.STAIRS: {
      const tall = h >= w;
      const run = tall ? h : w;
      const wide = tall ? w : h;
      g.save();
      if (!tall) {
        g.translate(w, 0);
        g.rotate(Math.PI / 2);
      }
      shadow(g, u, 0.3, (dx, dy, grow) => box(g, dx - grow, dy - grow, wide + 2 * grow, run + 2 * grow, 0.03 * u));
      const n = Math.max(5, Math.round(run / (0.29 * u)));
      for (let i = 0; i < n; i++) {
        // Lighter with every step: the flight climbs towards the back.
        box(g, 0, (run * i) / n, wide, run / n + 0.5, 0);
        fill(g, mix(p.wood, 255, 0.34 * (1 - i / n)));
        box(g, 0, (run * (i + 1)) / n - 0.035 * u, wide, 0.035 * u, 0);
        fill(g, SHADE, 0.26);
      }
      for (const x of [0, wide - 0.06 * u]) {
        box(g, x, 0, 0.06 * u, run, 0.02 * u);
        fill(g, p.leg);
      }
      g.beginPath();
      g.moveTo(wide / 2, run * 0.86);
      g.lineTo(wide / 2, run * 0.18);
      g.moveTo(wide / 2 - 0.14 * u, run * 0.18 + 0.18 * u);
      g.lineTo(wide / 2, run * 0.18);
      g.lineTo(wide / 2 + 0.14 * u, run * 0.18 + 0.18 * u);
      g.lineCap = g.lineJoin = 'round';
      line(g, INK, 0.04 * u, 0.6);
      g.restore();
      return;
    }
    case FloorElementType.ELEVATOR: {
      shadow(g, u, 0.4, (dx, dy, grow) => box(g, dx - grow, dy - grow, w + 2 * grow, h + 2 * grow, 0.03 * u));
      box(g, 0, 0, w, h, 0.03 * u);
      fill(g, EDGE);
      box(g, 0.02 * u, 0.02 * u, w - 0.04 * u, h - 0.04 * u, 0.02 * u);
      fill(g, '#ffffff');
      box(g, 0.12 * u, 0.12 * u, w - 0.24 * u, h - 0.24 * u, 0.02 * u);
      fill(g, STEEL);
      g.beginPath();
      g.moveTo(0.12 * u, 0.12 * u);
      g.lineTo(w - 0.12 * u, h - 0.12 * u);
      g.moveTo(w - 0.12 * u, 0.12 * u);
      g.lineTo(0.12 * u, h - 0.12 * u);
      line(g, '#a9adad', 0.02 * u);
      // Doors at the bottom edge, like in 3D.
      for (const x of [0.1, 0.51]) {
        box(g, w * x, h - 0.09 * u, w * 0.39, 0.09 * u, 0);
        fill(g, '#8d9294');
      }
      return;
    }
    case FloorElementType.COLUMN:
      shadow(g, u, 0.42, (dx, dy, grow) => box(g, dx - grow, dy - grow, w + 2 * grow, h + 2 * grow, 0.03 * u));
      box(g, 0, 0, w, h, 0.03 * u);
      fill(g, EDGE);
      box(g, 0.025 * u, 0.025 * u, w - 0.05 * u, h - 0.05 * u, 0.02 * u);
      fill(g, a.fill ?? '#ffffff');
      return;
    default: // RECT
      shadow(g, u, 0.24, (dx, dy, grow) => box(g, dx - grow, dy - grow, w + 2 * grow, h + 2 * grow, 0.05 * u));
      box(g, 0, 0, w, h, 0.05 * u);
      fill(g, a.fill ?? '#efebe4');
      box(g, 0.04 * u, 0.04 * u, w - 0.08 * u, h - 0.08 * u, 0.03 * u);
      line(g, a.fill ? '#ffffff' : p.wood, 0.02 * u, 0.7);
  }
}

function hedge(g: G, w: number, h: number, u: number, seed: string) {
  const random = randomFrom(hashOf(seed));
  const len = Math.max(w, h);
  const wide = Math.max(0.34 * u, Math.min(w, h));
  g.save();
  g.translate(w / 2, h / 2);
  if (h > w) g.rotate(Math.PI / 2);
  shadow(g, u, 0.3, (dx, dy, grow) => box(g, -len / 2 + dx - grow, -wide / 2 + dy - grow, len + 2 * grow, wide + 2 * grow, 0.06 * u));
  box(g, -len / 2, -wide / 2, len, wide, 0.05 * u);
  fill(g, FRONT);
  box(g, -len / 2 + 0.03 * u, -wide / 2 + 0.03 * u, len - 0.06 * u, wide - 0.06 * u, 0.03 * u);
  fill(g, '#4f3a2c');
  const n = Math.max(1, Math.round(len / (0.3 * u)));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (len * (i + 0.5)) / n;
    const y = (random() - 0.5) * 0.08 * u;
    const tone = GREENS[Math.floor(random() * GREENS.length)];
    disc(g, x, y, wide * (0.44 + random() * 0.08));
    fill(g, tone);
    disc(g, x + 0.05 * u, y - 0.05 * u, wide * 0.22);
    fill(g, '#d8ecb8', 0.24);
  }
  g.restore();
}

/** Runs `draw` along the longer side of a counter, guests at the bottom. */
function along(g: G, w: number, h: number, guest: 1 | -1, draw: (length: number, depth: number) => void) {
  g.save();
  g.translate(w / 2, h / 2);
  if (h > w) g.rotate(Math.PI / 2);
  if (guest < 0) g.rotate(Math.PI);
  const length = Math.max(w, h);
  const depth = Math.min(w, h);
  g.translate(-length / 2, -depth / 2);
  draw(length, depth);
  g.restore();
}

function bar(g: G, len: number, dep: number, u: number, p: FurniturePalette) {
  const stools = Math.min(20, Math.floor(len / (0.8 * u)));
  for (let i = 0; i < stools; i++) {
    const x = (len * (i + 0.5)) / stools;
    const y = dep + 0.26 * u;
    disc(g, x - 0.05 * u, y + 0.06 * u, 0.19 * u);
    fill(g, SHADE, 0.16);
    disc(g, x, y, 0.185 * u);
    fill(g, p.chair);
    disc(g, x, y, 0.125 * u);
    fill(g, lighter(p.chair, 0.16));
  }
  shadow(g, u, 0.3, (dx, dy, grow) => box(g, dx - grow, dy - grow, len + 2 * grow, dep + 2 * grow, 0.06 * u));
  box(g, 0, 0, len, dep, 0.06 * u);
  fill(g, p.front);
  box(g, 0.03 * u, 0.03 * u, len - 0.06 * u, dep - 0.06 * u, 0.045 * u);
  fill(g, p.wood);
  box(g, 0.07 * u, 0.07 * u, len - 0.14 * u, dep * 0.4, 0.03 * u);
  fill(g, darker(p.wood, 0.1));
  const y = dep * 0.33;
  if (len > 1.4 * u) {
    const x = 0.26 * u;
    box(g, x, y - 0.21 * u, 0.72 * u, 0.42 * u, 0.05 * u);
    fill(g, STEEL);
    box(g, x + 0.05 * u, y + 0.1 * u, 0.62 * u, 0.09 * u, 0.02 * u);
    fill(g, '#2f2d2c');
    for (let i = 0; i < 5; i++) {
      disc(g, x + 0.12 * u + i * 0.12 * u, y - 0.07 * u, 0.04 * u);
      fill(g, CHINA);
      disc(g, x + 0.12 * u + i * 0.12 * u, y - 0.07 * u, 0.022 * u);
      fill(g, '#5b3320');
    }
    box(g, len - 0.72 * u, y - 0.12 * u, 0.42 * u, 0.26 * u, 0.03 * u);
    fill(g, '#2f2d2c');
    box(g, len - 0.69 * u, y - 0.09 * u, 0.36 * u, 0.17 * u, 0.01 * u);
    fill(g, '#ffb469');
  }
  if (len > 2.6 * u) {
    for (const [k, tone] of [[0, '#b8492e'], [1, '#f3d9a4'], [2, '#7b3b2a']] as const) {
      const x = len / 2 - 0.35 * u + k * 0.42 * u;
      if (x > len - 0.9 * u) break;
      disc(g, x, dep * 0.62, 0.15 * u);
      fill(g, CHINA);
      disc(g, x, dep * 0.62, 0.11 * u);
      fill(g, tone);
    }
  }
}

function kitchen(g: G, w: number, h: number, u: number, p: FurniturePalette) {
  box(g, 0, 0, w, h, 0);
  fill(g, '#ebe7df');
  g.beginPath();
  for (let x = 0.3 * u; x < w; x += 0.3 * u) {
    g.moveTo(x, 0);
    g.lineTo(x, h);
  }
  for (let y = 0.3 * u; y < h; y += 0.3 * u) {
    g.moveTo(0, y);
    g.lineTo(w, y);
  }
  line(g, '#cfc8bc', 0.014 * u);
  const back = Math.min(0.65 * u, h * 0.45);
  const counter = (x: number, width: number, tone: string) => {
    box(g, x, 0, width, back, 0.03 * u);
    fill(g, darker(tone, 0.2));
    box(g, x + 0.015 * u, 0.015 * u, width - 0.03 * u, back - 0.05 * u, 0.02 * u);
    fill(g, tone);
  };
  let x = 0;
  shadow(g, u, 0.24, (dx, dy) => box(g, dx, dy, w, back, 0));
  if (w > 2.6 * u) {
    counter(x, 0.76 * u, STEEL);
    g.beginPath();
    g.moveTo(x + 0.38 * u, back * 0.1);
    g.lineTo(x + 0.38 * u, back * 0.85);
    line(g, '#a9adad', 0.02 * u);
    x += 0.8 * u;
  }
  if (w - x > 2.2 * u) {
    counter(x, 0.8 * u, FRONT);
    box(g, x + 0.15 * u, back * 0.24, 0.5 * u, back * 0.5, 0.05 * u);
    fill(g, '#b4babb');
    disc(g, x + 0.4 * u, back * 0.5, 0.03 * u);
    fill(g, '#6f7476');
    x += 0.8 * u;
  }
  const stove = Math.min(1.7 * u, Math.max(0.6 * u, (w - x) * 0.55));
  counter(x, stove, '#33302f');
  const pans = Math.min(4, Math.max(1, Math.floor(stove / (0.42 * u))));
  for (let i = 0; i < pans; i++) {
    const px = x + (stove * (i + 0.5)) / pans;
    const r = (i % 2 ? 0.17 : 0.14) * u;
    disc(g, px, back * 0.48, r + 0.03 * u);
    line(g, '#ff8a3c', 0.02 * u, 0.8);
    box(g, px - 0.02 * u, back * 0.48, 0.04 * u, r + 0.2 * u, 0.02 * u);
    fill(g, i % 2 ? '#8d9294' : '#a1532f');
    disc(g, px, back * 0.48, r);
    fill(g, i % 2 ? '#a9adad' : '#b5654a');
    disc(g, px, back * 0.48, r * 0.82);
    fill(g, ['#c8452e', '#e2b84d', '#7f9e4c', '#c98a4b'][i % 4]);
  }
  x += stove;
  if (w - x > 1.5 * u) {
    const r = Math.min(0.72 * u, back * 1.02);
    const cx = w - r - 0.02 * u;
    const cy = r * 0.92;
    if (cx - r - x > 0.3 * u) counter(x, cx - r - x - 0.02 * u, FRONT);
    disc(g, cx, cy, r);
    fill(g, '#cfc6b8');
    disc(g, cx, cy, r * 0.9);
    fill(g, '#ece6db');
    disc(g, cx, cy, r * 0.5);
    fill(g, '#f8f4ec');
    g.beginPath();
    g.ellipse(cx, cy + r * 0.88, r * 0.42, r * 0.13, 0, 0, Math.PI * 2);
    fill(g, '#ff9d3c');
  } else if (w - x > 0.3 * u) {
    counter(x, w - x, FRONT);
    box(g, x + (w - x) * 0.15, back * 0.3, (w - x) * 0.7, back * 0.42, 0.03 * u);
    fill(g, p.wood);
  }
  if (h > 1.5 * u) {
    const pass = Math.min(0.55 * u, h * 0.25);
    const wide = w * 0.88;
    const px = (w - wide) / 2;
    shadow(g, u, 0.2, (dx, dy) => box(g, px + dx, h - pass + dy, wide, pass, 0.04 * u));
    box(g, px, h - pass, wide, pass, 0.04 * u);
    fill(g, darker(p.wood, 0.2));
    box(g, px + 0.02 * u, h - pass + 0.02 * u, wide - 0.04 * u, pass - 0.06 * u, 0.03 * u);
    fill(g, lighter(p.wood, 0.1));
    const n = Math.min(6, Math.floor(wide / (0.42 * u)));
    for (let i = 0; i < n; i++) {
      g.save();
      g.translate(px + (wide * (i + 0.5)) / n, h - pass * 0.55);
      plate(g, u * 0.95, i);
      g.restore();
    }
  }
}

/** How much of the floor's pattern is veiled on the plan: seen from high up it would flicker. */
export const FLOOR_VEIL: Record<FloorMaterial, number> = { TILE: 0.35, WOOD: 0.3, STONE: 0.25, GRASS: 0.2, CONCRETE: 0.1 };
export const VEIL = '#f6f1e9';
