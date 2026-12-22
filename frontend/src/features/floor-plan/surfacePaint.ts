import type { FloorMaterial } from '../../types';

/**
 * Floor materials painted on a canvas: one seamless tile per material, drawn
 * once. The 3D floor and the 2D plan use the same tile, so a hall looks like
 * itself in both. No image files to download.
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
  const shades = ['#c58a5a', '#b67848', '#cf9766', '#ad7040', '#bd8253', '#c99060'];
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
        g.strokeStyle = `rgba(82,40,18,${alpha})`;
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
      g.strokeStyle = 'rgba(74,34,16,.55)';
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

function tile(g: G) {
  const n = 4;
  const s = PX / n;
  g.fillStyle = '#cbb9a4';
  g.fillRect(0, 0, PX, PX);
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      g.save();
      g.translate((x + 0.5) * s, (y + 0.5) * s);
      g.fillStyle = (x + y) % 2 ? '#f7eee1' : '#f1e5d4';
      g.fillRect(-s / 2 + 3, -s / 2 + 3, s - 6, s - 6);
      g.fillStyle = '#5fa09c';
      for (let i = 0; i < 4; i++) {
        g.rotate(Math.PI / 2);
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(s * 0.27, s * 0.11, s * 0.43, 0);
        g.quadraticCurveTo(s * 0.27, -s * 0.11, 0, 0);
        g.fill();
      }
      g.fillStyle = '#d98a68';
      g.beginPath();
      g.arc(0, 0, s * 0.08, 0, 7);
      g.fill();
      g.restore();
    }
  }
}

function stone(g: G, rnd: () => number) {
  g.fillStyle = '#ab9a86';
  g.fillRect(0, 0, PX, PX);
  const rows = 6;
  const h = PX / rows;
  const shades = ['#dccdb8', '#d2c2ab', '#e4d8c6', '#cdbca6', '#d8c6b0'];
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
  speckle(g, rnd, 2600, ['rgba(110,88,66,.10)', 'rgba(255,255,255,.14)'], 2, 7);
}

function grass(g: G, rnd: () => number) {
  g.fillStyle = '#86b567';
  g.fillRect(0, 0, PX, PX);
  speckle(g, rnd, 900, ['rgba(108,158,80,.35)', 'rgba(158,198,122,.3)'], 14, 46);
  for (let i = 0; i < 5200; i++) {
    g.strokeStyle = ['#74a657', '#97c477', '#6a9a50', '#a5cd84'][Math.floor(rnd() * 4)];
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
  g.fillStyle = '#cbc6c0';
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
