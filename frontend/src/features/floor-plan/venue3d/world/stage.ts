import * as THREE from 'three';
import type { FloorElement, FloorPlanTable, FloorZone } from '../../../../types';
import type { AlertKind } from '../../venueAlerts';
import { arrangeStudio, arrangeVenue, type Arrangement, type ShownZone } from '../arrange';
import { elementCenter, placeZones, type PlacedZone } from '../building';
import { eveningAt } from '../daylight';
import { WORDS_BELOW, frameVenue, type Edges, type Panels } from '../framing';
import { streetRule, type Run } from '../streetRule';
import { Device } from './device';
import type { LightOrder } from './light';
import { loadSurfaces } from './material';
import { VENUE_VIEW } from './model';
import { setMood } from './mood';
import { Outside } from './outside';
import { Pace } from './pace';
import { peopleShapes } from './people';
import { openRenderer } from './renderer';
import { FOV, Rig, type Close, type Post } from './rig';
import { VenueScene } from './scene';
import type { Cover } from './spread';
import surfacesUrl from './assets/surfaces.webp?url';

/**
 * Canvas, clock, camera and pointer of a 3D venue. Draws only what somebody
 * can see: nothing in a hidden tab, half as many frames once nobody has
 * touched it for a while, and a still model only when something changed.
 */

export type DayTime = 'auto' | 'day' | 'evening';

export interface Near {
  /** Of a table, a bar or a kitchen. */
  id: string;
  /** Metres one pixel shows: as close in a low strip as on a whole page. */
  scale: number;
}

export interface StageProps {
  zones: FloorZone[];
  focusZoneId: string | null;
  focusLevel: number | null;
  alive: boolean;
  inPlace: boolean;
  name?: string;
  dayTime: DayTime;
  inset: Edges;
  panels?: Panels;
  /** A table or a piece of the plan to stand close to from the first moment on, instead of showing the whole venue. */
  near?: Near;
  selectedIds?: ReadonlySet<string>;
  alerts?: ReadonlyMap<string, AlertKind>;
  callText?: Partial<Record<AlertKind, string>>;
  money?: (amount: number) => string;
  onTableClick?: (table: FloorPlanTable) => void;
  /** A flight to it is about to begin, or on its way: until then the venue before stays as it is. */
  covered: boolean;
}

export interface StageEvents {
  /** The first picture is there. */
  ready: () => void;
  /** 0 daylight … 1 dark. */
  evening: (k: number) => void;
  /** Even the simplest picture crawls on this device. */
  slow: () => void;
  /** It cannot go on: the graphics context is gone, or something did not load. */
  lost: () => void;
}

