import { SparkRenderer, SplatFileType, SplatMesh } from '@sparkjsdev/spark';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { besideTable, extentOf, firstView, seatAt, turn, type Extent } from './scanSpace';
import type { Point, ScanView } from './types';

const FLIGHT_S = 1.1;
const TAP_PX = 8;
/** Looking around from a chair: the point one turns about is right before one's eyes. */
const SEAT = 0.02;

interface Flight {
  from: THREE.Vector3;
  to: THREE.Vector3;
  aimFrom: THREE.Vector3;
  aimTo: THREE.Vector3;
  began: number;
  seated: boolean;
}

export interface ScanEvents {
  /** The picture has moved: `place` says where a point of the scan is in it, null when it is behind one. */
  moved: (place: (at: Point) => { x: number; y: number } | null) => void;
  /** Somebody tapped the scan there. */
  tapped: (at: Point) => void;
  lost: () => void;
}

/** Draws a scan and moves about in it. Everything outside speaks the file's own space. */
export class ScanStage {
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(60, 1, 0.01, 1000);
  private orbit: OrbitControls;
  private mesh: SplatMesh;
  private extent: Extent = { middle: [0, 0, 0], size: [1, 1, 1] };
  private span = 1;
  private frame = 0;
  private flight: Flight | null = null;
  private press: { x: number; y: number } | null = null;
  private size: ResizeObserver;
  private dead = false;
  private calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  constructor(private host: HTMLElement, file: Uint8Array, private flipped: boolean, private events: ScanEvents) {
    this.gl = new THREE.WebGLRenderer({ antialias: false });
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.gl.setClearColor('#191715');
    const canvas = this.gl.domElement;
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none' });
    host.append(canvas);
    this.scene.add(new SparkRenderer({ renderer: this.gl, onDirty: this.wake }));
    this.mesh = new SplatMesh({ fileBytes: file, fileType: SplatFileType.SPZ });
    if (flipped) this.mesh.quaternion.set(1, 0, 0, 0);
    this.scene.add(this.mesh);
    this.orbit = new OrbitControls(this.camera, canvas);
    Object.assign(this.orbit, { enableDamping: !this.calm, dampingFactor: 0.1, zoomSpeed: 0.8 });
    this.orbit.addEventListener('change', this.wake);
    this.orbit.addEventListener('start', this.hold);
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('webglcontextlost', this.lose);
    this.size = new ResizeObserver(this.resize);
    this.size.observe(host);
  }

  /** Settles once there is something to see. */
  async open(start: ScanView | null) {
    await this.mesh.initialized;
    if (this.dead) return;
    const all = this.mesh.packedSplats?.numSplats ?? 0;
    const every = Math.max(1, Math.floor(all / 20_000));
    const points: Point[] = [];
    this.mesh.packedSplats?.forEachSplat((i, c) => {
      if (i % every === 0) points.push(turn([c.x, c.y, c.z], this.flipped));
    });
    this.extent = extentOf(points);
    this.span = Math.hypot(...this.extent.size);
    this.camera.near = this.span * 0.0015;
    this.camera.far = this.span * 20;
    this.orbit.minDistance = this.span * SEAT * 0.5;
    this.orbit.maxDistance = this.span * 2.5;
    this.resize();
    this.go(start, true);
  }

  /** To a view, or to the first look at the whole of it. */
  go(view: ScanView | null, atOnce = false, seated = false) {
    const { eye, aim } = view ? { eye: turn(view.eye, this.flipped), aim: turn(view.aim, this.flipped) } : firstView(this.extent, this.camera.aspect < 1);
    this.fly(new THREE.Vector3(...eye), new THREE.Vector3(...aim), atOnce, seated);
  }

  /** Up to a table. */
  goTo(at: Point) {
    const { eye, aim } = besideTable(turn(at, this.flipped), this.extent, this.camera.position.toArray(), this.span);
    this.fly(new THREE.Vector3(...eye), new THREE.Vector3(...aim), false, false);
  }

