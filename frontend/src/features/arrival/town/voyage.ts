import * as THREE from 'three';
import { FOV } from '../../floor-plan/venue3d/world/rig';
import type { Approach, Goal } from '../../floor-plan/venue3d/world/stage';
import type { TownFile } from './map';
import {
  COMES_UP, CROSS, DIVE, DRIFT, RISE, TWIST, ahead, cross, dive, distanceOf, drifted, hover, lookout, orbit, orbitSpeed, risenAfter, roomAt, sinksAt, startOf, stillTo, type Shot,
} from './path';
import { Quarter } from './quarter';
import { Route } from './route';

/**
 * From above the real neighbourhood into the venue: the town grows out of the
 * table, the camera goes around it, and as soon as the venue is ready it dives
 * down in one go. On the way the town makes room, and the venue comes up out
 * of the ground where its own house stood. To another branch it rises from the
 * venue on show the same way first, and flies over to the other town.
 */

/** The ground of the town lies this much under the floor of the venue. */
const GROUND = -0.22;
/** Seconds until the whole town stands. */
const GROWS = 1.7;
/** Seconds around the town, at least, so that one sees where one is. */
const SHOWS = 4.3;
/** Seconds above the next town before it goes down. */
const STAYS = 0.2;
/** Seconds it waits for the map of the town it leaves, for that town once there is one, for the map of the one it goes to, and for all the rest. */
const [PATIENCE, STEADY, BRIEF, LONG] = [2.8, 7, 5, 15];
/** Seconds until a venue without a town around it has gone into the ground. */
const SINKS = 0.5;
/** Seconds it stands at the venue it leaves until the heading comes, and how long that takes; on the way up it comes back at this part of it. */
const [QUIET, WORDS, OPEN_SKY] = [0.7, 0.4, 0.66];
/** Seconds without any venue on the page until it goes down to the house instead. */
const ALONE = 2.6;
/** Milliseconds of building in one frame, while nothing moves and while the camera is on its way. */
const [BUILDS, BUILDS_ASIDE] = [14, 5];
/** The venue is seen from there in the end, whatever it is. */
const USUAL = Math.PI / 4;
/** Metres of table between two discs. */
const GAP = 520;
/** So far to the side of the view of the venue the way down begins there, at least and at most. */
const SIDE = [1.05, 1.5];
/** The haze begins at this part of the way to the middle, and is so thick for a metre. */
const HAZE = { from: 0.9, thick: 0.00016 };
/** So many frames tell how the device gets on. Usually longer than the first, and it gets fewer picture points; longer than the second, and there is no point in flying. */
const FRAMES = 18;
const [LATE_MS, TOO_LATE_MS] = [36, 64];

const { abs, atan, atan2, cos, hypot, max, min, sign, sin, tan } = Math;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (from: number, to: number, x: number) => {
  const k = min(1, max(0, (x - from) / (to - from)));
  return k * k * (3 - 2 * k);
};
const between = (a: Shot, b: Shot, k: number): Shot => ({
  at: [mix(a.at[0], b.at[0], k), mix(a.at[1], b.at[1], k), mix(a.at[2], b.at[2], k)],
  around: mix(a.around, b.around, k), up: mix(a.up, b.up, k), high: mix(a.high, b.high, k), lens: mix(a.lens, b.lens, k), x: mix(a.x, b.x, k), y: mix(a.y, b.y, k),
});

/** What points at a venue: where, in pixels from the corner of the screen, and how clearly it is to be seen. */
export interface Pin {
  x: number;
  y: number;
  k: number;
}
/** What the page shows over the picture, and under it. */
export interface Signs {
  evening: number;
  /** Over the venue it goes to, once its town stands, and over the one it leaves. */
  pin: Pin;
  left: Pin;
  /** The heading, 1 … 0. */
  title: number;
  /** What hides the page under the picture, 1 … 0. */
  veil: number;
}

