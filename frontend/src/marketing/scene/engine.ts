import * as THREE from 'three';
import { arrangeVenue } from '../../features/floor-plan/venue3d/arrange';
import { placeZones } from '../../features/floor-plan/venue3d/building';
import type { AlertKind } from '../../features/floor-plan/venueAlerts';
import { loadSurfaces } from '../../features/floor-plan/venue3d/world/material';
import { Pace } from '../../features/floor-plan/venue3d/world/pace';
import { peopleShapes } from '../../features/floor-plan/venue3d/world/people';
import { openRenderer } from '../../features/floor-plan/venue3d/world/renderer';
import { GREEN, LAMPS } from '../../features/floor-plan/venue3d/world/room';
import { STAFF, VenueScene } from '../../features/floor-plan/venue3d/world/scene';
import surfacesUrl from '../../features/floor-plan/venue3d/world/assets/surfaces.webp?url';
import { TableStatus } from '../../types';
import { createRandom, openRestaurant, waiting, type OrderLine, type Restaurant } from './model';
import { ORIGIN, planOf, tableId } from './plan';
import { Service } from './service';
import type { Shot } from './shots';
import { Toys } from './toys';

/**
 * The living restaurant of the homepage and the sign-in screens: the 3D venue
 * of the product with a little game on top.
 *
 * Plain three.js on purpose: the page drives it from scroll and form state,
 * and React must not re-render sixty times a second.
 */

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
  /** The first good picture is there. */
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

/** Narrow like a long lens: the room looks like a model on a table. */
const FOV = 20;
/** Table buttons hang here, over the heads of the guests. */
const LABEL_Y = 1.5;
/** Directions of light to work out per frame while the still picture is on. */
const HIDDEN_LOOKS = 5;
/** After this long without a hand on the page half the frames are enough. */
const REST_MS = 30_000;
/** What stands from which moment of the furnishing on; tables come one by one. */
const FIRST_TABLE = 0.12;
const NEXT_TABLE = 0.045;
const FROM: [string, number][] = [[GREEN, 0.6], [LAMPS, 0.74], [STAFF, 0.82]];
const LAMPS_ON = 0.74;
const GUESTS = 0.93;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const damp = (rate: number, dt: number) => 1 - Math.exp(-dt * rate);
const rad = (degrees: number) => (degrees * Math.PI) / 180;

