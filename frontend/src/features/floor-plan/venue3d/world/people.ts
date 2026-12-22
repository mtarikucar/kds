import * as THREE from 'three';
import type { Figure, Look } from '../life';
import { mood, TONES } from './material';
import { rootTint } from './mesh';
import file from './assets/people.b64?raw';

/**
 * The people of the 3D venue. Their shapes come from `tools/venue-assets`
 * (sculpted once in Blender): a body, tops, hair styles and things to wear.
 * Everybody is posed here with eleven joints; the graphics chip bends the
 * shapes. A full house costs one draw call per garment, not per guest, and
 * from a distance everybody wears a plainer cut of the same clothes.
 */

/** Joints, in the order the shapes name them. */
const [HIPS, TORSO, SKULL, ARM_L, FORE_L, ARM_R, FORE_R, THIGH_L, SHIN_L, THIGH_R, SHIN_R] = Array.from({ length: 11 }, (_, i) => i * 12);
const JOINTS = 11;
/** Three rows per joint, then the light and the spot on the floor. */
const ROW = JOINTS * 3 + 2;
const LIGHT = JOINTS * 12;

/** Where the joints sit on somebody who stands upright; metres. */
const HIP = 0.455;
const KNEE = 0.265;
const NECK = 0.9;
const SHOULDER = [0.138, 0.79] as const;
const ELBOW = [0.176, 0.645] as const;
const LEG = 0.068;

/** Colours of a person, in the order the shapes name them. */
const TONE = ['top', 'bottom', 'skin', 'hair', 'sleeve', 'shoe', 'white', 'apron', 'metal', 'food', 'eye', 'sole'] as const;
const FIXED: Partial<Record<(typeof TONE)[number], string>> = {
  shoe: '#39363a', white: '#faf7f1', metal: '#2f2b2a', food: '#c4622a', eye: '#2a1d1a', sole: '#f1ede6',
};
const GLOSSY = new Set<string>(['eye', 'metal']);

interface Shape {
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  joints: THREE.BufferAttribute;
  index: THREE.BufferAttribute;
}
/** By name; `name~` is the plain cut. */
export type PeopleShapes = Map<string, Shape>;

/** Reads the file `people.py` writes. */
export function readPeople(file: ArrayBuffer): PeopleShapes {
  const long = new DataView(file).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, long))) as Record<string, [corners: number, triangles: number, at: number]>;
  const shapes: PeopleShapes = new Map();
  for (const [name, [n, t, offset]] of Object.entries(head)) {
    const at = 4 + long + offset;
    shapes.set(name, {
      position: new THREE.BufferAttribute(new Int16Array(file, at, n * 4), 4, true),
      normal: new THREE.BufferAttribute(new Int8Array(file, at + n * 8, n * 4), 4, true),
      joints: new THREE.BufferAttribute(new Uint8Array(file, at + n * 12, n * 4), 4),
      index: new THREE.BufferAttribute(new Uint16Array(file, at + n * 16, t * 3), 1),
    });
  }
  return shapes;
}

let shapes: PeopleShapes | null = null;
/**
 * The shapes travel as text inside the script: a script is compressed on its
 * way and kept by the browser, a file with an ending the server does not know
 * is neither.
 */
export function peopleShapes(): PeopleShapes {
  if (!shapes) {
    const text = atob(file);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i);
    shapes = readPeople(bytes.buffer);
  }
  return shapes;
}

/** Which shapes somebody is put together from. */
export function wornBy(f: Pick<Figure, 'look' | 'tray'>): string[] {
  const { look } = f;
  const list = ['body', look.wear];
  // Under a hat hair is short.
  if (look.hat === 'helmet') list.push('helmet');
  else list.push(look.hat && look.hairStyle !== 'long' && look.hairStyle !== 'bob' ? 'crop' : look.hairStyle);
  if (look.hat === 'toque') list.push('toque');
  if (look.glasses) list.push('glasses');
  if (look.beard) list.push('beard');
  if (look.apron) list.push('apron');
  if (f.tray) list.push('tray');
  return list;
}

const SHADER = /* glsl */ `
  precision highp float; precision highp int; precision highp sampler2D;
  in float who;
  uniform mat4 projectionMatrix, viewMatrix;
  uniform sampler2D uPeople;
  vec4 row(int x) { return texelFetch(uPeople, ivec2(x, int(who + 0.5)), 0); }
`;

