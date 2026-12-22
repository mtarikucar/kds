import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  createRandom, makeOrder, openRestaurant, seated, serve, waiting,
  type OrderLine, type Restaurant, type SceneTable,
} from './model';

/**
 * The living miniature restaurant of the homepage and the sign-in screens.
 * Everything is built from primitives in code (no model files to download)
 * and merged per material, so the whole room is a few dozen draw calls.
 *
 * Plain three.js on purpose: the page drives it from scroll and form state,
 * and React must not re-render sixty times a second.
 */

type Vec3 = [number, number, number];

/** A camera position with the time of day, 0 = noon, 1 = evening. */
export interface Shot {
  from: Vec3;
  at: Vec3;
  evening: number;
  fov?: number;
  /** Where the subject sits in the frame, as a share of width/height off centre. */
  shift?: [number, number];
  /** Same for portrait screens. */
  shiftTall?: [number, number];
  /** Extra distance on portrait screens. */
  tall?: number;
}

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  shot: Shot;
  sign: string;
  /** 0 = bare room … 1 = open for service. Omit for a restaurant in service. */
  build?: number;
  /** One element per table, moved along with it. */
  labels?: (HTMLElement | null)[];
  onChange?: (r: Restaurant) => void;
  onPick?: (no: number) => void;
  onReady?: () => void;
  onFail?: () => void;
  calm?: boolean;
}

export interface Engine {
  setShot: (shot: Shot, instant?: boolean) => void;
  setSign: (text: string) => void;
  setBuild: (level: number) => void;
  /** `false` sends the guests home (end of the day). */
  setService: (open: boolean) => void;
  act: (no: number) => void;
  /** Guests at this table order now, whatever they were doing. */
  orderFrom: (no: number, lines?: OrderLine[]) => void;
  select: (no: number | null) => void;
  pause: (paused: boolean) => void;
  dispose: () => void;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const damp = (rate: number, dt: number) => 1 - Math.exp(-dt * rate);

const box = (w: number, h: number, d: number, r = 0.04) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const cyl = (top: number, bottom: number, h: number, n = 20) => new THREE.CylinderGeometry(top, bottom, h, n);
const ball = (r: number, n = 14) => new THREE.SphereGeometry(r, n, Math.ceil(n * 0.7));
const bush = (r: number) => new THREE.IcosahedronGeometry(r, 1);

const INK = '#2c1226';
const WOOD = '#8a4a2c';
const DARK = '#3a1a2c';
const RUST = '#d9512c';
const TEAL = '#0f8b8d';
const CREAM = '#fffaf4';
const GREENS = ['#4d8a4a', '#6aa454', '#3f7a48', '#7fb35c'];
const CLOTHES = ['#0f8b8d', '#f0a43a', '#c2185b', '#fffaf4', '#5b7fb0', '#e5542a', '#6c9a58', '#7b2d5b'];
const SKIN = ['#f0c4a0', '#d9a078', '#b87a52', '#f3cfb0'];
const HAIR = ['#2c1a18', '#5b3320', '#8a5a33', '#1d1418', '#c9b8ae'];

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Seats around a table: x, z and the direction the guest faces. */
function seatsOf(t: SceneTable): Vec3[] {
  if (t.shape === 'rect') {
    return [[-0.33, 0.72, Math.PI], [0.33, 0.72, Math.PI], [-0.33, -0.72, 0], [0.33, -0.72, 0]];
  }
  if (t.shape === 'duo') return [[-0.68, 0, Math.PI / 2], [0.68, 0, -Math.PI / 2]];
  return [0, 1, 2, 3].map((i) => {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    return [Math.sin(a) * 0.84, Math.cos(a) * 0.84, a + Math.PI];
  });
}

interface Route {
  points: THREE.Vector3[];
  dist: number[];
  length: number;
}

/** A walk through the aisles with rounded corners. */
function makeRoute(corners: [number, number][], radius = 0.45): Route {
  const pts = corners.filter((p, i) => !i || Math.hypot(p[0] - corners[i - 1][0], p[1] - corners[i - 1][1]) > 0.05);
  const v = (p: [number, number]) => new THREE.Vector3(p[0], 0, p[1]);
  const out = [v(pts[0])];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = v(pts[i]);
    const a = v(pts[i - 1]).sub(p);
    const b = v(pts[i + 1]).sub(p);
    const k = Math.min(radius, a.length() / 2, b.length() / 2);
    out.push(...new THREE.QuadraticBezierCurve3(
      p.clone().add(a.setLength(k)), p, p.clone().add(b.setLength(k)),
    ).getPoints(8));
  }
  out.push(v(pts[pts.length - 1]));
  const dist = [0];
  for (let i = 1; i < out.length; i++) dist.push(dist[i - 1] + out[i].distanceTo(out[i - 1]));
  return { points: out, dist, length: dist[dist.length - 1] };
}

function along(r: Route, s: number, out: THREE.Vector3) {
  const d = Math.min(Math.max(s, 0), r.length);
  let i = 1;
  while (i < r.dist.length - 1 && r.dist[i] < d) i++;
  return out.lerpVectors(r.points[i - 1], r.points[i], (d - r.dist[i - 1]) / (r.dist[i] - r.dist[i - 1] || 1));
}

const aisleOf = (t: SceneTable, lane: number) => (t.z < 5 ? 1.8 : 5.95) + lane;
const PASS: [number, number] = [1.4, -2];
const DOOR_OUTSIDE = 10.2;

interface Walker {
  body: THREE.Group;
  legs: THREE.Object3D[];
  tray: THREE.Object3D | null;
  stride: number;
  route: Route | null;
  s: number;
  speed: number;
  done: (() => void) | null;
}