/** Where the camera of the venue stands, and the box on the screen it draws into. */
export interface Goal extends Post {
  /** Of the box, in pixels from the corner of the screen. */
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Brings the camera to the venue through a bigger world, across the whole page. The stage draws both into one picture. */
export interface Approach {
  /** The canvas hangs in here meanwhile. */
  readonly screen: HTMLElement;
  readonly camera: THREE.PerspectiveCamera;
  /** From the venue towards the camera. */
  readonly back: THREE.Vector3;
  /** Metres one pixel covers at a distance of one metre. */
  readonly pixel: number;
  /** The most picture points for one CSS pixel. */
  readonly dots: number;
  /** How much of its height the venue has reached; 0: nobody can see it. */
  readonly risen: number;
  /** The venue on the stage is the one it comes from, and still to be seen: the next one has to wait. */
  readonly holds: boolean;
  /** The camera has arrived, or there is no flight any more. */
  readonly over: boolean;
  /** At the beginning: the venue it comes from is on show, and there the camera stands. */
  leave(goal: Goal): void;
  /** Light for its world, a piece at a time: it comes before that of the venue. */
  light(): LightOrder | null;
  /** One step in time. `goal`: as soon as there is a venue to show; `soon`: there is going to be one. */
  step(gl: THREE.WebGLRenderer, dt: number, evening: number, goal: Goal | 'soon' | null): void;
  /** Draws its world, and nothing of the venue. */
  draw(gl: THREE.WebGLRenderer): void;
  /** The whole picture is there. */
  drawn(canvas: HTMLCanvasElement): void;
}
export type { LightOrder };

/** Storeys that hang apart are looked into from further above. */
const STACK_VIEW = new THREE.Vector3(0.58, 0.6, 0.58);

/** After this long without a touch half the frames are enough. */
const REST_MS = 60_000;
/** So many frames tell what the page has to do for one. */
const FRAMES = 12;
/** The words over the tables take this long to come up once the camera is there. */
const CAPTIONS_S = 0.45;
/** A flight across the whole page has no more picture points than this, however fine the screen is. */
const MOST_DOTS = 4.6e6;

const wantsCalm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** What the camera frames: the rooms with the slab under them and the lower half of their walls. */
function boundsOf(arrangement: Arrangement): THREE.Box3 {
  const box = new THREE.Box3();
  for (const { placed: p, y, mode } of arrangement.framed) {
    const top = mode === 'stacked' ? 1.3 : 2.1;
    const rim = 0.15;
    box.expandByPoint(new THREE.Vector3(p.x - rim, y - 0.25, p.y - rim));
    box.expandByPoint(new THREE.Vector3(p.x + p.width + rim, y + top, p.y + p.depth + rim));
  }
  if (box.isEmpty()) box.set(new THREE.Vector3(), new THREE.Vector3(8, 2, 6));
  return box;
}

/** A table at the height where its number floats. */
function tableAt({ placed: p, y }: ShownZone, t: FloorPlanTable): THREE.Vector3 {
  const k = p.zone.unitsPerMeter || 100;
  return new THREE.Vector3(p.x + (t.posX + t.width / 2) / k, y + 1, p.y + (t.posY + t.height / 2) / k);
}

function middleOf({ placed: p, y }: ShownZone, e: FloorElement): THREE.Vector3 {
  const k = p.zone.unitsPerMeter || 100;
  const c = elementCenter(e);
  return new THREE.Vector3(p.x + c.x / k, y + 1, p.y + c.y / k);
}

export class Stage {
  readonly gl: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly scene: VenueScene;
  readonly rig: Rig;
  /** There will be no more pictures. */
  dead = false;
  private calm = wantsCalm();
  private props: StageProps | null = null;
  private events: StageEvents | null = null;
  private host: HTMLElement | null = null;
  private pending = false;
  private zones: FloorZone[] | null = null;
  private placed: PlacedZone[] = [];
  private arrangement: Arrangement | null = null;
  private arrangedBy = '';
  private frame = 0;
  private last = 0;
  private active = 0;
  private dirty = true;
  private resized = true;
  private width = 0;
  private height = 0;
  private onScreen = true;
  private loaded = false;
  private shown = false;
  private evening = { now: 0, to: 0, told: -1, first: true };
  private far = false;
  private pace = new Pace();
  private device: Device;
  private street = streetRule();
  /** Milliseconds the page worked for each of the latest frames. */
  private work: number[] = [];
  private builtAt = 0;
  private buildTook = 0;
  private pointer: { x: number; y: number } | null = null;
  private press: { id: number; x: number; y: number; far: boolean } | null = null;
  private observers: { disconnect: () => void }[] = [];
  private clock = 0;
  private approach: Approach | null = null;
  private landed: (() => void) | null = null;
  /** Somebody else looks at it now: what is on show is still that of the one before. */
  private fresh = true;
  /** Where the venue was on the screen when it was last there. */
  private box = { left: 0, top: 0 };
  /** Picture points for one CSS pixel in the air. */
  private dots = 0;
  /** The graphics chip knows all of the venue. */
  private warm = false;
  /** Sees the venue while it comes up out of the ground. */
  private eye = new THREE.PerspectiveCamera();
  /** What is written over the venue: how far it has come. */
  private captions = 1;