const bodyLook = () => new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms: { ...mood, uPeople: { value: null }, uCast: { value: null } },
  vertexShader: `${SHADER}
    in vec4 position; in vec4 normal; in vec4 joints;
    uniform sampler2D uCast; uniform vec3 cameraPosition;
    out vec4 vTone; out vec4 vNormal; out vec3 vEye; flat out vec4 vLight;
    void main() {
      int a = int(joints.x + 0.5) * 3;
      int b = int(joints.y + 0.5) * 3;
      vec4 x = row(a); vec4 y = row(a + 1); vec4 z = row(a + 2);
      if (position.w > 0.0) {
        x = mix(x, row(b), position.w);
        y = mix(y, row(b + 1), position.w);
        z = mix(z, row(b + 2), position.w);
      }
      vec4 p = vec4(position.xyz * 1.6, 1.0);
      vec3 at = vec3(dot(x, p), dot(y, p), dot(z, p));
      vNormal = vec4(dot(x.xyz, normal.xyz), dot(y.xyz, normal.xyz), dot(z.xyz, normal.xyz), normal.w);
      vTone = texelFetch(uCast, ivec2(int(joints.z + 0.5), int(who + 0.5)), 0);
      vTone.rgb *= vTone.rgb;
      vLight = row(${JOINTS * 3});
      vEye = cameraPosition - at;
      gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform vec3 uSky, uSun, uLamp, uBack, uToSun;
    ${TONES}
    in vec4 vTone; in vec4 vNormal; in vec3 vEye; flat in vec4 vLight;
    out vec4 color;
    void main() {
      vec3 n = normalize(vNormal.xyz);
      vec3 e = normalize(vEye);
      float shade = vNormal.w;
      float side = dot(n, uToSun);
      float up = n.y * 0.5 + 0.5;
      float open = vLight.r * shade * (0.5 + 0.42 * up + 0.12 * max(side, 0.0));
      // The light wraps a little around round shapes, as on matt toys.
      float sun = vLight.g * max(0.0, side * 0.86 + 0.14) * 1.25 * mix(0.45, 1.0, shade);
      float back = (vLight.r * 0.5 + vLight.g) * 0.55 * (1.0 - up) * shade;
      vec3 albedo = vTone.rgb;
      vec3 c = albedo * (uSky * toAndFro(open, albedo) + uSun * sun + uLamp * vLight.b * (0.35 + 0.65 * up) * mix(0.5, 1.0, shade) + uBack * back);
      float rim = 1.0 - max(0.0, dot(n, e));
      c += uSky * open * 0.07 * rim * rim * rim;
      vec3 h = normalize(e + uToSun);
      c += (uSun * vLight.g + uSky * open * 0.4) * vTone.a * pow(max(0.0, dot(n, h)), 50.0) * 0.6;
      color = vec4(shown(c), 1.0);
    }`,
});

/** A soft spot under the feet of everybody who stands. */
const spotLook = () => new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms: { uPeople: { value: null } },
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -3,
  polygonOffsetUnits: -3,
  vertexShader: `${SHADER}
    in vec2 position; out vec3 vAt;
    void main() {
      vec4 at = row(${JOINTS * 3 + 1});
      vAt = vec3(position, at.w);
      gl_Position = at.w <= 0.0 ? vec4(2.0) : projectionMatrix * viewMatrix * vec4(at.x + position.x * 0.36 - 0.05, at.y + 0.006, at.z + position.y * 0.3, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    precision highp float; in vec3 vAt; out vec4 color;
    void main() {
      float r = 1.0 - min(1.0, length(vAt.xy));
      color = vec4(0.16, 0.11, 0.09, r * r * (3.0 - 2.0 * r) * 0.5 * vAt.z);
    }`,
});

/** Three-by-four matrices of one person, row by row. */
const M = new Float64Array(JOINTS * 12);
const { cos, sin } = Math;

/** Joint `to` is `from`, turned by `a` about the x axis through a point. */
function bendX(to: number, from: number, a: number, py: number, pz: number) {
  const c = cos(a);
  const s = sin(a);
  for (let r = 0; r < 12; r += 4) {
    const m1 = M[from + r + 1];
    const m2 = M[from + r + 2];
    const n1 = m1 * c + m2 * s;
    const n2 = m2 * c - m1 * s;
    M[to + r + 3] = M[from + r + 3] + (m1 - n1) * py + (m2 - n2) * pz;
    M[to + r] = M[from + r];
    M[to + r + 1] = n1;
    M[to + r + 2] = n2;
  }
}
function bendY(to: number, from: number, a: number, px: number, pz: number) {
  const c = cos(a);
  const s = sin(a);
  for (let r = 0; r < 12; r += 4) {
    const m0 = M[from + r];
    const m2 = M[from + r + 2];
    const n0 = m0 * c - m2 * s;
    const n2 = m0 * s + m2 * c;
    M[to + r + 3] = M[from + r + 3] + (m0 - n0) * px + (m2 - n2) * pz;
    M[to + r] = n0;
    M[to + r + 1] = M[from + r + 1];
    M[to + r + 2] = n2;
  }
}
function bendZ(to: number, from: number, a: number, px: number, py: number) {
  const c = cos(a);
  const s = sin(a);
  for (let r = 0; r < 12; r += 4) {
    const m0 = M[from + r];
    const m1 = M[from + r + 1];
    const n0 = m0 * c + m1 * s;
    const n1 = m1 * c - m0 * s;
    M[to + r + 3] = M[from + r + 3] + (m0 - n0) * px + (m1 - n1) * py;
    M[to + r] = n0;
    M[to + r + 1] = n1;
    M[to + r + 2] = M[from + r + 2];
  }
}