export interface VoyageOptions {
  /** `null`: there is none, and no flight either. */
  file: Promise<TownFile | null>;
  /** The venue it leaves for that: its town, and which way the other one lies from there, east and south. */
  from?: { file: Promise<TownFile | null>; way: [east: number, south: number] };
  /** The map is worth waiting for: it is just being made. */
  patient?: boolean;
  /** With sharper pictures. */
  fine: boolean;
  /** After each step. */
  tell: (signs: Signs) => void;
  /** It ends before it is at the venue: this was the last picture. */
  last: (picture: HTMLCanvasElement) => void;
  /** It is too much for this device: so many milliseconds for a frame. */
  tired?: (ms: number) => void;
}

type Leg = 'wait' | 'up' | 'around' | 'over' | 'down';

export class Voyage implements Approach {
  readonly camera = new THREE.PerspectiveCamera(34, 1, 4, 4000);
  readonly back = new THREE.Vector3(1, 1, 1);
  pixel = 1e-3;
  risen = 0;
  over = false;
  holds = false;
  dots = Infinity;
  private scene = new THREE.Scene();
  private to: Quarter;
  private from: Quarter | null = null;
  /** What the places the camera looks at are told from. */
  private base: Quarter;
  /** From the one venue to the other. */
  private offset = new THREE.Vector3();
  private route: Route | null = null;
  private leg: Leg = 'wait';
  /** Seconds since this leg began, and what the camera saw then. */
  private t = 0;
  private begun: Shot | null = null;
  /** What it sees now, and how fast it turns. */
  private shot: Shot | null = null;
  private spin = 0;
  /** Seconds since the venue comes up, or goes down. */
  private up = 0;
  /** The heading, 0 … 1. */
  private words = 1;
  /** Where the venue it dives to is on the screen; made up if there is none. */
  private aimed: Shot | null = null;
  private bare = false;
  /** One more picture, then it is over. */
  private leaving = false;
  private seenAt = 0;
  private pace: number[] = [];

  constructor(readonly screen: HTMLElement, private o: VoyageOptions) {
    this.scene.matrixWorldAutoUpdate = false;
    this.to = new Quarter(o.file, this.scene, o.fine);
    this.to.stand.set(0, GROUND, 0);
    if (o.from) {
      this.from = new Quarter(o.from.file, this.scene, o.fine);
      this.from.stand.copy(this.to.stand);
      this.words = 0;
    }
    this.base = this.from ?? this.to;
  }

  // ---- what the stage asks for --------------------------------------------

  leave(goal: Goal) {
    if (!this.from) return;
    this.from.place(new THREE.Vector3(goal.center.x, GROUND, goal.center.z));
    this.from.goal = this.seen(goal);
    this.holds = true;
    this.risen = 1;
  }

  light() {
    const { from, to } = this;
    return from?.order() ?? (from?.waits ? null : to.order());
  }

  step(gl: THREE.WebGLRenderer, dt: number, evening: number, goal: Goal | 'soon' | null) {
    if (this.over) return;
    this.build(gl);
    if (this.to.missing) this.skip();
    if (goal && goal !== 'soon' && !this.bare) this.aim(goal, dt);
    this.t += dt;
    const shot = this.move(dt, goal);
    if (this.over) return;
    this.shot = shot;
    for (const q of [this.from, this.to]) if (q?.town) {
      const { town } = q;
      if (q.age >= 0) q.age += dt;
      town.group.visible = q.age >= 0;
      town.grown = min(1, max(0, q.age) / GROWS);
      if (q.age >= 0) town.step(dt);
    }
    if (shot) {
      this.look(shot);
      this.watch();
    }
    this.words = min(1, max(0, this.words + (this.speaks ? dt : -dt) / WORDS));
    this.tell(evening);
  }

  draw(gl: THREE.WebGLRenderer) {
    if (this.shot && this.scene.children.some((c) => c.visible)) gl.render(this.scene, this.camera);
    else gl.clear();
  }

  drawn(canvas: HTMLCanvasElement) {
    if (!this.leaving) return;
    this.o.last(canvas);
    this.over = true;
  }

  /** Straight to the venue. */
  skip() {
    this.leaving = true;
  }

  dispose() {
    this.over = true;
    this.from?.dispose();
    this.to.dispose();
    this.route?.dispose();
    this.route = this.from = null;
  }

  // ---- the way ------------------------------------------------------------

