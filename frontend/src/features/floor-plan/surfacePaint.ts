import type { FloorMaterial } from '../../types';

/**
 * The floors of the 2D plan, painted on a canvas: one seamless tile per
 * material, drawn once, in the colours of the 3D floors. No image files to
 * download: a till that only shows the plan needs none.
 */
export interface FloorTile {
  canvas: HTMLCanvasElement;
  /** Metres one tile covers. */
  size: number;
}

/** Small deterministic random source: the same floor (and guests) every time. */
export function randomFrom(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Stable number for a string id. */
export function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const PX = 1024;
type G = CanvasRenderingContext2D;

/** Runs `draw` once for every copy of a shape that reaches over the tile's edge. */
function wrapped(g: G, x: number, y: number, w: number, h: number, draw: () => void) {
  for (const dx of [-PX, 0, PX]) {
    for (const dy of [-PX, 0, PX]) {
      if (x + dx + w < 0 || x + dx > PX || y + dy + h < 0 || y + dy > PX) continue;
      g.save();
      g.translate(x + dx, y + dy);
      draw();
      g.restore();
    }
  }
}

function speckle(g: G, rnd: () => number, count: number, colors: string[], min: number, max: number) {
  for (let i = 0; i < count; i++) {
    const r = min + rnd() * (max - min);
    g.fillStyle = colors[Math.floor(rnd() * colors.length)];
    g.fillRect(rnd() * (PX - r), rnd() * (PX - r), r, r);
  }
}

function wood(g: G, rnd: () => number) {
  // Herringbone: every plank is four times as long as it is wide.
  const W = 64;
  const L = 256;
  const shades = ['#d3c1a9', '#cbb79c', '#dccbb5', '#c5b092', '#d0bda3', '#d8c7b0'];
  const plank = (x: number, y: number, w: number, h: number) => {
    const shade = shades[Math.floor(rnd() * shades.length)];
    const veins = Array.from({ length: 5 }, () => [rnd(), rnd() * 6 - 3, 0.05 + rnd() * 0.1]);
    wrapped(g, x, y, w, h, () => {
      g.fillStyle = shade;
      g.fillRect(0, 0, w, h);
      g.beginPath();
      g.rect(0, 0, w, h);
      g.clip();
      for (const [at, bend, alpha] of veins) {
        g.strokeStyle = `rgba(120,88,54,${alpha})`;
        g.lineWidth = 2;
        g.beginPath();
        if (w > h) {
          g.moveTo(0, at * h);
          g.quadraticCurveTo(w / 2, at * h + bend * 3, w, at * h + bend);
        } else {
          g.moveTo(at * w, 0);
          g.quadraticCurveTo(at * w + bend * 3, h / 2, at * w + bend, h);
        }
        g.stroke();
      }
      g.strokeStyle = 'rgba(112,84,56,.42)';
      g.lineWidth = 3;
      g.strokeRect(0, 0, w, h);
    });
  };
  for (let row = 0; row < PX / W; row++) {
    for (let i = 0; i < PX / (2 * L); i++) {
      const x = (row * W + i * 2 * L) % PX;
      plank(x, row * W, L, W);
      plank((x + L) % PX, row * W + W - L, W, L);
    }
  }
}

function tile(g: G, rnd: () => number) {
  // Plain squares with a few chips of stone in them.
  const n = 4;
  const s = PX / n;
  g.fillStyle = '#b9b1a4';
  g.fillRect(0, 0, PX, PX);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      g.fillStyle = ['#e4dfd5', '#dfd9ce', '#e8e3da'][Math.floor(rnd() * 3)];
      g.fillRect(x * s + 3, y * s + 3, s - 6, s - 6);
      for (let i = 0; i < 26; i++) {
        g.fillStyle = ['#c9bfae', '#bfa58c', '#aab3a6', '#f6f3ec'][Math.floor(rnd() * 4)];
        g.beginPath();
        g.ellipse(x * s + 16 + rnd() * (s - 32), y * s + 16 + rnd() * (s - 32), 3 + rnd() * 6, 2 + rnd() * 4, rnd() * 3, 0, 7);
        g.fill();
      }
    }
  }
}