/** Works out where every joint of a person is; the result is in rows, joint after joint. */
export function poseOf(f: Figure, x: number, y: number, z: number): Float64Array {
  const s = f.look.size * f.grown;
  const c = cos(f.heading) * s;
  const n = sin(f.heading) * s;
  M[0] = c; M[1] = 0; M[2] = n; M[3] = x;
  M[4] = 0; M[5] = s; M[6] = 0; M[7] = y;
  M[8] = -n; M[9] = 0; M[10] = c; M[11] = z;
  bendX(TORSO, HIPS, f.lean, HIP, 0);
  bendY(TORSO, TORSO, f.twist, 0, 0);
  bendY(SKULL, TORSO, f.turn - f.twist * 0.6, 0, 0);
  bendX(SKULL, SKULL, f.nod - f.lean * 0.5, NECK, 0);
  bendZ(SKULL, SKULL, f.tilt, 0, NECK);
  const arm = (upper: number, fore: number, side: number, lift: number, spread: number, bent: number) => {
    bendX(upper, TORSO, -lift, SHOULDER[1], 0);
    bendZ(upper, upper, side * spread, side * SHOULDER[0], SHOULDER[1]);
    // A bent arm brings the hand in front of the body.
    bendY(fore, upper, -side * Math.min(0.5, bent * 0.3), side * ELBOW[0], 0);
    bendX(fore, fore, -bent, ELBOW[1], 0);
  };
  arm(ARM_L, FORE_L, 1, f.armL, f.spreadL, f.elbowL);
  arm(ARM_R, FORE_R, -1, f.armR, f.spreadR, f.elbowR);
  const leg = (thigh: number, shin: number, side: number, lift: number, bent: number) => {
    bendX(thigh, HIPS, -lift, HIP, 0);
    if (lift > 0.8) bendZ(thigh, thigh, side * 0.1, side * LEG, HIP);
    bendX(shin, thigh, bent, KNEE, 0);
  };
  leg(THIGH_L, SHIN_L, 1, f.hipL, f.kneeL);
  leg(THIGH_R, SHIN_R, -1, f.hipR, f.kneeR);
  return M;
}

/** Where the plan of a figure lies in the building, and the light in it. */
export interface Place {
  x: number;
  y: number;
  z: number;
  /** Light about chest high at a place of the building: sky, sun, lamps, thrown back. */
  light: (x: number, z: number, out: Float32Array, at: number) => void;
}

interface Garment {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  /** The good cut, and the plain one if there is one. */
  cuts: THREE.InstancedBufferGeometry[];
  who: THREE.InstancedBufferAttribute;
}

/** Draws a list of figures; call `draw` after they moved. */
export class Crowd {
  readonly group = new THREE.Group();
  private size = 0;
  private rows = new Float32Array(0);
  private colours = new Uint8Array(0);
  private people: THREE.DataTexture | null = null;
  private cast: THREE.DataTexture | null = null;
  private skin = bodyLook();
  private spot = spotLook();
  private garments = new Map<string, Garment>();
  private spots: Garment;
  /** Who was drawn last and what they carried: new faces need new colours. */
  private last: Figure[] = [];
  private trays: boolean[] = [];
  private close = true;

  constructor(private model: PeopleShapes) {
    const flat = new THREE.InstancedBufferGeometry();
    flat.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
    flat.setIndex([0, 2, 1, 0, 3, 2]);
    this.spots = this.add([flat], this.spot);
    this.spots.mesh.renderOrder = 2;
    this.reserve(32);
  }