export function createEngine(options: EngineOptions): Engine {
  const { canvas, onChange, onPick, onFail, calm = false } = options;
  const labels = options.labels ?? [];
  const random = createRandom();
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const phone = Math.min(window.innerWidth, window.innerHeight) < 600;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  let ratio = Math.min(window.devicePixelRatio || 1, phone ? 1.6 : 1.8);
  renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const trash: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    trash.push(x);
    return x;
  };
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = keep(pmrem.fromScene(new RoomEnvironment(), 0.04)).texture;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 200);

  /* ---------- building blocks: many shapes, one draw call ---------- */
  const paint = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }));
  const helper = new THREE.Object3D();
  let parts: THREE.BufferGeometry[] = [];

  function put(geometry: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, r: Vec3 = [0, 0, 0], s: Vec3 = [1, 1, 1]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    helper.position.set(x, y, z);
    helper.rotation.set(...r);
    helper.scale.set(...s);
    helper.updateMatrix();
    g.applyMatrix4(helper.matrix);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  }
  function mesh(build: () => void, parent: THREE.Object3D = scene) {
    parts = [];
    build();
    const m = new THREE.Mesh(keep(mergeGeometries(parts)), paint);
    parts.forEach((p) => p.dispose());
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const lit = (color: string, k = 1) =>
    keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), toneMapped: false }));

  /* ---------- floors ---------- */
  const planks = keep(canvasTexture(1024, 768, (g) => {
    g.fillStyle = '#b97a4c';
    g.fillRect(0, 0, 1024, 768);
    g.translate(512, 384);
    g.rotate(Math.PI / 4);
    for (let i = -16; i < 16; i++) {
      for (let j = -36; j < 36; j++) {
        g.fillStyle = pick(['#c58a5a', '#b67848', '#cf9766', '#ad7040', '#bd8253']);
        g.fillRect(i * 96 + j * 24, j * 24, 94.5, 22.5);
      }
    }
  }));
  const tiles = keep(canvasTexture(256, 256, (g) => {
    g.fillStyle = '#f5e6d6';
    g.fillRect(0, 0, 256, 256);
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      g.save();
      g.translate(x * 128 + 64, y * 128 + 64);
      g.fillStyle = '#0f7f82';
      for (let i = 0; i < 4; i++) {
        g.rotate(Math.PI / 2);
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(34, 14, 56, 0);
        g.quadraticCurveTo(34, -14, 0, 0);
        g.fill();
      }
      g.fillStyle = RUST;
      g.beginPath();
      g.arc(0, 0, 11, 0, 7);
      g.fill();
      g.strokeStyle = '#d8c2ae';
      g.strokeRect(-64, -64, 128, 128);
      g.restore();
    }
  }));
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
  function floor(w: number, d: number, x: number, y: number, z: number, map: THREE.Texture) {
    const m = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(w, d)),
      keep(new THREE.MeshStandardMaterial({ roughness: 0.55, map })),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    scene.add(m);
  }
  const tiled = (rx: number, ry: number) => {
    const t = keep(tiles.clone());
    t.repeat.set(rx, ry);
    return t;
  };
  floor(14, 10, 0, 0.012, 0, planks);
  floor(5.6, 2.1, 4.2, 0.018, -3.95, tiled(5.6, 2.1));
  floor(1.8, 6.6, 0, 0.016, 1.7, tiled(2, 7));

  mesh(() => {
    put(box(15.4, 0.7, 15.6, 0.3), '#8e3b2f', 0, -0.36, 2.35);
    put(box(14, 0.05, 4, 0.02), '#d9a273', 0, -0.012, 7);
    for (let i = 0; i < 28; i++) put(box(0.47, 0.03, 3.96, 0.01), pick(['#d39a69', '#c98f60', '#dba677']), -6.75 + i * 0.5, 0.018, 7);
    for (let i = 0; i < 16; i++) put(box(0.9, 0.05, 0.95, 0.02), pick(['#e9cdb4', '#e2c2a6', '#eed6c0']), -7.2 + i * 0.96, -0.005, 9.55);
  });

  /* ---------- walls: the upper part opens when it hides the room ---------- */
  const HEIGHT = 3;
  const CUT = 0.9;
  type Hole = [from: number, to: number, door?: boolean];
  interface Wall { upper: THREE.Group; at: THREE.Vector3; inward: THREE.Vector3; open: number }
  const walls: Wall[] = [];
  const pane = keep(new THREE.MeshStandardMaterial({
    color: '#bfe6e6', transparent: true, opacity: 0.16, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false,
  }));
  function wallPart(length: number, holes: Hole[], color: string, low: boolean) {
    const rise = HEIGHT - CUT;
    let s = -length / 2;
    for (const [a, b, door] of [...holes, [length / 2, length / 2] as Hole]) {
      if (a > s) put(box(a - s, low ? CUT : rise, 0.18, 0.02), color, (s + a) / 2, (low ? CUT : rise) / 2, 0);
      if (b > a && low && !door) put(box(b - a, CUT, 0.18, 0.02), color, (a + b) / 2, CUT / 2, 0);
      if (b > a && !low) {
        put(box(b - a, 0.45, 0.18, 0.02), color, (a + b) / 2, rise - 0.225, 0);
        if (!door) {
          const n = Math.max(1, Math.round((b - a) / 0.8));
          for (let i = 0; i <= n; i++) put(box(0.05, 1.65, 0.09, 0.01), DARK, a + ((b - a) * i) / n, 0.825, 0);
          put(box(b - a, 0.05, 0.09, 0.01), DARK, (a + b) / 2, 1.1, 0);
          put(box(b - a + 0.1, 0.06, 0.3, 0.02), '#7a3a2a', (a + b) / 2, 0.02, 0);
        }
      }
      s = b;
    }
  }
  function wall(x: number, z: number, turn: number, length: number, holes: Hole[], color: string, inward: Vec3) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = turn;
    scene.add(g);
    mesh(() => wallPart(length, holes, color, true), g);
    const upper = new THREE.Group();
    upper.position.y = CUT;
    g.add(upper);
    mesh(() => wallPart(length, holes, color, false), upper);
    for (const [a, b, door] of holes) {
      if (door) continue;
      const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(b - a, 1.65)), pane);
      m.position.set((a + b) / 2, 0.83, 0);
      upper.add(m);
    }
    walls.push({ upper, at: new THREE.Vector3(x, 0, z), inward: new THREE.Vector3(...inward), open: 1 });
  }
  wall(0, -5, 0, 14.18, [], '#c9553a', [0, 0, 1]);
  wall(-7, 0, Math.PI / 2, 10, [[-3.6, -0.9], [0.9, 3.4]], '#f3d3b8', [1, 0, 0]);
  wall(7, 0, Math.PI / 2, 10, [[-4.2, -1], [0, 1.6]], '#f3d3b8', [-1, 0, 0]);
  wall(0, 5, 0, 14.18, [[-6.2, -1.7], [-1, 1, true], [1.7, 6.2]], '#f3d3b8', [0, 0, -1]);

  /* ---------- the sign on the back wall carries the restaurant's name ---------- */
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1536;
  signCanvas.height = 256;
  const signMap = keep(new THREE.CanvasTexture(signCanvas));
  signMap.colorSpace = THREE.SRGBColorSpace;
  signMap.anisotropy = 8;
  let signText = '';
  function drawSign(text: string) {
    signText = text;
    const g = signCanvas.getContext('2d')!;
    g.fillStyle = INK;
    g.fillRect(0, 0, 1536, 256);
    let px = 168;
    const font = (n: number) => `800 ${n}px Gabarito, "Trebuchet MS", system-ui, sans-serif`;
    g.font = font(px);
    while (px > 60 && g.measureText(text).width > 1380) g.font = font((px -= 8));
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffe9c9';
    g.fillText(text, 768, 138, 1440);
    signMap.needsUpdate = true;
  }
  const sign = new THREE.Group();
  sign.position.set(0, 3.72, -5);
  scene.add(sign);
  mesh(() => {
    put(box(8.3, 1.52, 0.3, 0.12), RUST, 0, 0, 0);
    for (const x of [-3, 3]) put(box(0.14, 0.5, 0.14, 0.02), DARK, x, -0.9, 0);
  }, sign);
  const face = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(7.8, 1.3)),
    keep(new THREE.MeshBasicMaterial({ map: signMap, toneMapped: false })),
  );
  face.position.z = 0.17;
  sign.add(face);

  /* ---------- bar and kitchen ---------- */
  mesh(() => {
    put(box(4.9, 1.05, 0.65, 0.08), '#0f6f72', -3.8, 0.53, -3.35);
    put(box(5.1, 0.08, 0.8, 0.03), '#f6e7d5', -3.8, 1.09, -3.35);
    for (let i = 0; i < 24; i++) put(box(0.12, 0.85, 0.05, 0.02), i % 2 ? '#118084' : '#0c5f63', -6.1 + i * 0.2, 0.5, -3.01);
    for (let i = 0; i < 5; i++) {
      const x = -5.7 + i * 0.95;
      put(cyl(0.19, 0.19, 0.09), RUST, x, 0.76, -2.6);
      put(cyl(0.03, 0.03, 0.72, 8), DARK, x, 0.37, -2.6);
      put(cyl(0.18, 0.2, 0.04), DARK, x, 0.03, -2.6);
    }
    for (const y of [1.35, 1.85, 2.35]) {
      put(box(4.6, 0.06, 0.32, 0.02), '#7a3a2a', -3.8, y, -4.75);
      for (let i = 0; i < 20; i++) {
        const h = 0.22 + random() * 0.14;
        const c = pick(['#2f7d5b', RUST, '#f0a43a', '#7b2d5b', '#e9d3b5', TEAL, '#a5342a']);
        put(cyl(0.05, 0.055, h, 10), c, -5.95 + i * 0.225, y + 0.03 + h / 2, -4.74);
        put(cyl(0.018, 0.022, 0.1, 8), c, -5.95 + i * 0.225, y + 0.07 + h, -4.74);
      }
    }
    put(box(0.75, 0.5, 0.45, 0.06), '#d7d2cf', -2.2, 1.38, -3.4);
    put(box(0.7, 0.1, 0.5, 0.03), DARK, -2.2, 1.17, -3.38);
    // the pass
    put(box(5.2, 0.95, 0.7, 0.05), '#f6e7d5', 4.2, 0.48, -2.95);
    put(box(5.4, 0.08, 0.85, 0.03), '#4a2136', 4.2, 0.98, -2.95);
    for (let i = 0; i < 26; i++) {
      for (let j = 0; j < 4; j++) put(box(0.19, 0.2, 0.02, 0.01), (i + j) % 2 ? TEAL : CREAM, 1.71 + i * 0.2, 0.17 + j * 0.215, -2.59);
    }
    // stove, hood, pans
    put(box(2.7, 0.9, 0.7, 0.04), '#c9c3c0', 3.1, 0.46, -4.55);
    put(box(2.7, 0.04, 0.72, 0.02), '#332029', 3.1, 0.93, -4.55);
    put(new THREE.CylinderGeometry(0.35, 0.95, 0.55, 4, 1, false, Math.PI / 4), '#b86a3c', 3.1, 2.3, -4.5, [0, 0, 0], [1.35, 1, 0.6]);
    put(box(0.42, 0.7, 0.36, 0.03), '#b86a3c', 3.1, 2.85, -4.6);
    for (const [x, r, c] of [[2.2, 0.2, '#c56a35'], [2.85, 0.24, '#d9d3cf'], [3.55, 0.18, '#c56a35']] as const) {
      put(cyl(r, r * 0.9, 0.24), c, x, 1.07, -4.5);
      put(cyl(r * 0.9, r * 0.9, 0.02), '#e5542a', x, 1.19, -4.5);
    }
    // stone oven
    put(cyl(0.95, 1.05, 0.85, 24), '#d9b08c', 5.85, 0.43, -4);
    put(ball(0.95, 24), '#e8c39e', 5.85, 0.85, -4, [0, 0, 0], [1, 0.92, 1]);
    put(cyl(0.16, 0.2, 1.2, 12), '#d9b08c', 5.95, 2.1, -4.35);
    for (let i = 0; i < 9; i++) {
      const a = (Math.PI * i) / 8;
      put(box(0.17, 0.16, 0.18, 0.03), i % 2 ? '#a5452f' : '#bf5a3b', 5.85 + Math.cos(a) * 0.42, 0.98 + Math.sin(a) * 0.38, -3.08, [0, 0, a]);
    }
    for (let i = 0; i < 5; i++) put(ball(0.18), '#e5a45a', 2.2 + i * 0.55, 1.05, -2.9, [0, 0.4, 0], [1.35, 0.22, 0.62]);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 6; j++) put(cyl(0.14, 0.09, 0.025, 18), CREAM, 5.15 + i * 0.36, 1.04 + j * 0.028, -2.9);
    // wall art, and the arm of the kitchen screen
    for (const [x, w, c, d] of [[0.2, 0.9, TEAL, '#f0a43a'], [-0.8, 0.7, '#f6e7d5', '#c2185b']] as const) {
      put(box(w, 1.1, 0.05, 0.02), DARK, x, 1.95, -4.88);
      put(box(w - 0.12, 0.98, 0.05, 0.01), c, x, 1.95, -4.86);
      put(cyl(w * 0.25, w * 0.25, 0.03, 28), d, x, 2.05, -4.83, [Math.PI / 2, 0, 0]);
    }
    put(box(1.34, 0.86, 0.08, 0.04), INK, 1.55, 2, -4.84);
  });
  const fire = new THREE.Mesh(keep(new THREE.CircleGeometry(0.36, 24, 0, Math.PI)), lit('#ff8a2a', 1.4));
  fire.position.set(5.85, 0.98, -3.06);
  scene.add(fire);
  const shelfLight = new THREE.Mesh(keep(new THREE.BoxGeometry(4.6, 0.03, 0.03)), lit('#ffc37a', 1.2));
  shelfLight.position.set(-3.8, 2.6, -4.7);
  scene.add(shelfLight);

  /** The kitchen screen lists the tables whose food is being made. */
  const kitchenCanvas = document.createElement('canvas');
  kitchenCanvas.width = 384;
  kitchenCanvas.height = 240;
  const kitchenMap = keep(new THREE.CanvasTexture(kitchenCanvas));
  kitchenMap.colorSpace = THREE.SRGBColorSpace;
  const kitchenScreen = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(1.24, 0.775)),
    keep(new THREE.MeshBasicMaterial({ map: kitchenMap, toneMapped: false })),
  );
  kitchenScreen.position.set(1.55, 2, -4.79);
  scene.add(kitchenScreen);
  function drawKitchen() {
    const g = kitchenCanvas.getContext('2d')!;
    g.fillStyle = '#10333a';
    g.fillRect(0, 0, 384, 240);
    const cooking = life.tables.filter((t) => t.state === 'kitchen').slice(0, 3);
    cooking.forEach((t, i) => {
      const x = 14 + i * 122;
      g.fillStyle = CREAM;
      g.fillRect(x, 16, 112, 208);
      g.fillStyle = '#f2600c';
      g.fillRect(x, 16, 112, 56);
      g.fillStyle = '#fff';
      g.font = '800 42px Gabarito, system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(t.no), x + 56, 46);
      g.fillStyle = '#cbb8ad';
      for (let k = 0; k < t.lines.length; k++) g.fillRect(x + 14, 92 + k * 30, 84 - (k % 2) * 22, 12);
    });
    kitchenMap.needsUpdate = true;
  }

  /* ---------- people ---------- */
  function head(x: number, y: number, z: number, a: number, cook = false) {
    const skin = pick(SKIN);
    const hair = pick(HAIR);
    put(ball(0.125, 16), skin, x, y, z);
    if (cook) {
      put(cyl(0.13, 0.12, 0.16, 16), CREAM, x, y + 0.15, z);
      put(ball(0.16, 12), CREAM, x, y + 0.25, z, [0, 0, 0], [1, 0.6, 1]);
    } else {
      put(new THREE.SphereGeometry(0.138, 16, 10, 0, 7, 0, 1.75), hair,
        x - Math.sin(a) * 0.018, y + 0.018, z - Math.cos(a) * 0.018, [-0.35 * Math.cos(a), 0, 0.35 * Math.sin(a)]);
      if (random() < 0.45) put(ball(0.075, 10), hair, x - Math.sin(a) * 0.13, y + 0.07, z - Math.cos(a) * 0.13);
    }
    return skin;
  }
  function sitter(x: number, z: number, a: number) {
    const c = pick(CLOTHES);
    const at = (px: number, py: number, pz: number): Vec3 =>
      [x + px * Math.cos(a) + pz * Math.sin(a), py, z - px * Math.sin(a) + pz * Math.cos(a)];
    put(new THREE.CapsuleGeometry(0.16, 0.3, 4, 12), c, ...at(0, 0.79, -0.02), [0, a, 0], [1.12, 1, 0.85]);
    const skin = head(...at(0, 1.22, 0.01), a);
    for (const q of [-0.09, 0.09]) {
      put(box(0.13, 0.13, 0.42, 0.06), DARK, ...at(q, 0.54, 0.18), [0, a, 0]);
      put(box(0.1, 0.42, 0.11, 0.04), DARK, ...at(q, 0.24, 0.36), [0, a, 0]);
      put(box(0.075, 0.075, 0.34, 0.035), c, ...at(q * 2.2, 0.82, 0.16), [0.15, a, 0]);
      put(ball(0.05, 8), skin, ...at(q * 2.1, 0.8, 0.33));
    }
  }
  function person(top: string, role: 'guest' | 'waiter' | 'cook'): Walker {
    const body = new THREE.Group();
    scene.add(body);
    const carries = role === 'waiter';
    mesh(() => {
      put(new THREE.CapsuleGeometry(0.17, 0.36, 4, 12), top, 0, 1.12, 0, [0, 0, 0], [1.1, 1, 0.8]);
      const skin = head(0, 1.56, 0, 0, role === 'cook');
      if (role !== 'guest') put(box(0.3, 0.42, 0.04, 0.02), role === 'cook' ? '#e9d3b5' : INK, 0, 0.95, 0.13);
      for (const q of [-1, 1]) {
        const lifted = carries && q > 0;
        put(box(0.09, 0.42, 0.1, 0.04), top, q * 0.23, 1.1, carries ? 0.05 : 0, [lifted ? -0.9 : 0, 0, 0]);
        if (!lifted) put(ball(0.05, 8), skin, q * 0.23, 0.87, 0);
      }
    }, body);
    const tray = carries
      ? mesh(() => {
          put(cyl(0.23, 0.2, 0.025, 24), WOOD, 0.23, 1.3, 0.3);
          for (const p of [-0.08, 0.09]) {
            put(cyl(0.08, 0.05, 0.04, 14), CREAM, 0.23 + p, 1.34, 0.3);
            put(ball(0.05, 8), p > 0 ? '#c96a35' : '#7fae4c', 0.23 + p, 1.37, 0.3);
          }
        }, body)
      : null;
    const legs = [-1, 1].map((q) => {
      const m = mesh(() => {
        put(box(0.13, 0.78, 0.14, 0.05), '#33243a', 0, -0.36, 0);
        put(box(0.13, 0.08, 0.24, 0.03), '#1d1418', 0, -0.76, 0.05);
      }, body);
      m.position.set(q * 0.09, 0.8, 0);
      return m;
    });
    return { body, legs, tray, stride: random() * 9, route: null, s: 0, speed: 1, done: null };
  }
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  function send(w: Walker, corners: [number, number][], speed: number, done: () => void) {
    w.route = makeRoute(corners);
    w.s = 0;
    w.speed = speed;
    w.done = done;
    w.body.visible = true;
  }
  function walk(w: Walker, dt: number) {
    if (!w.route) return;
    w.s += w.speed * dt;
    along(w.route, w.s, p1);
    along(w.route, w.s + 0.12, p2);
    w.body.position.set(p1.x, 0, p1.z);
    if (w.s < w.route.length - 0.13) {
      const want = Math.atan2(p2.x - p1.x, p2.z - p1.z);
      const turn = ((want - w.body.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      w.body.rotation.y += turn * Math.min(1, dt * 9);
    }
    w.stride += dt * w.speed * 5.2;
    w.legs[0].rotation.x = Math.sin(w.stride) * 0.55;
    w.legs[1].rotation.x = -Math.sin(w.stride) * 0.55;
    w.body.position.y = Math.abs(Math.cos(w.stride)) * 0.03;
    if (w.s >= w.route.length) {
      w.route = null;
      w.legs.forEach((l) => (l.rotation.x = 0));
      const done = w.done;
      w.done = null;
      done?.();
    }
  }

  /* ---------- tables ---------- */
  const building = options.build !== undefined;
  const life: Restaurant = openRestaurant(random, building ? 'empty' : undefined);
  const hue: Record<SceneTable['state'], string> = {
    empty: '#ffffff', coming: '#19c3bd', order: '#ffd23f', kitchen: '#ff7a1f', eating: '#ff7a1f', bill: '#ff2d78',
  };
  interface TableView {
    t: SceneTable;
    root: THREE.Group;
    people: THREE.Object3D;
    food: THREE.Object3D;
    vase: THREE.Object3D;
    ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    hit: THREE.Mesh;
    sit: number;
    fed: number;
    drop: number;
  }
  const hidden = keep(new THREE.MeshBasicMaterial({ visible: false }));
  const views: TableView[] = life.tables.map((t) => {
    const root = new THREE.Group();
    root.position.set(t.x, 0, t.z);
    scene.add(root);
    const terrace = t.z > 5;
    const seats = seatsOf(t);
    mesh(() => {
      if (t.shape === 'rect') {
        put(box(1.3, 0.06, 0.8, 0.03), WOOD, 0, 0.74, 0);
        for (const a of [-0.42, 0.42]) {
          put(box(0.08, 0.7, 0.08, 0.02), DARK, a, 0.36, 0);
          put(box(0.1, 0.05, 0.6, 0.02), DARK, a, 0.04, 0);
        }
      } else {
        const r = t.shape === 'duo' ? 0.38 : 0.55;
        put(cyl(r, r, 0.055, 32), t.shape === 'duo' ? CREAM : WOOD, 0, 0.74, 0);
        put(cyl(0.045, 0.045, 0.7, 12), DARK, 0, 0.37, 0);
        put(cyl(0.26, 0.29, 0.04, 24), DARK, 0, 0.035, 0);
      }
      for (const [sx, sz, a] of seats) {
        const at = (px: number, py: number, pz: number): Vec3 =>
          [sx + px * Math.cos(a) + pz * Math.sin(a), py, sz - px * Math.sin(a) + pz * Math.cos(a)];
        const c = terrace ? TEAL : RUST;
        put(box(0.44, 0.07, 0.43, 0.035), c, ...at(0, 0.45, 0), [0, a, 0]);
        put(box(0.42, 0.3, 0.05, 0.025), c, ...at(0, 0.78, -0.2), [-0.1, a, 0]);
        for (const q of [-0.17, 0.17]) for (const w of [-0.17, 0.17]) put(cyl(0.018, 0.014, 0.44, 6), DARK, ...at(q, 0.22, w));
        for (const q of [-0.16, 0.16]) put(cyl(0.015, 0.015, 0.25, 6), DARK, ...at(q, 0.59, -0.2));
      }
    }, root);
    const people = mesh(() => seats.forEach(([x, z, a]) => sitter(x - Math.sin(a) * 0.02, z - Math.cos(a) * 0.02, a)), root);
    const food = mesh(() => {
      for (const [x, z] of seats) {
        const l = Math.hypot(x, z);
        const k = t.shape === 'duo' ? 0.24 : 0.36;
        const px = t.shape === 'rect' ? x : (x / l) * k;
        const pz = t.shape === 'rect' ? Math.sign(z) * 0.22 : (z / l) * k;
        put(cyl(0.13, 0.09, 0.025, 20), CREAM, px, 0.785, pz);
        put(ball(0.075, 10), pick(['#c96a35', '#7fae4c', '#e5a45a', '#b8412c']), px, 0.8, pz, [0, random() * 3, 0], [1.1, 0.45, 0.9]);
        put(cyl(0.03, 0.025, 0.12, 10), pick(['#f7d774', '#ffffff', '#e6733a']), px + (z > 0 ? 0.15 : -0.15), 0.83, pz * 0.8);
      }
    }, root);
    const vase = mesh(() => {
      put(cyl(0.05, 0.04, 0.1, 12), TEAL, 0, 0.82, 0);
      for (let i = 0; i < 4; i++) put(bush(0.035), pick(['#c2185b', '#f0a43a', CREAM]), Math.cos(i * 1.6) * 0.04, 0.9 + i * 0.008, Math.sin(i * 1.6) * 0.04);
    }, root);
    const ring = new THREE.Mesh(
      keep(new THREE.RingGeometry(1.08, 1.2, 56)),
      keep(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false })),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.045;
    root.add(ring);
    const hit = new THREE.Mesh(keep(cyl(1.05, 1.05, 1.3, 12)), hidden);
    hit.position.y = 0.65;
    hit.userData.no = t.no;
    root.add(hit);
    const on = seated(t) ? 1 : 0;
    return { t, root, people, food, vase, ring, hit, sit: on, fed: t.state === 'eating' || t.state === 'bill' ? 1 : 0, drop: building ? 0 : 1 };
  });

  /* ---------- plants, lamps, night light ---------- */
  function plant(x: number, z: number, s: number, tree: boolean) {
    put(cyl(0.26 * s, 0.19 * s, 0.42 * s, 18), tree ? '#5a2338' : '#f6e7d5', x, 0.22 * s, z);
    put(cyl(0.035 * s, 0.05 * s, (tree ? 1.3 : 0.5) * s, 8), '#7a4a2c', x, (tree ? 0.95 : 0.6) * s, z);
    for (let i = 0; i < (tree ? 13 : 9); i++) {
      const a = i * 2.4;
      const q = (tree ? 0.42 : 0.26) * s * Math.sqrt(i / 12);
      put(bush((tree ? 0.3 : 0.2) * s), pick(GREENS), x + Math.cos(a) * q * 1.3, ((tree ? 1.75 : 0.95) + random() * 0.4) * s, z + Math.sin(a) * q * 1.3, [a, a, 0], [1, 0.75, 1]);
    }
  }
  const garden = mesh(() => {
    plant(-6.5, -1.9, 1.15, false);
    plant(6.45, -1.75, 1.1, false);
    plant(-6.55, 1.85, 0.95, false);
    plant(6.55, 1.85, 0.95, false);
    plant(-1.45, 5.55, 1, true);
    plant(1.45, 5.55, 1, true);
    plant(-6.4, 5.6, 0.9, true);
    plant(6.4, 5.6, 0.9, true);
    for (const x of [-6.4, -4.4, 4.4, 6.4]) {
      put(box(1.7, 0.5, 0.45, 0.06), '#5a2338', x, 0.27, 8.8);
      for (let i = 0; i < 7; i++) put(bush(0.2 + random() * 0.08), pick(GREENS), x - 0.68 + i * 0.22, 0.62 + random() * 0.12, 8.8 + random() * 0.12 - 0.06);
    }
  });
  const lampGroup = new THREE.Group();
  scene.add(lampGroup);
  const indoor = life.tables.filter((t) => t.z < 5);
  mesh(() => {
    for (const t of indoor) {
      put(cyl(0.008, 0.008, 1, 4), DARK, t.x, 2.5, t.z);
      put(new THREE.SphereGeometry(0.27, 24, 10, 0, 7, 0, Math.PI / 2), '#f0a43a', t.x, 1.92, t.z);
    }
    for (const x of [-6.6, -2.2, 2.2, 6.6]) for (const z of [5.3, 8.75]) put(cyl(0.03, 0.035, 2.7, 8), DARK, x, 1.35, z);
  }, lampGroup);
  const bulbSpots: [number, number, number, number][] = indoor.map((t) => [t.x, 1.9, t.z, 0.09]);
  for (const [a, b] of [[-6.6, -2.2], [-2.2, 2.2], [2.2, 6.6]]) {
    for (const z of [5.3, 8.75]) {
      for (let i = 0; i <= 8; i++) bulbSpots.push([lerp(a, b, i / 8), 2.68 - Math.sin((i / 8) * Math.PI) * 0.35, z, 0.045]);
    }
  }
  const bulbs = new THREE.InstancedMesh(keep(ball(1, 10)), lit('#ffe9c4'), bulbSpots.length);
  bulbSpots.forEach(([x, y, z, r], i) => bulbs.setMatrixAt(i, new THREE.Matrix4().makeScale(r, r, r).setPosition(x, y, z)));
  lampGroup.add(bulbs);
  const halo = keep(canvasTexture(128, 128, (g) => {
    const d = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    d.addColorStop(0, 'rgba(255,255,255,1)');
    d.addColorStop(0.35, 'rgba(255,255,255,.35)');
    d.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = d;
    g.fillRect(0, 0, 128, 128);
  }));
  const glow = keep(new THREE.SpriteMaterial({ map: halo, color: '#ffb35c', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  for (const [x, y, z, r] of bulbSpots) {
    const s = new THREE.Sprite(glow);
    s.position.set(x, y, z);
    s.scale.setScalar(r * 13);
    lampGroup.add(s);
  }
  const poolMat = keep(new THREE.MeshBasicMaterial({ map: halo, color: '#ff9a45', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  const pools = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(1, 1)), poolMat, life.tables.length + 2);
  [...life.tables.map((t) => [t.x, t.z, t.z < 5 ? 3.6 : 2.8]), [5.8, -2.3, 3], [-3.8, -3, 4]].forEach(([x, z, s], i) => {
    helper.position.set(x, 0.03 + i * 0.0006, z);
    helper.rotation.set(-Math.PI / 2, 0, 0);
    helper.scale.set(s, s, s);
    helper.updateMatrix();
    pools.setMatrixAt(i, helper.matrix);
  });
  scene.add(pools);
  const lamps: [THREE.PointLight, number][] = [];
  const lampSpots: [number, number, number, number, string][] = [
    [-4, 1.75, 1.8, 16, '#ffb066'], [4, 1.75, 1.8, 16, '#ffb066'], [4.6, 1.5, -3, 12, '#ff8a40'],
    ...(phone ? [] : [[-3.8, 2, -3.8, 9, '#ffc07a'], [0, 2.4, 7, 14, '#ffb066']] as [number, number, number, number, string][]),
  ];
  for (const [x, y, z, k, c] of lampSpots) {
    const l = new THREE.PointLight(c, 0, 9, 1.8);
    l.position.set(x, y, z);
    scene.add(l);
    lamps.push([l, k]);
  }
  const sky = new THREE.HemisphereLight('#fff3e2', '#c9764f', 1);
  const sun = new THREE.DirectionalLight('#fff0d8', 3);
  sun.position.set(-8, 15, 11);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(phone ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.target.position.set(0, 0, 2);
  scene.add(sky, sun, sun.target);
  const ground = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(90, 90)),
    keep(new THREE.ShadowMaterial({ opacity: 0.22, color: '#5a1f2a' })),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.72;
  ground.receiveShadow = true;
  scene.add(ground);

  /* ---------- staff and guests on foot ---------- */
  const waiters = [person(CREAM, 'waiter'), person(CREAM, 'waiter')];
  const cooks = [person(CREAM, 'cook'), person(CREAM, 'cook')];
  cooks[0].body.position.set(3.1, 0, -3.85);
  cooks[0].body.rotation.y = Math.PI;
  cooks[1].body.position.set(4.9, 0, -3.55);
  const barman = person('#7b2d5b', 'guest');
  barman.body.position.set(-3.5, 0, -4.1);
  waiters.forEach((w, i) => {
    w.body.position.set(PASS[0] - i * 0.7, 0, PASS[1]);
    if (w.tray) w.tray.visible = false;
  });
  const party = [0, 1, 2, 3].map(() => {
    const w = person(pick(CLOTHES), 'guest');
    w.body.visible = false;
    return w;
  });
  const staff = [...waiters, ...cooks, barman];

  /* ---------- the order slip that flies to the kitchen, and coins ---------- */
  const slip = mesh(() => {
    put(box(0.42, 0.56, 0.03, 0.02), CREAM, 0, 0, 0);
    put(box(0.42, 0.13, 0.035, 0.02), '#f2600c', 0, 0.215, 0.003);
    for (let i = 0; i < 3; i++) put(box(0.28 - (i % 2) * 0.08, 0.035, 0.035, 0.01), '#bfa798', 0, 0.06 - i * 0.1, 0.004);
  });
  slip.visible = false;
  let flight: { curve: THREE.QuadraticBezierCurve3; t: number } | null = null;
  const COINS = 26;
  const coins = new THREE.InstancedMesh(
    keep(cyl(0.12, 0.12, 0.035, 18)),
    keep(new THREE.MeshStandardMaterial({ color: '#ffc531', metalness: 0.55, roughness: 0.3, emissive: '#b36b00', emissiveIntensity: 0.35 })),
    COINS,
  );
  coins.count = 0;
  coins.frustumCulled = false;
  scene.add(coins);
  let toss: { at: THREE.Vector3; v: THREE.Vector3; spin: number }[] = [];
  let tossAge = 9;
  function burst(t: SceneTable) {
    tossAge = 0;
    toss = Array.from({ length: COINS }, () => ({
      at: new THREE.Vector3(t.x, 0.9, t.z),
      v: new THREE.Vector3((Math.random() - 0.5) * 3, 3.6 + Math.random() * 3, (Math.random() - 0.5) * 3),
      spin: Math.random() * 6,
    }));
  }

  /* ---------- what happens at the tables ---------- */
  let service = true;
  const ready: SceneTable[] = [];
  const tell = () => {
    drawKitchen();
    onChange?.({ till: life.till, tables: life.tables.map((t) => ({ ...t })) });
  };
  const move = (t: SceneTable, state: SceneTable['state']) => {
    t.state = state;
    t.since = 0;
    tell();
  };
  function act(no: number) {
    const t = life.tables[no - 1];
    const what = serve(life, no);
    if (what === 'sent') {
      const from = new THREE.Vector3(t.x, 1.2, t.z);
      const to = new THREE.Vector3(1.55, 2, -4.6);
      const mid = from.clone().add(to).multiplyScalar(0.5);
      mid.y += 4;
      flight = { curve: new THREE.QuadraticBezierCurve3(from, mid, to), t: 0 };
    }
    if (what === 'paid') burst(t);
    if (what) tell();
  }
  function arrive(t: SceneTable) {
    if (party.some((w) => w.route)) return;
    t.lines = makeOrder(random, t.seats);
    move(t, 'coming');
    party.slice(0, t.seats).forEach((w, i) => {
      const lane = i % 2 ? 0.3 : -0.3;
      send(w, [[lane, DOOR_OUTSIDE + i * 0.7], [lane, aisleOf(t, lane)], [t.x, aisleOf(t, lane)]], 1.7, () => {
        w.body.visible = false;
        if (i === t.seats - 1 && t.state === 'coming') move(t, 'order');
      });
    });
  }
  function carry(w: Walker, lane: number) {
    const t = ready.shift();
    if (!t) return;
    if (w.tray) w.tray.visible = true;
    const way: [number, number][] = [PASS, [lane, PASS[1]], [lane, aisleOf(t, lane)], [t.x, aisleOf(t, lane)]];
    send(w, way, 2, () => {
      if (w.tray) w.tray.visible = false;
      if (t.state === 'kitchen') move(t, 'eating');
      send(w, [...way].reverse(), 2, () => undefined);
    });
  }

  let clock = 0;
  let nextGuests = 3;
  function live(dt: number) {
    clock += dt;
    for (const v of views) {
      const { t } = v;
      t.since += dt;
      if (service && !building) {
        if (t.state === 'kitchen' && t.since > 3 && t.since - dt <= 3) ready.push(t);
        if (t.state === 'eating' && t.since > 16 + t.no * 2.3) move(t, 'bill');
        // Nobody waits forever: the staff take over when the visitor only watches.
        if (waiting(t) && t.since > 15 + t.no * 1.7) act(t.no);
      }
      v.sit = lerp(v.sit, seated(t) ? 1 : 0, damp(6, dt));
      v.fed = lerp(v.fed, t.state === 'eating' || t.state === 'bill' ? 1 : 0, damp(7, dt));
      v.people.visible = v.sit > 0.02;
      v.people.scale.y = Math.max(0.01, v.sit);
      v.food.visible = v.fed > 0.02;
      v.food.scale.set(Math.max(0.01, v.fed), 1, Math.max(0.01, v.fed));
      v.vase.visible = !seated(t);
      v.ring.material.color.set(hue[t.state]);
      v.ring.material.opacity = t.state === 'empty' ? 0.45 : 0.95;
      v.ring.scale.setScalar(waiting(t) ? 1.02 + Math.sin(clock * 4 + t.no) * 0.07 : chosen === t.no ? 1.08 : 1);
      v.ring.visible = !building;
    }
    if (service && !building && (nextGuests -= dt) <= 0) {
      nextGuests = 6;
      const free = life.tables.filter((t) => t.state === 'empty' && t.since > 2);
      if (free.length > 1) arrive(pick(free));
    }
    waiters.forEach((w, i) => {
      if (w.route) walk(w, dt);
      else if (ready.length) carry(w, i ? 0.42 : -0.42);
    });
    party.forEach((w) => walk(w, dt));
    cooks.forEach((c, i) => {
      c.body.rotation.z = Math.sin(clock * 3 + i * 2) * 0.025;
      c.body.position.x += Math.cos(clock * 0.7 + i * 2) * 0.12 * dt;
    });
    barman.body.rotation.y = Math.sin(clock * 0.6) * 0.7;
    fire.scale.set(1 + Math.sin(clock * 11) * 0.03, 1 + Math.sin(clock * 8) * 0.06, 1);

    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 0.95);
      const k = flight.t * flight.t * (3 - 2 * flight.t);
      flight.curve.getPoint(k, slip.position);
      slip.rotation.set(Math.sin(k * 9) * 0.35, k * Math.PI * 4, 0);
      slip.scale.setScalar(1.5 - k * 0.6);
      slip.visible = flight.t < 1;
      if (flight.t >= 1) flight = null;
    }
    tossAge += dt;
    coins.count = tossAge < 1.6 ? COINS : 0;
    if (coins.count) {
      toss.forEach((c, i) => {
        c.v.y -= 11 * dt;
        c.at.addScaledVector(c.v, dt);
        if (c.at.y < 0.08) {
          c.at.y = 0.08;
          c.v.multiplyScalar(0.35).setY(Math.abs(c.v.y));
        }
        helper.position.copy(c.at);
        helper.rotation.set(c.spin + tossAge * 9, c.spin, tossAge * 5);
        helper.scale.setScalar(clamp01((1.6 - tossAge) * 3));
        helper.updateMatrix();
        coins.setMatrixAt(i, helper.matrix);
      });
      coins.instanceMatrix.needsUpdate = true;
    }
  }

  /* ---------- furnishing the room while the sign-up form is filled in ---------- */
  let level = options.build ?? 1;
  let shownLevel = building ? 0 : 1;
  const overshoot = (t: number) => (t >= 1 ? 1 : 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2));
  /** 0..1 within the window [a, b] of the build level. */
  const during = (a: number, b: number) => overshoot(clamp01((shownLevel - a) / (b - a)));
  function furnish(dt: number) {
    if (!building) return;
    shownLevel = calm ? level : Math.min(level, shownLevel + dt * 0.35, Math.max(shownLevel, level));
    if (level < shownLevel) shownLevel = level;
    views.forEach((v, i) => {
      const a = 0.12 + i * 0.045;
      v.drop = during(a, a + 0.12);
      v.root.visible = v.drop > 0.01;
      v.root.scale.setScalar(Math.max(0.01, v.drop));
      v.root.position.y = (1 - Math.min(1, v.drop)) * 1.6;
      const guests = shownLevel > 0.93 && i % 3 !== 2;
      if (guests !== seated(v.t)) v.t.state = guests ? 'eating' : 'empty';
    });
    garden.scale.y = Math.max(0.01, during(0.6, 0.78));
    garden.visible = garden.scale.y > 0.02;
    lampGroup.visible = shownLevel > 0.74;
    staff.forEach((w, i) => (w.body.visible = shownLevel > 0.82 + i * 0.02));
  }

  /* ---------- camera, light and labels ---------- */
  let shot = options.shot;
  const from = new THREE.Vector3(...shot.from);
  const at = new THREE.Vector3(...shot.at);
  let fov = shot.fov ?? 26;
  let evening = shot.evening;
  let shiftX = 0;
  let shiftY = 0;
  let width = 1;
  let height = 1;
  let yaw = 0;
  let yawTo = 0;
  let snap = true;
  let chosen: number | null = null;

  const wantFrom = new THREE.Vector3();
  const wantAt = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 1, 0);
  function view(dt: number) {
    const k = snap || calm ? 1 : damp(3.2, dt);
    const tall = width / height < 0.9;
    wantAt.set(...shot.at);
    wantFrom.set(...shot.from).sub(wantAt);
    // Keep the width of the room in view on narrower screens.
    const fit = tall ? (shot.tall ?? 1.55) : Math.max(1, 1.5 / (width / height));
    wantFrom.multiplyScalar(fit).add(wantAt);
    from.lerp(wantFrom, k);
    at.lerp(wantAt, k);
    fov = lerp(fov, shot.fov ?? 26, k);
    evening = lerp(evening, shot.evening, k);
    const [sx, sy] = tall ? (shot.shiftTall ?? [0, 0]) : (shot.shift ?? [0, 0]);
    shiftX = lerp(shiftX, sx, k);
    shiftY = lerp(shiftY, sy, k);
    yaw = lerp(yaw, yawTo, damp(5, dt));
    camera.position.copy(from).sub(at).applyAxisAngle(axis, yaw).add(at);
    camera.fov = fov;
    camera.aspect = width / height;
    camera.lookAt(at);
    camera.setViewOffset(width, height, -shiftX * width, -shiftY * height, width, height);
    camera.updateMatrixWorld();
  }
  const mix = new THREE.Color();
  function light(dt: number) {
    const e = building ? evening * clamp01((shownLevel - 0.74) * 6) : evening;
    sky.intensity = lerp(0.75, 0.3, e);
    sky.color.set('#fff3e2').lerp(mix.set('#b58ad0'), e);
    sun.intensity = lerp(3.1, 0.5, e);
    sun.color.set('#fff0d8').lerp(mix.set('#c79cff'), e);
    scene.environmentIntensity = lerp(0.5, 0.13, e);
    for (const [l, k] of lamps) l.intensity = k * lerp(0.06, 1, e);
    glow.opacity = 0.75 * e;
    poolMat.opacity = 0.4 * e;
    renderer.toneMappingExposure = lerp(1, 1.12, e);
    for (const w of walls) {
      const open = p1.copy(camera.position).sub(w.at).dot(w.inward) > 0 ? 1 : 0;
      w.open = snap ? open : lerp(w.open, open, damp(7, dt));
      w.upper.visible = w.open > 0.02;
      w.upper.scale.y = Math.max(0.001, w.open);
    }
  }
  function placeLabels() {
    views.forEach((v, i) => {
      const el = labels[i];
      if (!el) return;
      p1.set(v.t.x, 1.72, v.t.z).project(camera);
      el.style.transform = `translate(${(((p1.x + 1) / 2) * width).toFixed(1)}px,${(((1 - p1.y) / 2) * height).toFixed(1)}px) translate(-50%,-50%)`;
    });
  }

  /* ---------- pointer: tap a table, drag sideways to look around ---------- */
  const ray = new THREE.Raycaster();
  let down: { x: number; y: number; yaw: number } | null = null;
  const find = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    return ray.intersectObjects(views.map((v) => v.hit))[0]?.object.userData.no as number | undefined;
  };
  const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY, yaw: yawTo });
  const onMove = (e: PointerEvent) => {
    if (down) yawTo = Math.max(-0.9, Math.min(0.9, down.yaw - (e.clientX - down.x) * 0.004));
    else if (e.pointerType === 'mouse' && onPick) canvas.style.cursor = find(e) ? 'pointer' : 'grab';
  };
  const onUp = (e: PointerEvent) => {
    const d = down;
    down = null;
    if (!d || !onPick || e.target !== canvas || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7) return;
    const no = find(e);
    if (no) onPick(no);
  };
  const onCancel = () => (down = null);
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  const onLost = () => onFail?.();
  canvas.addEventListener('webglcontextlost', onLost);

  /* ---------- the loop ---------- */
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    snap = true;
  }
  const watcher = new ResizeObserver(resize);
  watcher.observe(canvas);

  let frame = 0;
  let previous = 0;
  let slow = 0;
  let paused = false;
  let first = true;
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const gap = now - previous;
    previous = now;
    const dt = Math.min(0.05, gap / 1000);
    // Drop resolution, never frames, when the device cannot keep up.
    slow = gap > 34 && gap < 400 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 45 && ratio > 0.8) {
      ratio = Math.max(0.8, ratio - 0.35);
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      slow = 0;
    }
    live(dt);
    furnish(dt);
    view(dt);
    light(dt);
    snap = false;
    placeLabels();
    renderer.render(scene, camera);
    if (first) {
      first = false;
      options.onReady?.();
    }
  }
  function start() {
    cancelAnimationFrame(frame);
    if (paused) return;
    previous = performance.now();
    frame = requestAnimationFrame(tick);
  }

  drawSign(options.sign);
  // The canvas cannot wait for the web font by itself.
  document.fonts?.load?.('800 40px Gabarito').then(() => drawSign(signText)).catch(() => undefined);
  resize();
  tell();
  start();

  return {
    setShot(next, instant) {
      shot = next;
      if (instant) snap = true;
      yawTo = 0;
      // By evening every seat is taken.
      if (next.evening === 1 && service && !building) {
        for (const t of life.tables) if (t.state === 'empty') Object.assign(t, { state: 'eating', since: random() * 8 });
        tell();
      }
    },
    setSign(text) {
      if (text !== signText) drawSign(text);
    },
    setBuild(next) {
      level = clamp01(next);
    },
    setService(open) {
      if (open === service) return;
      service = open;
      ready.length = 0;
      for (const t of life.tables) {
        t.state = open ? pick(['eating', 'order', 'bill', 'eating']) : 'empty';
        t.since = open ? random() * 6 : 0;
      }
      if (!open) {
        party.forEach((w) => {
          w.route = null;
          w.body.visible = false;
        });
      }
      tell();
    },
    act,
    orderFrom(no, lines) {
      const t = life.tables[no - 1];
      if (t.state === 'kitchen' || !service) return;
      if (lines) t.lines = lines;
      else if (t.state !== 'order') t.lines = makeOrder(random, t.seats);
      t.state = 'order';
      act(no);
    },
    select(no) {
      chosen = no;
    },
    pause(next) {
      if (next === paused) return;
      paused = next;
      start();
    },
    dispose() {
      paused = true;
      cancelAnimationFrame(frame);
      watcher.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('webglcontextlost', onLost);
      trash.forEach((x) => x.dispose());
      bulbs.dispose();
      pools.dispose();
      coins.dispose();
      renderer.dispose();
    },
  };
}
