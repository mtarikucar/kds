import * as THREE from 'three';
import { unzlibSync } from 'three/examples/jsm/libs/fflate.module.js';
import type { Figure, Look } from '../life';
import { TONES } from './material';
import { mood } from './mood';
import { rootTint } from './mesh';
import { TABLE_TOP } from './furnish';
import file from './assets/people.b64?raw';

/**
 * The people of the 3D venue. Their shapes come from `tools/venue-assets`
 * (sculpted once): a head, faces, hair styles, bodies and clothes. Everybody is
 * posed here with a dozen joints; the graphics chip bends the shapes. A full
 * house costs one draw call per garment, not per guest, and from a distance
 * everybody wears a plainer cut of the same clothes.
 *
 * What is worn below the head exists twice, for standing and (`shirt_`) for
 * sitting at a table. Both follow the same joints.
 */

/** Joints, in the order the shapes name them. The last one opens and closes the eyes. */
const [HIPS, TORSO, SKULL, ARM_L, FORE_L, ARM_R, FORE_R, THIGH_L, SHIN_L, THIGH_R, SHIN_R, EYES] = Array.from({ length: 12 }, (_, i) => i * 12);
const JOINTS = 12;
/** Three rows per joint, then the light from six sides and the spot on the floor. */
const ROW = JOINTS * 3 + 7;
const LIGHT = JOINTS * 12;

/** Where the joints sit on somebody who stands upright, in metres; the same numbers as in `people.py`. */
const HIP = 0.485;
const KNEE = 0.29;
const NECK = 0.93;
const SHOULDER = [0.178, 0.792] as const;
const ELBOW = [0.2435, 0.676] as const;
/** Where the lids meet. */
const LID = 1.052;

/** Colours of a person, in the order the shapes name them. */
const TONE = ['top', 'bottom', 'skin', 'hair', 'brow', 'shoe', 'white', 'apron', 'metal', 'food', 'eye', 'sole', 'iris', 'lip', 'cord', 'glint'] as const;
type Tone = (typeof TONE)[number];
const FIXED: Partial<Record<Tone, string>> = {
  shoe: '#e3dad0', white: '#ece0d6', metal: '#2c2624', food: '#b5562c', eye: '#1b0e0a', sole: '#f4eee8', lip: '#7c3a30', cord: '#b9aea6', glint: '#fff8f0',
};
/** What a tone is made of: cloth unless it says something else here. */
const MADE: Partial<Record<Tone, number>> = { skin: 1, lip: 1, hair: 2, brow: 0, white: 3, metal: 4, eye: 4, iris: 4, glint: 5, food: 3, shoe: 3, sole: 3 };

interface Shape {
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  joints: THREE.BufferAttribute;
  seen: THREE.BufferAttribute;
  index: THREE.BufferAttribute;
}
/** By name; `name~` is the plain cut. */
export type PeopleShapes = Map<string, Shape>;