  private add(cuts: THREE.InstancedBufferGeometry[], m: THREE.RawShaderMaterial): Garment {
    const who = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, this.size)), 1);
    for (const g of cuts) {
      g.setAttribute('who', who);
      g.instanceCount = 0;
      // Asked for by three.js before it sorts; bent shapes have no fixed one.
      g.boundingSphere = new THREE.Sphere();
    }
    const mesh = new THREE.Mesh(this.cut(cuts), m);
    // Bent limbs and walkers leave any box one could work out.
    mesh.frustumCulled = mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return { mesh, cuts, who };
  }
  private cut = (cuts: THREE.InstancedBufferGeometry[]) => cuts[this.close ? 0 : cuts.length - 1];

  private garment(name: string): Garment | null {
    let g = this.garments.get(name);
    if (g) return g;
    const cuts = [name, `${name}~`].flatMap((n) => this.model.get(n) ?? []).map((shape) => {
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setIndex(shape.index);
      geometry.setAttribute('position', shape.position);
      geometry.setAttribute('normal', shape.normal);
      geometry.setAttribute('joints', shape.joints);
      return geometry;
    });
    if (!cuts.length) return null;
    this.garments.set(name, (g = this.add(cuts, this.skin)));
    return g;
  }

  /** `close`: seen from near enough for the good clothes. */
  look(close: boolean) {
    if (close === this.close) return;
    this.close = close;
    for (const g of this.garments.values()) g.mesh.geometry = this.cut(g.cuts);
  }

  private reserve(n: number) {
    if (n <= this.size) return;
    this.size = Math.max(n, this.size * 2);
    this.people?.dispose();
    this.cast?.dispose();
    this.rows = new Float32Array(this.size * ROW * 4);
    this.colours = new Uint8Array(this.size * TONE.length * 4);
    this.people = new THREE.DataTexture(this.rows, ROW, this.size, THREE.RGBAFormat, THREE.FloatType);
    this.cast = new THREE.DataTexture(this.colours, TONE.length, this.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.skin.uniforms.uPeople.value = this.spot.uniforms.uPeople.value = this.people;
    this.skin.uniforms.uCast.value = this.cast;
    for (const g of [...this.garments.values(), this.spots]) {
      g.who = new THREE.InstancedBufferAttribute(new Float32Array(this.size), 1);
      for (const cut of g.cuts) {
        // three.js never draws more copies than it first saw room for, until it starts afresh.
        cut.dispose();
        cut.setAttribute('who', g.who);
      }
    }
    this.last = [];
  }

  private dress(figures: readonly Figure[]) {
    this.last = [...figures];
    this.trays = figures.map((f) => f.tray);
    const lists = new Map<string, number[]>();
    figures.forEach((f, i) => {
      for (const name of wornBy(f)) lists.set(name, [...(lists.get(name) ?? []), i]);
      TONE.forEach((tone, k) => {
        const at = (i * TONE.length + k) * 4;
        this.colours.set(rootTint(FIXED[tone] ?? toneOf(f.look, tone)), at);
        this.colours[at + 3] = GLOSSY.has(tone) ? 255 : 0;
      });
    });
    for (const name of lists.keys()) this.garment(name);
    for (const [name, g] of this.garments) this.list(g, lists.get(name) ?? []);
    this.list(this.spots, figures.map((_, i) => i));
    this.cast!.needsUpdate = true;
  }

  private list(g: Garment, who: number[]) {
    g.mesh.visible = who.length > 0;
    for (const cut of g.cuts) cut.instanceCount = who.length;
    (g.who.array as Float32Array).set(who);
    g.who.needsUpdate = true;
  }

  /** `places`: one for each figure. */
  draw(figures: readonly Figure[], places: readonly Place[]) {
    this.reserve(figures.length);
    const same = figures.length === this.last.length && figures.every((f, i) => f === this.last[i] && f.tray === this.trays[i]);
    if (!same) this.dress(figures);
    const { rows } = this;
    figures.forEach((f, i) => {
      const { x, y, z, light } = places[i];
      const o = i * ROW * 4;
      rows.set(poseOf(f, x + f.x, y + f.y, z + f.z), o);
      light(x + f.x, z + f.z, rows, o + LIGHT);
      const spot = o + LIGHT + 4;
      rows[spot] = x + f.x;
      rows[spot + 1] = y;
      rows[spot + 2] = z + f.z;
      // Somebody on a chair has the shade of the chair.
      rows[spot + 3] = f.hipL > 0.9 ? 0 : f.grown;
    });
    if (figures.length) this.people!.needsUpdate = true;
  }

  dispose() {
    for (const g of [...this.garments.values(), this.spots].flatMap(({ cuts }) => cuts)) {
      // The shapes belong to every crowd; only the lists go.
      for (const name of Object.keys(g.attributes)) if (name !== 'who') g.deleteAttribute(name);
      g.setIndex(null);
      g.dispose();
    }
    this.people?.dispose();
    this.cast?.dispose();
    this.skin.dispose();
    this.spot.dispose();
  }
}

function toneOf(look: Look, tone: (typeof TONE)[number]): string {
  switch (tone) {
    case 'bottom': return look.bottom;
    case 'skin': return look.skin;
    case 'hair': return look.hair;
    case 'apron': return look.apronTint;
    default: return look.top;
  }
}