  constructor() {
    this.gl = openRenderer(() => this.lose());
    this.canvas = this.gl.domElement;
    this.device = new Device(this.gl.getContext() as WebGL2RenderingContext);
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', touchAction: 'none', outline: 'none' });
    this.scene = new VenueScene(this.gl, !this.pace.quality.rich);
    this.rig = new Rig(this.canvas, this.calm, this.touch, this.redraw);
    this.canvas.addEventListener('webglcontextlost', this.lose);
    this.canvas.addEventListener('pointerdown', this.down);
    this.canvas.addEventListener('pointermove', this.hoverAt);
    this.canvas.addEventListener('pointerup', this.up);
    this.canvas.addEventListener('pointercancel', this.cancel);
    this.canvas.addEventListener('pointerleave', this.leave);
    // They come from the same place as the page; without them there is no picture.
    loadSurfaces(surfacesUrl).then((surfaces) => {
      if (this.dead) return;
      this.scene.populate(peopleShapes(), surfaces);
      this.loaded = true;
      this.wake();
    }).catch(() => this.lose());
  }

  attach(host: HTMLElement, events: StageEvents) {
    this.host = host;
    this.events = events;
    this.fresh = true;
    this.shown = false;
    this.evening.first = !this.approach;
    this.evening.told = -1;
    this.resized = this.pending = true;
    this.active = performance.now();
    if (!this.approach) host.append(this.canvas);
    const size = new ResizeObserver(() => {
      this.resized = true;
      this.wake();
    });
    size.observe(host);
    const sight = new IntersectionObserver((list) => {
      this.onScreen = list[list.length - 1].isIntersecting;
      this.wake();
    });
    sight.observe(host);
    this.observers = [size, sight];
    document.addEventListener('visibilitychange', this.wake);
    this.clock = window.setInterval(this.readClock, 60_000);
  }

  detach() {
    for (const o of this.observers) o.disconnect();
    this.observers = [];
    window.clearInterval(this.clock);
    if (!this.approach) this.rest();
    this.canvas.style.cursor = '';
    this.scene.hover(null);
    this.host = this.events = this.props = null;
    this.pointer = this.press = null;
    this.pace.pause();
  }

  /** Nobody looks at it any more. */
  private rest() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    document.removeEventListener('visibilitychange', this.wake);
    this.canvas.remove();
  }

  show(props: StageProps) {
    const before = this.props;
    this.props = props;
    if (before && before.focusZoneId === props.focusZoneId && before.focusLevel === props.focusLevel && before.zones === props.zones
      && before.alerts === props.alerts && before.selectedIds === props.selectedIds && before.name === props.name && before.inPlace === props.inPlace
      && before.alive === props.alive && before.dayTime === props.dayTime && before.callText === props.callText && before.money === props.money && before.panels === props.panels
      && before.near?.id === props.near?.id && before.near?.scale === props.near?.scale
      && before.covered === props.covered && (['top', 'right', 'bottom', 'left'] as const).every((k) => before.inset[k] === props.inset[k])) return;
    this.pending = true;
    if (before && (before.focusZoneId !== props.focusZoneId || before.focusLevel !== props.focusLevel || before.selectedIds !== props.selectedIds)) this.active = performance.now();
    this.readClock();
    this.wake();
  }

  private readClock = () => {
    const { props } = this;
    if (!props) return;
    const to = !props.inPlace ? 0 : props.dayTime === 'auto' ? eveningAt(new Date()) : props.dayTime === 'evening' ? 1 : 0;
    if (to === this.evening.to) return;
    this.evening.to = to;
    this.dirty = true;
    this.wake();
  };

  /** There is something new to draw. */
  wake = () => {
    if (!this.frame && (this.host || this.approach)) this.frame = requestAnimationFrame(this.tick);
  };
  private redraw = () => {
    this.dirty = true;
    this.wake();
  };
  private touch = () => {
    this.active = performance.now();
    this.redraw();
  };

  // ---- time -------------------------------------------------------------

