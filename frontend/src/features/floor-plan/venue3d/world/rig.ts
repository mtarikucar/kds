import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** Moves the camera: to the venue, up to a table, and wherever a hand takes it. */

/** Narrow like a very long lens: the venue looks like a model on a table. */
export const FOV = 11;

interface Move {
  from: THREE.Vector3;
  to: THREE.Vector3;
  aimFrom: THREE.Vector3;
  aimTo: THREE.Vector3;
  t: number;
  seconds: number;
}

export interface Post {
  center: THREE.Vector3;
  /** From the centre towards the viewer. */
  direction: THREE.Vector3;
  distance: number;
  /** Where the centre goes, in pixels from the middle of the picture. */
  x: number;
  y: number;
}

/** What the camera steps up to. */
export interface Close {
  key: string;
  at: THREE.Vector3;
  /** Metres a pixel shows from there, and it is there from the start; otherwise it flies as near as a table needs. */
  scale?: number;
}

const UP = new THREE.Vector3(0, 1, 0);

export class Rig {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 4, 900);
  readonly orbit: OrbitControls;
  private post: Post | null = null;
  private key = '';
  private move: Move | null = null;
  /** The view to go back to once nobody looks at a single table any more. */
  private home: { eye: THREE.Vector3; aim: THREE.Vector3 } | null = null;
  private close: string | null = null;
  private held = false;
  private touched = 0;
  private sway = 0;
  private offset: { x: number; y: number } | null = null;
  private width = 1;
  private height = 1;

  /** `calm`: no flights, no inertia. `touch`: a hand is on it. `redraw`: the view has changed. */
  constructor(element: HTMLElement, private calm: boolean, touch: () => void, redraw: () => void) {
    this.orbit = new OrbitControls(this.camera, element);
    Object.assign(this.orbit, { enableDamping: !calm, dampingFactor: 0.085, minDistance: 12, maxPolarAngle: 1.36, rotateSpeed: 0.75, zoomSpeed: 0.9 });
    this.orbit.addEventListener('start', () => {
      // A hand on the picture wins over any flight.
      this.move = this.home = null;
      this.held = true;
      this.touched = performance.now();
      touch();
    });
    this.orbit.addEventListener('end', () => {
      this.touched = performance.now();
      touch();
    });
    this.orbit.addEventListener('change', redraw);
  }

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Forgets what it was looking at: the next post is a new arrival. */
  reset() {
    this.post = this.move = this.home = this.close = this.offset = null;
    this.key = '';
    this.held = false;
  }

  private go(eye: THREE.Vector3, aim: THREE.Vector3, seconds: number) {
    if (this.calm || seconds === 0) {
      this.move = null;
      this.camera.position.copy(eye);
      this.orbit.target.copy(aim);
      this.orbit.update();
    } else this.move = { from: this.camera.position.clone(), to: eye, aimFrom: this.orbit.target.clone(), aimTo: aim.clone(), t: 0, seconds };
  }

  /**
   * Where to stand. The same `key` means the same venue in the same picture:
   * then only a changed distance moves the camera, and only while nobody
   * holds it. `arrive`: come flying in from the side at first.
   */
  stand(post: Post, key: string, arrive: boolean) {
    const before = this.post;
    this.post = post;
    this.orbit.maxDistance = post.distance * 2.2;
    const eye = post.direction.clone().setLength(post.distance).add(post.center);
    if (!before) {
      if (arrive && !this.calm) {
        this.camera.position.copy(eye).sub(post.center).applyAxisAngle(UP, 0.7).multiplyScalar(1.75).add(post.center);
        this.orbit.target.copy(post.center);
        this.orbit.update();
        this.go(eye, post.center, 2.8);
      } else this.go(eye, post.center, 0);
    } else if (key !== this.key) {
      this.home = null;
      this.held = false;
      this.go(eye, post.center, 1.2);
    } else if (!this.held && !this.home && Math.abs(before.distance - post.distance) > 0.01) {
      const rest = this.move ? (1 - this.move.t) * this.move.seconds : 0;
      this.go(eye, post.center, Math.max(1.1, rest));
    }
    this.key = key;
  }

  /** Steps up to a table; `null` steps back again. */
  approach(table: Close | null) {
    const key = table && [table.key, table.scale, table.scale && this.height].join();
    if (key === this.close) return;
    const first = this.close === null;
    this.close = key;
    if (!table) {
      if (this.home) this.go(this.home.eye, this.home.aim, 0.9);
      this.home = null;
      return;
    }
    const flying = this.move;
    this.home ??= flying ? { eye: flying.to, aim: flying.aimTo } : { eye: this.camera.position.clone(), aim: this.orbit.target.clone() };
    const back = this.home.eye.clone().sub(this.home.aim);
    const far = table.scale ? table.scale / this.pixel : Math.min(back.length(), 38);
    this.go(back.setLength(far).add(table.at), table.at, table.scale && first ? 0 : 0.9);
  }

  /** Is there at once, wherever it was going. */
  settle() {
    const { move, post, camera, orbit } = this;
    if (!post) return;
    if (move) {
      camera.position.copy(move.to);
      orbit.target.copy(move.aimTo);
      this.move = null;
    }
    this.offset = { x: post.x, y: post.y };
    this.step(0, false);
  }

  /** Where it stands, or is on its way to. */
  get stands(): Post | null {
    return this.post;
  }
  /** Where the middle of the view is, in pixels from the middle of the picture. */
  get middle() {
    return this.offset ?? { x: 0, y: 0 };
  }
  /** Metres one pixel covers at a distance of one metre. */
  get pixel() {
    return (2 * Math.tan((FOV * Math.PI) / 360)) / this.height;
  }
  get distance() {
    return this.camera.position.distanceTo(this.orbit.target);
  }
  /** Milliseconds since somebody last moved the camera. */
  get idle() {
    return performance.now() - this.touched;
  }

  /** One step in time; true while the picture moves. `drift`: breathe when nobody touches it. */
  step(dt: number, drift: boolean): boolean {
    const { camera, orbit, post } = this;
    if (!post) return false;
    let moving = false;
    const now = (this.offset ??= { x: post.x, y: post.y });
    const k = this.calm ? 1 : 1 - Math.exp(-5 * dt);
    for (const axis of ['x', 'y'] as const) {
      const rest = post[axis] - now[axis];
      if (rest) moving = true;
      now[axis] = Math.abs(rest) < 0.3 ? post[axis] : now[axis] + rest * k;
    }
    const m = this.move;
    if (m) {
      m.t = Math.min(1, m.t + dt / m.seconds);
      const e = 1 - Math.pow(1 - m.t, 3.2);
      camera.position.lerpVectors(m.from, m.to, e);
      orbit.target.lerpVectors(m.aimFrom, m.aimTo, e);
      if (m.t >= 1) {
        this.move = null;
        this.touched = performance.now();
      }
      moving = true;
    } else if (drift && !this.calm && this.idle > 5000) {
      const before = Math.sin(this.sway * 0.16);
      this.sway += dt;
      camera.position.sub(orbit.target).applyAxisAngle(UP, (Math.sin(this.sway * 0.16) - before) * 0.05).add(orbit.target);
    }
    if (orbit.update()) moving = true;
    // From far away nothing is near: what lies close together, like a print in its frame, stays apart.
    camera.near = Math.max(4, this.distance * 0.2);
    camera.setViewOffset(this.width, this.height, -now.x, -now.y, this.width, this.height);
    camera.updateMatrixWorld();
    return moving;
  }

  dispose() {
    this.orbit.dispose();
  }
}