  private build(gl: THREE.WebGLRenderer) {
    const { from, to, leg } = this;
    // The town it leaves is needed first.
    const next = from && !from.settled && leg === 'wait' ? from : to;
    next.build(gl, leg === 'wait' || (leg === 'around' && !to.town) ? BUILDS : BUILDS_ASIDE);
  }

  private begin(leg: Leg, base = this.base) {
    // The same picture, told from the other place.
    if (base !== this.base && this.shot) {
      const { x, y, z } = this.base.stand.clone().sub(base.stand);
      const [a, b, c] = this.shot.at;
      this.shot = { ...this.shot, at: [a + x, b + y, c + z] };
    }
    this.base = base;
    this.leg = leg;
    this.t = 0;
    this.begun = this.shot;
  }

  /** What the camera sees now; `null` while there is nothing to be seen. */
  private move(dt: number, goal: Goal | 'soon' | null): Shot | null {
    const { from, to } = this;
    switch (this.leg) {
      case 'wait': return this.wait(dt);
      case 'up': return this.rise(from!);
      case 'around': return this.around(goal);
      case 'over': return this.cross(to);
      case 'down': return this.dive(dt, to);
    }
  }

  private wait(dt: number): Shot | null {
    const { from, to, t } = this;
    if (from?.goal) {
      // Still where it was on the page.
      if (!from.settled && t < (from.mapped ? STEADY : PATIENCE)) return from.goal;
      if (from.ready && !this.up) {
        from.age = GROWS;
        this.link(from);
        this.begin('up');
        return this.rise(from);
      }
      // Without a town around it, it stays until the other one can take its place.
      from.dispose();
      if (!to.settled && t < LONG) return from.goal;
      this.up += dt;
      this.risen = 1 - smooth(0, SINKS, this.up);
      if (this.risen) return from.goal;
      this.holds = false;
      this.drop();
      return null;
    }
    if (from && !from.missing) {
      if (!from.ready && t < PATIENCE) return null;
      if (from.ready) {
        from.age = 0;
        this.link(from);
        this.begin('around');
        return this.around(null);
      }
    }
    if (from) this.drop();
    if (!to.ready) {
      if (this.t > (to.mapped || this.o.patient ? LONG : BRIEF)) this.skip();
      return null;
    }
    to.age = 0;
    this.begin('around', to);
    return this.around(null);
  }

  /** Both stand on the same table, one as far from the other as looks good and in the direction it really has. */
  private link(from: Quarter) {
    const { to, o } = this;
    const [east, south] = o.from!.way;
    const way = new THREE.Vector3(east, 0, south).applyEuler(from.town?.group.rotation ?? new THREE.Euler()).normalize();
    this.offset.copy(way).multiplyScalar(from.radius + to.radius + GAP).add(from.middle).sub(to.middle);
    this.offset.y = to.under - from.under;
    to.place(from.stand.clone().add(this.offset));
  }

  /** Above the disc of `q`, seen from `around`. */
  private above(q: Quarter, around: number): Shot {
    const { clientWidth: w, clientHeight: h } = this.screen;
    return this.told(q, hover({ radius: q.radius, aspect: w / h, from: around }));
  }
  /** From the venue of `q` instead of the middle of its disc. */
  private told(q: Quarter, shot: Shot): Shot {
    const { x, z } = q.middle;
    return { ...shot, at: [shot.at[0] + x, shot.at[1], shot.at[2] + z] };
  }

  private rise(from: Quarter): Shot {
    const goal = from.goal!;
    const s = this.t / RISE;
    const { x, z } = this.offset;
    const top = this.above(from, lookout(goal.around, atan2(x, z)));
    const shot = dive(top, goal, 0, 1 - s, RISE);
    const still = stillTo(shot, goal);
    this.risen = sinksAt(still);
    from.town?.clear(s < 1 ? roomAt(still, goal.high) : null);
    if (s >= 1) {
      this.risen = 0;
      this.holds = false;
      this.shot = shot;
      this.spin = DRIFT * sign(top.around - goal.around);
      this.begin('around');
    }
    return shot;
  }