  private tick = (now: number) => {
    this.frame = 0;
    if (this.approach) return this.come(now, this.approach);
    const { props, events } = this;
    if (!props || !events || props.covered || !this.loaded || this.dead || document.hidden || !this.onScreen) {
      this.last = 0;
      return;
    }
    const lively = props.alive && !this.calm;
    const rest = lively && now - this.active > REST_MS;
    if (this.last && now - this.last < (rest ? 30 : 12.5)) return this.wake();
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    const began = performance.now();

    if (this.pending && now - this.builtAt >= this.buildTook * 3) {
      const start = performance.now();
      this.take(props);
      this.pending = false;
      this.dirty = true;
      this.buildTook = performance.now() - start;
      this.builtAt = now;
    }
    if (!this.arrangement) return this.wake();
    if (this.resized) this.resize();
    if (!this.width || !this.height) return;

    this.darken(lively ? dt : Infinity);
    const e = this.evening;
    const moving = this.rig.step(dt, lively);
    const dir = this.rig.camera.position.clone().sub(this.rig.orbit.target);
    let busy = this.scene.step(dt, dir, e.now, this.shown && this.pace.measured);
    if (this.captions < 1) {
      this.captions = Math.min(1, this.captions + dt / CAPTIONS_S);
      this.caption();
      busy = true;
    }
    if (this.look(this.shown ? dt : Infinity)) busy = true;
    if (this.pointer) this.point();
    if (lively || moving || busy || this.dirty) {
      this.scene.draw(this.gl, this.rig.camera);
      this.dirty = false;
    }
    if (!this.shown && this.scene.lit) {
      this.shown = true;
      events.ready();
    }
    if (this.shown) this.watch(now, rest, busy, performance.now() - began);
    if (lively || moving || busy || this.pending || this.pace.watching || (!this.pace.measured && this.shown)) this.wake();
    else this.last = 0;
  };

  /** The labels come up slowly; close to a kitchen or a bar there are none, nobody is served there. */
  private caption() {
    const { near } = this.props ?? {};
    const quiet = near && !this.placed.some((p) => p.zone.tables.some((t) => t.id === near.id));
    this.scene.captions = quiet ? 0 : 1 - (1 - this.captions) ** 3;
  }

  /** The evening comes, or goes. */
  private darken(dt: number) {
    const e = this.evening;
    if (e.now === e.to && !e.first && e.told >= 0) return;
    e.now = e.first || Math.abs(e.to - e.now) < 0.004 ? e.to : e.to - (e.to - e.now) * Math.exp(-1.6 * dt);
    e.first = false;
    const told = Math.round(e.now * 50) / 50;
    if (told !== e.told) this.events?.evening((e.told = told));
    this.dirty = true;
  }

  // ---- arrival ------------------------------------------------------------

  /**
   * Lets `approach` bring the camera; meanwhile the canvas hangs in its screen
   * and the venue gets ready. `leaves`: what is on show now is the venue it
   * comes from. `landed`: it is back where the venue is on the page.
   */
  depart(approach: Approach, leaves: boolean, landed: () => void) {
    const from = leaves && this.scene.lit ? this.goal(approach) : null;
    this.approach = approach;
    this.last = this.dots = 0;
    this.warm = false;
    this.captions = this.scene.captions = 0;
    this.scene.unseen = true;
    this.rig.orbit.enabled = false;
    if (!this.props) Object.assign(this.evening, { to: eveningAt(new Date()), first: !from, told: -1 });
    if (from) approach.leave(from);
    approach.screen.append(this.canvas);
    const size = new ResizeObserver(() => {
      this.resized = true;
    });
    size.observe(approach.screen);
    this.landed = () => {
      size.disconnect();
      landed();
    };
    document.addEventListener('visibilitychange', this.wake);
    this.resized = true;
    this.wake();
  }

  /** Ends the flight it is on, wherever it is. */
  land() {
    if (this.approach) this.arrive();
  }

  /** One frame of the way to the venue. */
  private come(now: number, a: Approach) {
    if (this.dead || document.hidden) {
      this.last = 0;
      return;
    }
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    const { props, scene, gl, evening: e } = this;
    if (props && this.loaded && this.pending && !a.holds) {
      this.take(props);
      this.pending = false;
      this.resized = true;
    }
    if (this.resized || a.dots < this.dots) this.resize();
    this.darken(dt);
    if (this.loaded) {
      const order = a.light();
      if (order) scene.favour(order);
      // Its walls stand from the start as one will see them in the end, and its light is right for that.
      scene.step(a.risen ? dt : 0, this.rig.stands?.direction ?? a.back, e.now, true);
    }
    const ready = !!this.host && !this.fresh && scene.lit && this.width > 0;
    if (ready && !this.shown) {
      this.shown = true;
      this.events?.ready();
    }
    a.step(gl, dt, e.now, ready && this.prepare(a) ? this.goal(a) : this.host ? 'soon' : null);
    if (a.over) return this.arrive();
    setMood(e.now);
    gl.setRenderTarget(null);
    a.draw(gl);
    if (a.risen) this.raise(a);
    a.drawn(this.canvas);
    if (a.over) return this.arrive();
    this.wake();
  }