/** Reads the file `people.py` writes; what the numbers mean is told there. */
export function readPeople(file: Uint8Array): PeopleShapes {
  const data = unzlibSync(file);
  let at = 4 + new DataView(data.buffer, data.byteOffset).getUint32(0, true);
  const parts = Object.entries(JSON.parse(new TextDecoder().decode(data.subarray(4, at))) as Record<string, [corners: number, triangles: number]>);
  const corners = parts.reduce((sum, [, [n]]) => sum + n, 0);
  const take = (count: number) => data.subarray(at, (at += count));
  /** One number of every corner, stored as steps from the corner before. */
  const column = (bytes: 1 | 2) => {
    const low = take(corners);
    const high = bytes > 1 ? take(corners) : null;
    const out = new Int32Array(corners);
    for (let i = 0, v = 0; i < corners; i++) {
      const step = low[i] | (high ? high[i] << 8 : 0);
      out[i] = v += (step >> 1) ^ -(step & 1);
    }
    return out;
  };
  const [x, y, z] = [column(2), column(2), column(2)];
  const [share, across, up, shade, a, b, tone, blush] = Array.from({ length: 8 }, () => column(1));
  const eighths = Array.from({ length: 8 }, () => column(1));
  const position = new Int16Array(corners * 4);
  const normal = new Int8Array(corners * 4);
  const joints = new Uint8Array(corners * 4);
  const seen = new Uint8Array(corners * 4);
  for (let i = 0; i < corners; i++) {
    const o = i * 4;
    position.set([x[i] * 8, y[i] * 8, z[i] * 8, (share[i] & 255) * 128.5], o);
    // The square a direction was unfolded into, folded back.
    let [u, v] = [(across[i] << 24) / (127 << 24), (up[i] << 24) / (127 << 24)];
    const w = 1 - Math.abs(u) - Math.abs(v);
    if (w < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
    const k = 127 / Math.hypot(u, v, w);
    normal.set([Math.round(u * k), Math.round(v * k), Math.round(w * k), shade[i]], o);
    joints.set([a[i], b[i], tone[i], blush[i]], o);
    for (let k = 0; k < 4; k++) seen[o + k] = (eighths[2 * k][i] & 15) | ((eighths[2 * k + 1][i] & 15) << 4);
  }
  const triangles = parts.reduce((sum, [, [, t]]) => sum + t, 0);
  const [low, high] = [take(triangles * 3), take(triangles * 3)];
  const index = new Uint16Array(triangles * 3);
  const shapes: PeopleShapes = new Map();
  let [corner, first] = [0, 0];
  for (const [name, [n, t]] of parts) {
    for (let i = first, fresh = 0; i < first + t * 3; i++) {
      const behind = low[i] | (high[i] << 8);
      index[i] = fresh - behind;
      if (!behind) fresh++;
    }
    const of = <T extends THREE.TypedArray>(all: T) => all.subarray(corner * 4, (corner + n) * 4);
    shapes.set(name, {
      position: new THREE.BufferAttribute(of(position), 4, true),
      normal: new THREE.BufferAttribute(of(normal), 4, true),
      joints: new THREE.BufferAttribute(of(joints), 4),
      seen: new THREE.BufferAttribute(of(seen), 4),
      index: new THREE.BufferAttribute(index.subarray(first, first + t * 3), 1),
    });
    corner += n;
    first += t * 3;
  }
  return shapes;
}

let shapes: PeopleShapes | null = null;
/**
 * The shapes travel as text inside the script: a script is kept by the
 * browser, a file with an ending the server does not know is not.
 */
export function peopleShapes(): PeopleShapes {
  if (!shapes) {
    const text = atob(file);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i);
    shapes = readPeople(bytes);
  }
  return shapes;
}

/** Is somebody far enough down for the shapes of those who sit? */
export const sits = (f: Pick<Figure, 'hipL'>) => f.hipL > 1.1;

/** Hair that is worn with a fine brow and long lashes. */
const FINE = new Set<Look['hairStyle']>(['bun', 'bob', 'long']);