export function createEngine(options: EngineOptions): Engine {
  const { canvas, onChange, onPick, onFail, calm = false } = options;
  const labels = options.labels ?? [];
  const building = options.build !== undefined;

  const pace = new Pace();
  const gl = openRenderer(() => onFail?.(), canvas);
  const scene = new VenueScene(gl, !pace.quality.rich);
  const toys = new Toys();
  scene.root.add(toys.group);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);

  /* ---------- the plan, and what happens in it ---------- */
  const random = createRandom();
  const life = openRestaurant(random, building ? 'empty' : undefined);
  const zones = planOf(life.tables);
  const placed = placeZones(zones);
  const arrangement = arrangeVenue(placed, { zoneId: null, level: 0 });
  const spots = new Map(zones.flatMap((z) => z.tables).map((t) => [t.id, t]));
  const place = (no: number): [number, number] => [life.tables[no - 1].x + ORIGIN.x, life.tables[no - 1].z + ORIGIN.z];

  let sign = options.sign;
  let chosen: number | null = null;
  let built: Set<string> | undefined = building ? new Set() : undefined;
  let dirty = true;
  /** What people did in the last step; the tables change after it, not in the middle. */
  let news: ['seated' | 'served', number][] = [];
  const onNews = (what: 'seated' | 'served', id: string) => void news.push([what, Number(spots.get(id)!.number)]);

  function show() {
    const alerts = new Map<string, AlertKind>();
    for (const t of life.tables) {
      const spot = spots.get(tableId(t.no))!;
      spot.status = t.state === 'empty' ? TableStatus.AVAILABLE : TableStatus.OCCUPIED;
      spot.activeOrderCount = t.state === 'eating' || t.state === 'bill' || service.cooked.has(t.no) ? 1 : 0;
      // Only where somebody can do something about it.
      if (onPick && waiting(t)) alerts.set(spot.id, t.state === 'bill' ? 'bill' : 'order');
    }
    scene.set({
      placed, arrangement, street: false, alive: !calm, name: sign, alerts, mute: true, built, onNews,
      selectedIds: new Set(chosen ? [tableId(chosen)] : []),
    });
    dirty = true;
  }
  function changed() {
    show();
    toys.cooking(life.tables);
    onChange?.({ till: life.till, tables: life.tables.map((t) => ({ ...t })) });
  }
  const service = new Service(life, random, {
    changed,
    sent: (t) => !calm && toys.send(...place(t.no)),
    paid: (t) => !calm && toys.pay(...place(t.no)),
  }, calm);

  /* ---------- furnishing the room while the sign-up form is filled in ---------- */
  let level = clamp01(options.build ?? 1);
  let shownLevel = building ? 0 : 1;
  function furnish(dt: number) {
    if (!building || shownLevel === level) return;
    shownLevel = calm || level < shownLevel ? level : Math.min(level, shownLevel + dt * 0.35);
    const now = new Set(FROM.filter(([, from]) => shownLevel > from).map(([what]) => what));
    life.tables.forEach((t, i) => {
      if (shownLevel > FIRST_TABLE + i * NEXT_TABLE) now.add(tableId(t.no));
    });
    const guests = shownLevel > GUESTS;
    if (now.size === built!.size && guests === (life.tables[0].state !== 'empty')) return;
    built = now;
    for (const [i, t] of life.tables.entries()) t.state = guests && i % 3 !== 2 ? 'eating' : 'empty';
    changed();
  }

  /* ---------- camera and labels ---------- */
  let shot = options.shot;
  const at = new THREE.Vector3(...shot.at);
  const wanted = new THREE.Vector3();
  const now = { turn: rad(shot.turn), tilt: rad(shot.tilt), far: shot.far, evening: shot.evening, x: 0, y: 0, yaw: 0 };
  let yawTo = 0;
  let snap = true;
  let width = 0;
  let height = 0;
  const dir = new THREE.Vector3();
  const before = new THREE.Vector3();

  /** True while the picture moves. */
  function view(dt: number): boolean {
    const jump = snap;
    const k = jump || calm ? 1 : damp(3.2, dt);
    snap = false;
    const tall = width / height < 0.9;
    // Keep the width of the room in view on narrower screens.
    const fit = tall ? (shot.tall ?? 1.55) : Math.max(1, (1.5 * height) / width);
    const [x, y] = (tall ? shot.shiftTall : shot.shift) ?? [0, 0];
    at.lerp(wanted.set(...shot.at), k);
    now.turn = lerp(now.turn, rad(shot.turn), k);
    now.tilt = lerp(now.tilt, rad(shot.tilt), k);
    now.far = lerp(now.far, shot.far * fit, k);
    now.evening = Math.abs(shot.evening - now.evening) < 0.002 ? shot.evening : lerp(now.evening, shot.evening, k);
    const slide = Math.abs(x - now.x) + Math.abs(y - now.y);
    now.x = lerp(now.x, x, k);
    now.y = lerp(now.y, y, k);
    now.yaw = lerp(now.yaw, yawTo, damp(5, dt));
    const turn = now.turn + now.yaw;
    dir.set(Math.sin(turn) * Math.cos(now.tilt), Math.sin(now.tilt), Math.cos(turn) * Math.cos(now.tilt)).multiplyScalar(now.far);
    before.copy(camera.position);
    camera.position.set(at.x + ORIGIN.x, at.y, at.z + ORIGIN.z).add(dir);
    camera.lookAt(at.x + ORIGIN.x, at.y, at.z + ORIGIN.z);
    camera.aspect = width / height;
    camera.setViewOffset(width, height, -now.x * width, -now.y * height, width, height);
    camera.updateMatrixWorld();
    return jump || slide > 1e-4 || before.distanceTo(camera.position) > 1e-3;
  }
  function placeLabels() {
    life.tables.forEach((t, i) => {
      const el = labels[i];
      if (!el) return;
      const p = wanted.set(t.x + ORIGIN.x, LABEL_Y, t.z + ORIGIN.z).project(camera);
      el.style.transform = `translate(${(((p.x + 1) / 2) * width).toFixed(1)}px,${(((1 - p.y) / 2) * height).toFixed(1)}px) translate(-50%,-50%)`;
    });
  }

  /* ---------- pointer: tap a table, drag sideways to look around ---------- */
  const ray = new THREE.Raycaster();
  let touched = performance.now();
  let down: { x: number; y: number; yaw: number } | null = null;
  let over: PointerEvent | null = null;
  const touch = () => (touched = performance.now());
  const find = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    return scene.tableAt(ray.ray);
  };
  /** Once a frame at most, however fast the mouse reports. */
  function hover() {
    if (!over) return;
    const id = (over.target === canvas && find(over)?.id) || null;
    over = null;
    canvas.style.cursor = id ? 'pointer' : 'grab';
    if (scene.hover(id)) dirty = true;
  }
  const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY, yaw: yawTo });
  const onMove = (e: PointerEvent) => {
    touch();
    if (down) yawTo = Math.max(-0.9, Math.min(0.9, down.yaw - (e.clientX - down.x) * 0.004));
    else if (e.pointerType === 'mouse' && onPick) over = e;
  };
  const onUp = (e: PointerEvent) => {
    const d = down;
    down = null;
    if (!d || !onPick || e.target !== canvas || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7) return;
    const table = find(e);
    if (table) onPick(Number(table.number));
  };
  const onCancel = () => (down = null);
  const onLost = () => onFail?.();
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('webglcontextlost', onLost);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('scroll', touch, { passive: true });

  /* ---------- the loop ---------- */
  let resized = true;
  const watcher = new ResizeObserver(() => {
    resized = true;
    wake();
  });
  watcher.observe(canvas);
  function resize() {
    resized = false;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    gl.setPixelRatio(pace.sharpness);
    gl.setSize(width, height, false);
    snap = dirty = true;
  }

  let frame = 0;
  let last = 0;
  let paused = false;
  let gone = false;
  let loaded = false;
  /** Drawn once, so that nothing has to be prepared any more when it is shown. */
  let warm = false;
  let ready = false;

  function wake() {
    if (!frame && !paused && !gone && loaded) frame = requestAnimationFrame(tick);
  }
  function tick(time: number) {
    frame = 0;
    if (resized) resize();
    if (!width || !height) return;
    wake();
    const rest = ready && time - touched > REST_MS;
    if (last && time - last < (rest ? 30 : 12.5)) return;
    const dt = last ? Math.min(0.05, (time - last) / 1000) : 1 / 60;
    last = time;

    if (!building) service.step(dt);
    furnish(dt);
    hover();
    const moving = view(dt);
    const flying = toys.step(dt);
    const evening = building ? now.evening * clamp01((shownLevel - LAMPS_ON) * 6) : now.evening;
    const busy = scene.step(dt, dir, evening, ready ? pace.light : HIDDEN_LOOKS);
    const heard = news;
    news = [];
    if (!building) for (const [what, no] of heard) service[what](no);

    const pixel = (2 * Math.tan(rad(FOV / 2))) / height;
    const metre = now.far * pixel;
    scene.look(pixel, metre > 0.03, (1.35 / metre) * gl.getPixelRatio());
    if (moving) placeLabels();
    // Under the still picture only the light is worked on.
    if (ready ? !calm || moving || flying || busy || dirty || pace.watching : !warm) {
      scene.draw(gl, camera);
      warm = true;
      dirty = false;
    }
    if (!ready) {
      if (busy || !scene.lit) return;
      ready = dirty = true;
      options.onReady?.();
      return;
    }
    if (rest) return pace.pause();
    const verdict = pace.tick(time, busy);
    if (verdict === 'change') {
      scene.simplify(!pace.quality.rich);
      resized = true;
    }
  }

  if (shot.evening === 1 && !building) service.fill();
  changed();
  // The canvas cannot wait for the web font by itself.
  document.fonts?.load?.('800 40px Gabarito').then(() => !gone && toys.cooking(life.tables, true)).catch(() => undefined);
  // They come from the same place as the page; without them there is no picture.
  loadSurfaces(surfacesUrl, gl.capabilities.getMaxAnisotropy() >= 8 ? 8 : 4).then((surfaces) => {
    if (gone) return;
    scene.populate(peopleShapes(), surfaces);
    loaded = true;
    wake();
  }).catch(() => !gone && onFail?.());

  return {
    setShot(next, instant) {
      if (next === shot) return;
      shot = next;
      if (instant) snap = true;
      yawTo = 0;
      touch();
      if (next.evening === 1 && !building) service.fill();
    },
    setSign(text) {
      if (text === sign) return;
      sign = text;
      show();
    },
    setBuild(next) {
      level = clamp01(next);
      touch();
    },
    setService(open) {
      if (building) return;
      service.open(open);
      // Nobody has to wait until everybody has walked in again.
      if (open) scene.settle();
    },
    act: (no) => service.act(no),
    orderFrom: (no, lines) => service.orderFrom(no, lines),
    select(no) {
      if (no === chosen) return;
      chosen = no;
      show();
    },
    pause(next) {
      if (next === paused) return;
      paused = next;
      last = 0;
      pace.pause();
      if (next) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else wake();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(frame);
      watcher.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('webglcontextlost', onLost);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('scroll', touch);
      toys.dispose();
      scene.dispose();
      gl.dispose();
    },
  };
}