  /** On a chair there. */
  sit(at: Point) {
    const { eye, aim } = seatAt(turn(at, this.flipped), this.extent, this.span);
    this.fly(new THREE.Vector3(...eye), new THREE.Vector3(...aim), false, true);
  }

  /** Where one stands now. */
  view(): ScanView {
    return { eye: turn(this.camera.position.toArray(), this.flipped), aim: turn(this.orbit.target.toArray(), this.flipped) };
  }

  private fly(to: THREE.Vector3, aim: THREE.Vector3, atOnce: boolean, seated: boolean) {
    // Hold on to the direction, not to the point: from a chair one turns one's head.
    const aimTo = seated ? to.clone().add(aim.clone().sub(to).setLength(this.span * SEAT)) : aim;
    this.orbit.rotateSpeed = 0.8;
    this.flight = { from: this.camera.position.clone(), to, aimFrom: this.orbit.target.clone(), aimTo, began: performance.now(), seated };
    if (atOnce || this.calm) this.arrive();
    this.wake();
  }

  private arrive() {
    const { flight: f } = this;
    if (!f) return;
    this.flight = null;
    this.camera.position.copy(f.to);
    this.orbit.target.copy(f.aimTo);
    // Turning one's head goes the other way round than turning a model.
    this.orbit.rotateSpeed = f.seated ? -0.35 : 0.8;
    this.orbit.update();
  }

  wake = () => {
    if (!this.frame && !this.dead) this.frame = requestAnimationFrame(this.tick);
  };

  private tick = (now: number) => {
    this.frame = 0;
    if (this.dead) return;
    const f = this.flight;
    if (f) {
      const t = Math.min(1, Math.max(0, (now - f.began) / 1000 / FLIGHT_S));
      const k = t * t * (3 - 2 * t);
      if (t === 1) this.arrive();
      else {
        this.camera.position.lerpVectors(f.from, f.to, k);
        this.orbit.target.lerpVectors(f.aimFrom, f.aimTo, k);
        this.camera.lookAt(this.orbit.target);
        this.wake();
      }
    } else this.orbit.update();
    this.gl.render(this.scene, this.camera);
    this.events.moved(this.place);
  };

  private place = (at: Point) => {
    const p = new THREE.Vector3(...turn(at, this.flipped)).project(this.camera);
    if (p.z > 1 || p.z < -1) return null;
    return { x: ((p.x + 1) / 2) * this.host.clientWidth, y: ((1 - p.y) / 2) * this.host.clientHeight };
  };

  private resize = () => {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    // On a tall phone the usual angle shows a slit of the room.
    this.camera.fov = w < h ? 72 : 58;
    this.camera.updateProjectionMatrix();
    this.wake();
  };

  /** A hand on the picture wins over a flight. */
  private hold = () => {
    if (!this.flight) return;
    this.flight = null;
    this.orbit.rotateSpeed = 0.8;
  };

  private down = (e: PointerEvent) => {
    this.press = this.press || e.button !== 0 ? null : { x: e.clientX, y: e.clientY };
  };

  private up = (e: PointerEvent) => {
    const { press } = this;
    this.press = null;
    if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_PX) return;
    const box = this.gl.domElement.getBoundingClientRect();
    const caster = new THREE.Raycaster();
    caster.setFromCamera(new THREE.Vector2(((press.x - box.left) / box.width) * 2 - 1, 1 - ((press.y - box.top) / box.height) * 2), this.camera);
    const [hit] = caster.intersectObject(this.mesh);
    if (hit) this.events.tapped(turn(hit.point.toArray(), this.flipped));
  };

  private lose = (e: Event) => {
    e.preventDefault();
    if (!this.dead) this.events.lost();
  };

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.frame);
    this.size.disconnect();
    this.orbit.dispose();
    this.mesh.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
    this.gl.domElement.remove();
  }
}
