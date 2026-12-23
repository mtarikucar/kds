import * as THREE from 'three';
import { TONES } from '../../features/floor-plan/venue3d/world/material';
import { MeshBuilder, geometryOf } from '../../features/floor-plan/venue3d/world/mesh';
import { mood } from '../../features/floor-plan/venue3d/world/mood';
import type { SceneTable } from './model';

/**
 * What only the restaurant of the public pages has: the screen in the kitchen,
 * the slip that flies to it, and coins when a bill is paid. Metres of the plan.
 */

/** Its middle, on the back wall beside the kitchen. */
const SCREEN = new THREE.Vector3(7.05, 1.66, 0.25);
const FLIGHT = 0.95;
const COINS = 26;
const TOSS = 1.6;

/** Small moving things: lit by the hour alone, wherever in the room they are. */
const toyLook = () => new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms: mood,
  vertexShader: /* glsl */ `
    precision highp float;
    in vec3 position; in vec3 normal; in vec4 tint; in mat4 instanceMatrix;
    uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition;
    out vec4 vTint; out vec3 vNormal; out vec3 vEye;
    void main() {
      vec4 p = instanceMatrix * vec4(position, 1.0);
      vTint = vec4(tint.rgb * tint.rgb, tint.a);
      vNormal = mat3(instanceMatrix) * normal;
      vEye = cameraPosition - p.xyz;
      gl_Position = projectionMatrix * viewMatrix * p;
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform vec3 uSkyDay, uSkyDusk, uTableDay, uTableDusk, uSun, uLampTint, uToSun; uniform float uDusk;
    ${TONES}
    in vec4 vTint; in vec3 vNormal; in vec3 vEye; out vec4 color;
    void main() {
      vec3 n = normalize(vNormal);
      float h = max(0.0, dot(n, normalize(normalize(vEye) + uToSun)));
      // Half from above, half from what lies around, and the lamps in the evening.
      vec3 around = mix(mix(uTableDay * 0.4, uSkyDay + uTableDay * 0.2, 0.5 + 0.5 * n.y), mix(uTableDusk, uSkyDusk, 0.5 + 0.5 * n.y) + uLampTint * 0.8, uDusk);
      vec3 lamp = uSun * (1.0 - uDusk);
      vec3 c = vTint.rgb * (around + lamp / uToSun.y * max(0.0, dot(n, uToSun)));
      c += (around * 0.3 + lamp) * vTint.a * (pow(h, 40.0) * 0.5 + pow(h, 6.0) * 0.08);
      color = vec4(shown(c), 1.0);
    }`,
});

type Toy = THREE.InstancedMesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;

export class Toys {
  readonly group = new THREE.Group();
  private look = toyLook();
  private slip: Toy;
  private coins: Toy;
  private canvas = document.createElement('canvas');
  private picture = new THREE.CanvasTexture(this.canvas);
  private shown = '';
  private flight: { path: THREE.QuadraticBezierCurve3; t: number } | null = null;
  private toss: { at: THREE.Vector3; v: THREE.Vector3; spin: number }[] = [];
  private age = TOSS;
  private helper = new THREE.Object3D();
  private trash: { dispose: () => void }[] = [this.look, this.picture];