  private around(goal: Goal | 'soon' | null): Shot {
    const { base, from, to, t, begun, aimed } = this;
    if (begun) {
      // It waits here only as long as it has to.
      const shot = { ...begun, around: begun.around + this.spin * drifted(t) };
      if (base === from) {
        if (to.ready) this.setOff(from, to, shot);
        else if (t > LONG) this.skip();
      } else if (aimed && t > STAYS) this.fall(shot);
      else this.alone(goal, STAYS);
      return shot;
    }
    const { clientWidth: w, clientHeight: h } = this.screen;
    const start = base === from ? USUAL : startOf(to.goal?.around ?? USUAL);
    const shot = this.told(base, orbit({ radius: base.radius, aspect: w / h, from: start }, t));
    this.spin = orbitSpeed(t);
    if (base === from) {
      if (t > GROWS && to.ready) this.setOff(from, to, shot);
      else if (t > LONG) this.skip();
    } else if (aimed && t >= SHOWS) this.fall(shot);
    else this.alone(goal, SHOWS);
    return shot;
  }

  /** Over to the other town. */
  private setOff(from: Quarter, to: Quarter, shot: Shot) {
    this.link(from);
    this.shot = shot;
    this.route = new Route(from.tip, to.tip);
    this.scene.add(this.route.mesh);
    this.begin('over', to);
  }

  private cross(to: Quarter): Shot {
    const s = this.t / CROSS;
    const begun = this.begun!;
    // It ends to one side of where the venue is seen from, so that the way down is no straight fall.
    const end = ahead(begun.around, to.goal?.around ?? USUAL, 0);
    const aside = begun.around - end;
    const top = this.above(to, end + (sign(aside) || 1) * min(SIDE[1], max(SIDE[0], abs(aside))));
    const shot = cross(begun, top, this.spin, s);
    if (s > 0.2 && to.age < 0) to.age = 0;
    this.route!.show(0, smooth(0.04, 0.74, s) * 1.08);
    if (s >= 1) {
      this.shot = shot;
      this.spin = -DRIFT * (sign(aside) || 1);
      this.begin('around', to);
    }
    return shot;
  }

  private fall(shot: Shot) {
    this.shot = shot;
    const { aimed } = this;
    this.begin('down');
    this.up = 0;
    this.aimed = { ...aimed!, around: ahead(shot.around, aimed!.around, this.from ? 0 : TWIST) };
  }

  private dive(dt: number, to: Quarter): Shot {
    const s = this.t / DIVE;
    const goal = this.aimed!;
    const shot = dive(this.begun!, goal, this.spin, s);
    const still = stillTo(shot, goal);
    if (!this.bare) {
      if (still < COMES_UP) this.up += dt;
      this.risen = risenAfter(this.up);
      to.town!.clear(roomAt(still, goal.high));
    }
    if (this.route) {
      this.route.show(smooth(0, 0.3, s) * 1.1, 1.1);
      if (s > 0.35) this.drop();
    }
    if (s < 1) return shot;
    if (this.bare) this.skip();
    else this.over = true;
    return shot;
  }

  /** Nothing is left to be seen of where it came from. */
  private drop() {
    this.from?.dispose();
    if (this.route) this.scene.remove(this.route.mesh);
    this.route?.dispose();
    this.from = this.route = null;
    if (this.base !== this.to) this.base = this.to;
  }

  /** No venue on this page: then the flight ends above its house. */
  private alone(goal: Goal | 'soon' | null, after: number) {
    const { t, to } = this;
    if (t < after + (goal ? LONG : ALONE)) return;
    this.bare = true;
    this.aimed = { at: [0, (to.town?.roof ?? 0) * 0.6, 0], around: USUAL, up: 0.62, high: 92, lens: 0.16, x: 0, y: 0 };
  }

  // ---- what it looks like --------------------------------------------------

  /** What the camera of a venue sees, on the whole screen. */
  private seen({ center, direction, distance, x, y, left, top, width, height }: Goal): Shot {
    const { clientWidth: w, clientHeight: h } = this.screen;
    const lens = (tan((FOV * Math.PI) / 360) * h) / height;
    return {
      at: [0, center.y - GROUND, 0],
      around: atan2(direction.x, direction.z),
      up: atan2(direction.y, hypot(direction.x, direction.z)),
      high: 2 * distance * lens, lens,
      x: left + width / 2 + x - w / 2,
      y: top + height / 2 + y - h / 2,
    };
  }