  /** The venue `risen` times as high as it is, into the picture that is there. */
  private raise(a: Approach) {
    const { gl, scene, eye } = this;
    const metre = a.back.length() * a.pixel;
    scene.look(a.pixel, metre > WORDS_BELOW, (1.35 / metre) * gl.getPixelRatio());
    eye.copy(a.camera, false);
    eye.matrixWorldAutoUpdate = false;
    eye.matrixWorldInverse.copy(a.camera.matrixWorldInverse).multiply(new THREE.Matrix4().makeScale(1, a.risen, 1));
    gl.autoClear = false;
    scene.draw(gl, eye);
    gl.autoClear = true;
  }

  /** Draws the venue once where nobody sees it: whatever the graphics chip needs for that would hold up the flight. */
  private prepare(a: Approach): boolean {
    if (this.warm) return true;
    const { gl, scene } = this;
    const small = new THREE.WebGLRenderTarget(8, 8);
    gl.setRenderTarget(small);
    scene.draw(gl, a.camera);
    gl.setRenderTarget(null);
    small.dispose();
    return (this.warm = true);
  }

  /** Where the camera stands for the venue on show. */
  private goal(a: Approach): Goal | null {
    const { host, rig, width, height } = this;
    if (!rig.stands || !width || !height) return null;
    if (host) this.box = host.getBoundingClientRect();
    const screen = a.screen.getBoundingClientRect();
    return { ...rig.stands, left: this.box.left - screen.left, top: this.box.top - screen.top, width, height };
  }

  /** The canvas goes back to where the venue is on the page, and in the same moment there is a picture in it. */
  private arrive() {
    const { landed, host, props, rig, gl, scene } = this;
    this.approach = this.landed = null;
    scene.unseen = false;
    rig.orbit.enabled = true;
    this.last = 0;
    this.active = performance.now();
    if (host && props && !this.dead) {
      host.append(this.canvas);
      this.dirty = true;
      this.resize();
      if (this.shown) {
        rig.settle();
        this.look();
        scene.draw(gl, rig.camera);
      }
      this.wake();
    } else this.rest();
    landed?.();
  }

  /** How big things are on the screen decides on words and on the cut of the clothes. True while labels are still making way for each other. */
  private look(dt = Infinity): boolean {
    const { rig, gl } = this;
    const metre = rig.distance * rig.pixel;
    this.far = metre > WORDS_BELOW + (this.far ? -0.001 : 0.001);
    this.scene.look(rig.pixel, this.far, (1.35 / metre) * gl.getPixelRatio());
    return this.scene.spread(rig.camera, dt, this.covers());
  }

  /** The panels over the picture, in pixels from the middle of the view. */
  private covers(): Cover[] {
    const { left = [], right = [] } = this.props?.panels ?? {};
    const { x, y } = this.rig.middle;
    const [w, h] = [this.width / 2, this.height / 2];
    return [
      ...left.map(({ across, down }): Cover => ({ edge: across - w - x, foot: down - h - y, way: 1 })),
      ...right.map(({ across, down }): Cover => ({ edge: w - across - x, foot: down - h - y, way: -1 })),
    ];
  }

  /** A simpler picture when the device cannot keep up, a street around the venue while it has time to spare. `took`: milliseconds the page worked for this frame. */
  private watch(now: number, idle: boolean, busy: boolean, took: number) {
    const { pace, scene } = this;
    if (idle) pace.pause();
    else {
      if (!busy || !pace.measured) this.work = [...this.work.slice(1 - FRAMES), took];
      const verdict = pace.tick(now, busy, !!scene.street?.there);
      // Without anybody moving there are frames only while somebody asks for them.
      if (pace.watching) this.dirty = true;
      if (verdict === 'change') {
        scene.simplify(!pace.quality.rich);
        this.resized = this.dirty = true;
      } else if (verdict === 'give-up') this.events?.slow();
      else if (verdict === 'no-street') this.street.fail(Date.now());
    }
    scene.outdoors(pace.measured && !this.props?.near && this.street.may(Date.now(), this.device.hints(now), this.run()) ? Outside.build : null);
  }