  constructor() {
    const frame = this.toy(1, (b) => {
      b.paint({ tint: '#2b2a2d', gloss: 0.5 }).box(1.36, 0.88, 0.06, 0.02);
    });
    this.helper.position.set(SCREEN.x, SCREEN.y, SCREEN.z - 0.035);
    this.helper.updateMatrix();
    frame.setMatrixAt(0, this.helper.matrix);
    frame.count = 1;

    this.canvas.width = 384;
    this.canvas.height = 240;
    this.picture.colorSpace = THREE.SRGBColorSpace;
    this.picture.anisotropy = 8;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 0.7875), new THREE.MeshBasicMaterial({ map: this.picture, toneMapped: false }));
    glass.position.copy(SCREEN);
    this.group.add(glass);
    this.trash.push(glass.geometry, glass.material);

    this.slip = this.toy(1, (b) => {
      b.paint({ tint: '#fffaf4' }).box(0.42, 0.56, 0.03, 0.012);
      b.paint({ tint: '#f2600c' }).box(0.42, 0.14, 0.036, 0.012, { at: [0, 0.21, 0] });
      b.paint({ tint: '#c9b8a8' });
      for (let i = 0; i < 3; i++) b.box(0.28 - (i % 2) * 0.08, 0.035, 0.036, 0, { at: [0, 0.06 - i * 0.1, 0] });
    });
    this.coins = this.toy(COINS, (b) => {
      b.paint({ tint: '#ffc531', gloss: 1 }).cyl(0.12, 0.12, 0.035, 18, { at: [0, -0.0175, 0] }, 0.008);
    });
    this.cooking([]);
  }

  private toy(copies: number, build: (b: MeshBuilder) => void): Toy {
    const b = new MeshBuilder();
    build(b);
    const m: Toy = new THREE.InstancedMesh(geometryOf(b.take()), this.look, copies);
    m.count = 0;
    m.frustumCulled = false;
    this.group.add(m);
    this.trash.push(m.geometry, m);
    return m;
  }

  /** The kitchen screen lists the tables whose food is being made. */
  cooking(tables: SceneTable[], again = false) {
    const list = tables.filter((t) => t.state === 'kitchen').slice(0, 3);
    const key = list.map((t) => `${t.no}:${t.lines.length}`).join();
    if (key === this.shown && this.picture.version && !again) return;
    this.shown = key;
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#10333a';
    g.fillRect(0, 0, 384, 240);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    list.forEach((t, i) => {
      const x = 14 + i * 122;
      g.fillStyle = '#fffaf4';
      g.fillRect(x, 16, 112, 208);
      g.fillStyle = '#f2600c';
      g.fillRect(x, 16, 112, 56);
      g.fillStyle = '#fff';
      g.font = '800 42px Gabarito, system-ui, sans-serif';
      g.fillText(String(t.no), x + 56, 46);
      g.fillStyle = '#cbb8ad';
      for (let k = 0; k < t.lines.length; k++) g.fillRect(x + 14, 92 + k * 30, 84 - (k % 2) * 22, 12);
    });
    this.picture.needsUpdate = true;
  }

  /** A slip flies from a table to the kitchen. */
  send(x: number, z: number) {
    const from = new THREE.Vector3(x, 1.2, z);
    const middle = from.clone().add(SCREEN).multiplyScalar(0.5);
    middle.y += 4;
    this.flight = { path: new THREE.QuadraticBezierCurve3(from, middle, SCREEN), t: 0 };
  }

  pay(x: number, z: number) {
    this.age = 0;
    this.toss = Array.from({ length: COINS }, () => ({
      at: new THREE.Vector3(x, 0.9, z),
      v: new THREE.Vector3((Math.random() - 0.5) * 3, 3.6 + Math.random() * 3, (Math.random() - 0.5) * 3),
      spin: Math.random() * 6,
    }));
  }

  /** True while something is in the air. */
  step(dt: number): boolean {
    const { helper, flight, slip, coins } = this;
    slip.count = flight ? 1 : 0;
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / FLIGHT);
      const k = flight.t * flight.t * (3 - 2 * flight.t);
      flight.path.getPoint(k, helper.position);
      helper.rotation.set(Math.sin(k * 9) * 0.35, k * Math.PI * 4, 0);
      helper.scale.setScalar(1.5 - k * 0.6);
      helper.updateMatrix();
      slip.setMatrixAt(0, helper.matrix);
      slip.instanceMatrix.needsUpdate = true;
      if (flight.t >= 1) this.flight = null;
    }
    this.age += dt;
    coins.count = this.age < TOSS ? COINS : 0;
    if (coins.count) {
      this.toss.forEach((c, i) => {
        c.v.y -= 11 * dt;
        c.at.addScaledVector(c.v, dt);
        if (c.at.y < 0.08) {
          c.at.y = 0.08;
          c.v.multiplyScalar(0.35).setY(Math.abs(c.v.y));
        }
        helper.position.copy(c.at);
        helper.rotation.set(c.spin + this.age * 9, c.spin, this.age * 5);
        helper.scale.setScalar(Math.min(1, (TOSS - this.age) * 3));
        helper.updateMatrix();
        coins.setMatrixAt(i, helper.matrix);
      });
      coins.instanceMatrix.needsUpdate = true;
    }
    return !!flight || coins.count > 0;
  }

  dispose() {
    for (const t of this.trash) t.dispose();
  }
}