  /** Where the camera has to end up. */
  private aim(goal: Goal, dt: number) {
    const { to, from, leg, aimed } = this;
    const shot = this.seen(goal);
    to.goal = shot;
    // What is on the page may move while the camera is on its way there: no reason to jump.
    const k = leg === 'down' && aimed ? 1 - Math.exp(-6 * dt) : 1;
    this.aimed = k < 1 ? between(aimed!, { ...shot, around: ahead(aimed!.around, shot.around, 0) }, k) : shot;
    // The town goes to where the venue stands, and what else there is on the table with it.
    const at = new THREE.Vector3(goal.center.x, GROUND, goal.center.z);
    if (at.equals(to.stand)) return;
    const by = at.clone().sub(to.stand);
    to.place(at);
    from?.place(from.stand.clone().add(by));
    if (this.route) {
      this.route.mesh.position.add(by);
      this.route.mesh.updateMatrixWorld();
    }
  }

  private look(shot: Shot) {
    const { camera: c, back, base, leg } = this;
    const { clientWidth: w, clientHeight: h } = this.screen;
    const far = distanceOf(shot);
    back.set(sin(shot.around) * cos(shot.up), sin(shot.up), cos(shot.around) * cos(shot.up)).multiplyScalar(far);
    const at = new THREE.Vector3(...shot.at).add(base.stand);
    c.position.copy(at).add(back);
    c.lookAt(at);
    c.fov = (atan(shot.lens) * 360) / Math.PI;
    c.aspect = w / h;
    // Close to a venue there is nothing in front of it any more.
    const near = leg === 'down' ? this.t / DIVE : leg === 'up' ? 1 - this.t / RISE : leg === 'wait' ? 1 : 0;
    c.near = max(4, far * (0.06 + 0.14 * smooth(0.6, 1, near)));
    c.far = far + 3600;
    c.setViewOffset(w, h, -shot.x, -shot.y, w, h);
    c.updateMatrixWorld();
    this.pixel = (2 * shot.lens) / h;
    for (const q of [this.from, this.to]) q?.town?.look.uHaze.value.set(far * HAZE.from, HAZE.thick);
  }

  private at(p: THREE.Vector3, k: number): Pin {
    const { clientWidth: w, clientHeight: h } = this.screen;
    const { x, y } = p.project(this.camera);
    return { x: ((x + 1) / 2) * w, y: ((1 - y) / 2) * h, k };
  }

  /** Is it time for the heading? At the venue it leaves only when that takes a while, and never over the roofs close by. */
  private get speaks(): boolean {
    const { leg, t, from } = this;
    if (!from?.goal) return true;
    return leg === 'wait' ? t > QUIET : leg !== 'up' || t > RISE * OPEN_SKY;
  }

  private tell(evening: number) {
    const { leg, shot, from, to, t } = this;
    const s = leg === 'down' ? t / DIVE : 0;
    const none = { x: 0, y: 0, k: 0 };
    const up = leg === 'up' ? smooth(0.52, 0.72, t / RISE) : leg === 'wait' ? 0 : 1;
    this.o.tell({
      evening,
      pin: shot && to.age >= GROWS * 0.62 ? this.at(to.tip, this.bare ? 1 : 1 - smooth(0.36, 0.5, s)) : none,
      left: shot && from ? this.at(from.tip, up * (1 - smooth(0.05, 0.25, s))) : none,
      title: smooth(0, 1, this.words) * (1 - smooth(0.1, 0.34, s)),
      veil: this.bare ? 1 : 1 - smooth(0.8, 0.98, s),
    });
  }

  /** Fewer picture points when frames come too slowly, and no flight where even that does not help. */
  private watch() {
    const now = performance.now();
    const ms = now - this.seenAt;
    this.seenAt = now;
    if (ms > 400) return;
    this.pace.push(ms);
    if (this.pace.length < FRAMES) return;
    const usual = this.pace.sort((a, b) => a - b)[FRAMES / 2];
    this.pace = [];
    if (usual > LATE_MS && this.dots > 1) this.dots = 1;
    else if (usual > TOO_LATE_MS) {
      this.o.tired?.(usual);
      this.skip();
    }
  }
}