  /** How the device gets on with the venue alone, once that is known. */
  private run(): Run | null {
    const { pace, scene, work } = this;
    if (work.length < FRAMES || !scene.speed) return null;
    return { ms: pace.usual, full: pace.full, looks: scene.speed, work: [...work].sort((a, b) => a - b)[FRAMES / 2] };
  }

  private resize() {
    const { host, approach, pace } = this;
    this.resized = false;
    if (approach) {
      const { clientWidth: w, clientHeight: h } = approach.screen;
      this.dots = Math.min(pace.sharpness, approach.dots, Math.sqrt(MOST_DOTS / Math.max(1, w * h)));
      this.gl.setPixelRatio(this.dots);
      this.gl.setSize(w, h, false);
    }
    if (!host) return;
    // What is on show still belongs to the place it comes from.
    if (approach?.holds) return;
    this.width = host.clientWidth;
    this.height = host.clientHeight;
    if (!this.width || !this.height) return;
    this.box = host.getBoundingClientRect();
    if (!approach) {
      this.gl.setPixelRatio(pace.sharpness);
      this.gl.setSize(this.width, this.height, false);
    }
    this.rig.resize(this.width, this.height);
    this.dirty = true;
    if (this.props && !this.fresh) this.aim(this.props);
  }

  // ---- what there is to see ---------------------------------------------

  private take(p: StageProps) {
    if (this.fresh) this.rig.reset();
    this.fresh = false;
    const by = `${p.inPlace}|${p.focusZoneId}|${p.focusLevel}`;
    if (this.zones !== p.zones || this.arrangedBy !== by) {
      if (this.zones !== p.zones) this.placed = placeZones(p.zones);
      this.zones = p.zones;
      this.arrangedBy = by;
      this.arrangement = p.inPlace ? arrangeVenue(this.placed, { zoneId: p.focusZoneId, level: p.focusLevel }) : arrangeStudio(this.placed, p.focusZoneId);
    }
    const arrangement = this.arrangement!;
    this.scene.set({
      placed: this.placed, arrangement, alive: p.alive && !this.calm,
      name: p.name, selectedIds: p.selectedIds, alerts: p.alerts, callText: p.callText, money: p.money,
    });
    this.caption();
    if (this.width) this.aim(p);
  }

  /** Points the camera at what is on show. */
  private aim(p: StageProps) {
    const { arrangement } = this;
    if (!arrangement) return;
    const box = boundsOf(arrangement);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const stacked = arrangement.shown.some((s) => s.mode === 'stacked');
    const direction = stacked ? STACK_VIEW : VENUE_VIEW;
    const tables = arrangement.framed.flatMap((s) => s.placed.zone.tables.map((t) => tableAt(s, t).sub(center)));
    const { inset } = p;
    const framing = frameVenue({ size, tables, direction }, { width: this.width, height: this.height, fov: FOV }, inset, 1.03, p.panels);
    const key = [
      p.focusZoneId ?? `level ${p.focusLevel}`, stacked, ...center.toArray().map((n) => n.toFixed(1)), ...size.toArray().map((n) => n.toFixed(1)),
      (this.width / this.height).toFixed(2), ...[inset.top / this.height, inset.bottom / this.height, inset.left / this.width, inset.right / this.width].map((n) => n.toFixed(2)),
    ].join();
    this.rig.stand({ center, direction, ...framing }, key, p.inPlace && !this.approach && !p.near);
    // The one selected table, for the camera to step up to.
    const picked = p.near?.id ?? (p.inPlace && p.selectedIds?.size === 1 ? [...p.selectedIds][0] : null);
    let close: Close | null = null;
    for (const s of picked ? arrangement.shown : []) {
      const table = s.mode === 'closed' ? undefined : s.placed.zone.tables.find((t) => t.id === picked);
      const thing = p.near && s.mode !== 'closed' && s.placed.zone.elements.find((e) => e.id === picked);
      if (table) close = { key: table.id, at: tableAt(s, table), scale: p.near?.scale };
      else if (thing) close = { key: thing.id, at: middleOf(s, thing), scale: p.near!.scale };
    }
    this.rig.approach(close);
  }