function stone(g: G, rnd: () => number) {
  g.fillStyle = '#b3a897';
  g.fillRect(0, 0, PX, PX);
  const rows = 6;
  const h = PX / rows;
  const shades = ['#d8cfc1', '#cfc5b5', '#ded6c9', '#cac0af', '#d4cabb'];
  for (let r = 0; r < rows; r++) {
    // Slabs of uneven length, each row shifted against the last.
    const cuts = [0];
    while (cuts[cuts.length - 1] < PX - 260) cuts.push(cuts[cuts.length - 1] + 170 + Math.floor(rnd() * 130));
    cuts.push(PX);
    const shift = Math.floor(rnd() * PX);
    for (let i = 1; i < cuts.length; i++) {
      const w = cuts[i] - cuts[i - 1];
      const shade = shades[Math.floor(rnd() * shades.length)];
      wrapped(g, (cuts[i - 1] + shift) % PX, r * h, w, h, () => {
        g.fillStyle = shade;
        g.beginPath();
        g.roundRect(4, 4, w - 8, h - 8, 9);
        g.fill();
      });
    }
  }
  speckle(g, rnd, 2600, ['rgba(100,88,74,.09)', 'rgba(255,255,255,.14)'], 2, 7);
}

function grass(g: G, rnd: () => number) {
  g.fillStyle = '#8eb062';
  g.fillRect(0, 0, PX, PX);
  speckle(g, rnd, 900, ['rgba(112,150,74,.35)', 'rgba(164,194,120,.3)'], 14, 46);
  for (let i = 0; i < 5200; i++) {
    g.strokeStyle = ['#7ca052', '#9dbd72', '#72964b', '#aac982'][Math.floor(rnd() * 4)];
    g.lineWidth = 2;
    const x = rnd() * PX;
    const y = 12 + rnd() * (PX - 14);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + rnd() * 8 - 4, y - 5 - rnd() * 7);
    g.stroke();
  }
}

function concrete(g: G, rnd: () => number) {
  g.fillStyle = '#c4beb4';
  g.fillRect(0, 0, PX, PX);
  for (let i = 0; i < 60; i++) {
    const r = 60 + rnd() * 150;
    const x = rnd() * PX;
    const y = rnd() * PX;
    const tone = rnd() < 0.5 ? '255,255,255' : '120,112,106';
    wrapped(g, x - r, y - r, 2 * r, 2 * r, () => {
      const d = g.createRadialGradient(r, r, 0, r, r, r);
      d.addColorStop(0, `rgba(${tone},.12)`);
      d.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = d;
      g.fillRect(0, 0, 2 * r, 2 * r);
    });
  }
  speckle(g, rnd, 2200, ['rgba(90,84,80,.12)', 'rgba(255,255,255,.18)'], 2, 5);
  g.strokeStyle = 'rgba(95,88,84,.4)';
  g.lineWidth = 4;
  g.strokeRect(0, 0, PX, PX);
}

const PAINT: Record<FloorMaterial, { size: number; draw: (g: G, rnd: () => number) => void }> = {
  WOOD: { size: 2.4, draw: wood },
  TILE: { size: 1.6, draw: tile },
  STONE: { size: 3, draw: stone },
  GRASS: { size: 3, draw: grass },
  CONCRETE: { size: 3, draw: concrete },
};

const tiles = new Map<FloorMaterial, FloorTile>();

export function floorTile(material: FloorMaterial): FloorTile {
  const known = tiles.get(material);
  if (known) return known;
  const paint = PAINT[material] ?? PAINT.WOOD;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PX;
  paint.draw(canvas.getContext('2d')!, randomFrom(7));
  const made = { canvas, size: paint.size };
  tiles.set(material, made);
  return made;
}