/** Which shapes somebody is put together from. */
export function wornBy(f: Pick<Figure, 'look' | 'tray' | 'hipL'>): string[] {
  const { look } = f;
  const down = sits(f) ? '_' : '';
  const list: string[] = ['head', FINE.has(look.hairStyle) ? 'lashes' : 'face', `body${down}`, `${look.wear}${down}`];
  // A hat brings its own short hair.
  list.push(look.hat ?? look.hairStyle);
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
    in vec4 position; in vec4 normal; in vec4 joints; in vec4 seen;
    uniform sampler2D uCast; uniform vec3 cameraPosition, uToSun;
    out vec4 vTone; out vec4 vNormal; out vec3 vEye; out vec4 vLight; flat out int vMade;
    float eighth(int k) {
      float two = seen[(k & 7) >> 1];
      return ((k & 1) == 0 ? mod(two, 16.0) : floor(two / 16.0)) / 15.0;
    }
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
      vec4 tone = texelFetch(uCast, ivec2(int(joints.z + 0.5), int(who + 0.5)), 0);
      vMade = int(tone.a * 255.0 + 0.5);
      // Rosy cheeks, as much as this corner has of them.
      vTone.rgb = tone.rgb * tone.rgb * mix(vec3(1.0), vec3(0.82, 0.42, 0.38), joints.w / 255.0);
      vec3 n = normalize(vNormal.xyz);
      vec3 q = n * n;
      vLight = row(${JOINTS * 3} + (n.x > 0.0 ? 0 : 1)) * q.x + row(${JOINTS * 3 + 2} + (n.y > 0.0 ? 0 : 1)) * q.y + row(${JOINTS * 3 + 4} + (n.z > 0.0 ? 0 : 1)) * q.z;
      // From which side the lamp shines on this part of the body, in eighths of a turn: what stands in its way there is known.
      float way = atan(x.x * uToSun.x + y.x * uToSun.y + z.x * uToSun.z, x.z * uToSun.x + y.z * uToSun.y + z.z * uToSun.z) * 1.2732395 + 8.0;
      int k = int(way);
      vLight.a *= mix(eighth(k), eighth(k + 1), way - float(k));
      vEye = cameraPosition - at;
      gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform vec3 uSun, uToSun;
    ${TONES}
    in vec4 vTone; in vec4 vNormal; in vec3 vEye; in vec4 vLight; flat in int vMade;
    out vec4 color;
    /** A lamp this wide reaches a little around round shapes, and further through skin. */
    vec3 reach(float side, vec3 w) {
      vec3 k = clamp(side + w, 0.0, 9.0);
      return mix(k * k / (4.0 * w), vec3(side), step(w, vec3(side)));
    }
    void main() {
      vec3 n = normalize(vNormal.xyz);
      vec3 e = normalize(vEye);
      vec3 tone = vTone.rgb;
      // Light that bounces between bright walls of a fold: it is never grey there.
      float s = vNormal.w;
      vec3 shade = max(vec3(s), ((s * (2.0404 * tone - 0.3324) + (0.6417 - 4.7951 * tone)) * s + (2.7552 * tone + 0.6903)) * s);
      vec3 lamp = uSun * vLight.a / uToSun.y * reach(dot(n, uToSun), vMade == 1 ? vec3(0.72, 0.5, 0.42) : vec3(0.36));
      vec3 around = vLight.rgb * shade;
      vec3 c = tone * (around + lamp);
      float rim = 1.0 - max(0.0, dot(n, e));
      float h = max(0.0, dot(n, normalize(e + uToSun)));
      vec3 gleam = uSun * vLight.a;
      if (vMade == 0) c += (around + lamp) * 0.10 * rim * rim * sqrt(rim);
      else if (vMade == 1) c += around * 0.05 * rim * rim * rim + gleam * 0.035 * pow(h, 14.0);
      else if (vMade == 2) c += around * 0.05 * rim * rim * rim + gleam * 0.06 * pow(h, 22.0);
      else if (vMade == 3) c += around * 0.04 * rim * rim * rim + gleam * 0.05 * pow(h, 30.0);
      else if (vMade == 4) c += (around * 0.10 + gleam * 0.5 * pow(h, 60.0));
      else c = tone * 1.6;
      color = vec4(shown(c), 1.0);
    }`,
});

/** A soft spot under the feet of everybody who stands, and on the table under the arms of those who sit. */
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
      vec4 at = row(${JOINTS * 3 + 6});
      vAt = vec3(position, abs(at.w));
      vec2 p = position * vec2(0.36, 0.3) - vec2(0.05, 0.0);
      if (at.w < 0.0) {
        // In front of them, turned as they are.
        vec4 x = row(0); vec4 z = row(2);
        p = vec2(x.x, z.x) * position.x * 0.27 + vec2(x.z, z.z) * (0.31 + position.y * 0.2);
      }
      gl_Position = at.w == 0.0 ? vec4(2.0) : projectionMatrix * viewMatrix * vec4(at.x + p.x, at.y + 0.006, at.z + p.y, 1.0);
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
  const open = 1 - 0.9 * f.blink;
  for (let r = 0; r < 12; r += 4) {
    const up = M[SKULL + r + 1];
    M[EYES + r] = M[SKULL + r];
    M[EYES + r + 1] = up * open;
    M[EYES + r + 2] = M[SKULL + r + 2];
    M[EYES + r + 3] = M[SKULL + r + 3] + up * (1 - open) * LID;
  }
  const arm = (upper: number, fore: number, side: number, lift: number, spread: number, bent: number) => {
    bendX(upper, TORSO, -lift, SHOULDER[1], 0);
    bendZ(upper, upper, side * spread, side * SHOULDER[0], SHOULDER[1]);
    // A bent arm brings the hand in front of the body.
    bendY(fore, upper, -side * Math.min(0.75, bent * 0.53), side * ELBOW[0], 0);
    bendX(fore, fore, -bent, ELBOW[1], 0);
  };
  arm(ARM_L, FORE_L, 1, f.armL, f.spreadL, f.elbowL);
  arm(ARM_R, FORE_R, -1, f.armR, f.spreadR, f.elbowR);
  const leg = (thigh: number, shin: number, lift: number, bent: number) => {
    bendX(thigh, HIPS, -lift, HIP, 0);
    bendX(shin, thigh, bent, KNEE, 0);
  };
  leg(THIGH_L, SHIN_L, f.hipL, f.kneeL);
  leg(THIGH_R, SHIN_R, f.hipR, f.kneeR);
  return M;
}

/** Where the plan of a figure lies in the building, and the light in it. */
export interface Place {
  x: number;
  y: number;
  z: number;
  /** Light about chest high at a place of the building, from six sides; see `LightField.at`. */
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
  /** Who was drawn last, and whether they carried something or sat: that changes what they wear. */
  private last: Figure[] = [];
  private state: number[] = [];
  /** Everybody who wears a garment, and who of them is in the picture. */
  private lists = new Map<Garment, number[]>();
  private shown: boolean[] = [];
  private eye = new THREE.Frustum();
  private ball = new THREE.Sphere(new THREE.Vector3(), 0.9);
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
      geometry.setAttribute('seen', shape.seen);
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
    this.state = figures.map(stateOf);
    const lists = new Map<string, number[]>();
    figures.forEach((f, i) => {
      for (const name of wornBy(f)) lists.set(name, [...(lists.get(name) ?? []), i]);
      TONE.forEach((tone, k) => {
        const at = (i * TONE.length + k) * 4;
        this.colours.set(rootTint(FIXED[tone] ?? toneOf(f.look, tone)), at);
        this.colours[at + 3] = MADE[tone] ?? 0;
      });
    });
    for (const name of lists.keys()) this.garment(name);
    this.lists = new Map([...this.garments].map(([name, g]) => [g, lists.get(name) ?? []]));
    this.lists.set(this.spots, figures.map((_, i) => i));
    this.cast!.needsUpdate = true;
    this.shown = figures.map(() => true);
    this.list();
  }

  private list() {
    for (const [g, all] of this.lists) {
      const who = all.filter((i) => this.shown[i]);
      g.mesh.visible = who.length > 0;
      for (const cut of g.cuts) cut.instanceCount = who.length;
      (g.who.array as Float32Array).set(who);
      g.who.needsUpdate = true;
    }
  }

  /** Leaves out whoever is not in the picture: close up that is nearly everybody. */
  show(camera: THREE.Camera) {
    const { eye, ball, rows } = this;
    eye.setFromProjectionMatrix(EYE.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const shown = this.last.map((f, i) => {
      const at = i * ROW * 4 + LIGHT + 24;
      ball.center.set(rows[at], rows[at + 1] + 0.6, rows[at + 2]);
      return f.grown > 0 && eye.intersectsSphere(ball);
    });
    if (shown.every((s, i) => s === this.shown[i])) return;
    this.shown = shown;
    this.list();
  }

  /** `places`: one for each figure. */
  draw(figures: readonly Figure[], places: readonly Place[]) {
    this.reserve(figures.length);
    const same = figures.length === this.last.length && figures.every((f, i) => f === this.last[i] && stateOf(f) === this.state[i]);
    if (!same) this.dress(figures);
    const { rows } = this;
    figures.forEach((f, i) => {
      const { x, y, z, light } = places[i];
      const o = i * ROW * 4;
      rows.set(poseOf(f, x + f.x, y + f.floor + f.y, z + f.z), o);
      light(x + f.x, z + f.z, rows, o + LIGHT);
      const spot = o + LIGHT + 24;
      // Somebody on a chair has the shade of the chair below, and gives some to the table.
      const down = sits(f);
      rows[spot] = x + f.x;
      rows[spot + 1] = y + f.floor + (down ? TABLE_TOP : 0);
      rows[spot + 2] = z + f.z;
      rows[spot + 3] = f.rides ? 0 : down ? -0.7 * f.grown : f.grown;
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

const EYE = new THREE.Matrix4();

const stateOf = (f: Figure) => (f.tray ? 1 : 0) + (sits(f) ? 2 : 0);

/** Brows are a little darker than hair. */
const darker = (hex: string) => `#${new THREE.Color(hex).multiplyScalar(0.6).getHexString()}`;

function toneOf(look: Look, tone: Tone): string {
  switch (tone) {
    case 'bottom': return look.bottom;
    case 'skin': return look.skin;
    case 'hair': return look.hair;
    case 'brow': return darker(look.hair);
    case 'iris': return look.eyes;
    case 'apron': return look.apronTint;
    default: return look.top;
  }
}