  // ---- pointer ------------------------------------------------------------

  private under(x: number, y: number): FloorPlanTable | null {
    const r = this.canvas.getBoundingClientRect();
    const { middle } = this.rig;
    const written = this.scene.labelAt(x - r.left - r.width / 2 - middle.x, y - r.top - r.height / 2 - middle.y);
    if (written) return written;
    const at = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
    const caster = new THREE.Raycaster();
    caster.setFromCamera(at, this.rig.camera);
    return this.scene.tableAt(caster.ray);
  }
  private down = (e: PointerEvent) => {
    // A second finger zooms; that is no tap.
    if (this.press) this.press.far = true;
    else this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, far: e.button !== 0 };
  };
  private hoverAt = (e: PointerEvent) => {
    if (this.press?.id === e.pointerId && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > 8) this.press.far = true;
    if (e.pointerType !== 'mouse' || e.buttons || !this.props?.onTableClick) return;
    this.pointer = { x: e.clientX, y: e.clientY };
    this.wake();
  };
  /** Once a frame at most, however fast the mouse reports. */
  private point() {
    const { x, y } = this.pointer!;
    this.pointer = null;
    const id = this.under(x, y)?.id ?? null;
    this.canvas.style.cursor = id ? 'pointer' : '';
    if (this.scene.hover(id)) this.dirty = true;
  }
  private up = (e: PointerEvent) => {
    const { press } = this;
    if (!press || press.id !== e.pointerId) return;
    this.press = null;
    this.touch();
    if (press.far || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) return;
    const table = this.under(e.clientX, e.clientY);
    if (table) this.props?.onTableClick?.(table);
  };
  private cancel = () => {
    this.press = null;
  };
  private leave = () => {
    this.pointer = null;
    this.canvas.style.cursor = '';
    if (this.scene.hover(null)) this.touch();
  };
  private lose = () => {
    if (this.dead) return;
    this.dead = true;
    // What broke down in the background was taken away by the system, whatever was in the picture.
    if (this.scene?.street && !document.hidden) this.street.fail(Date.now(), true);
    this.land();
    this.events?.lost();
  };

  /** Everything as it will look once all light is worked out; for stills. */
  still() {
    if (this.props && this.pending) this.take(this.props);
    this.pending = false;
    if (this.resized) this.resize();
    this.scene.complete();
    this.look();
    this.scene.draw(this.gl, this.rig.camera);
  }

  dispose() {
    if (this.host) this.detach();
    this.dead = true;
    this.device.dispose();
    this.rig.dispose();
    this.scene.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
  }
}

/** The stage somebody looks at. */
let busy: Stage | null = null;
/** A stage that was just left: going back to the venue shows it at once. */
let idle: { stage: Stage; timer: number } | null = null;
/** A stage in the air: the next venue on the page is the one it flies to. */
let flying: Stage | null = null;
const KEEP_MS = 120_000;

/** The one that was left last, if it still works. */
function spare(): Stage | null {
  if (!idle) return null;
  const { stage, timer } = idle;
  window.clearTimeout(timer);
  idle = null;
  if (!stage.dead) return stage;
  stage.dispose();
  return null;
}

function keep(stage: Stage) {
  if (stage.dead || idle) return stage.dispose();
  idle = {
    stage,
    timer: window.setTimeout(() => {
      stage.dispose();
      idle = null;
    }, KEEP_MS),
  };
}

export function borrowStage(): Stage {
  return (busy = (flying !== busy && flying) || spare() || new Stage());
}

export function returnStage(stage: Stage) {
  stage.detach();
  if (busy === stage) busy = null;
  if (flying !== stage) keep(stage);
}

/**
 * Flies to the venue on the page, or to the one that is going to be there.
 * `leaves`: from the venue that was on show last. `landed`: it is there, or
 * the flight has ended without one.
 */
export function flyStage(approach: Approach, leaves: boolean, landed: () => void) {
  flying?.land();
  const stage = busy ?? spare() ?? new Stage();
  stage.depart(approach, leaves, () => {
    flying = null;
    if (busy !== stage) keep(stage);
    landed();
  });
  flying = stage;
}
