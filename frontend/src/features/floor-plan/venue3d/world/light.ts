import * as THREE from 'three';
import { mood } from './mood';
import type { Vec3 } from './mesh';
import { shareAfter } from './pace';

/**
 * Light of the 3D venue. Nothing about it is worked out while the picture
 * runs: once per plan the graphics chip looks at the rooms from some hundred
 * and fifty directions and notes, for every corner of the furniture and every
 * spot of the floors and walls, what light arrives there. Afterwards a frame
 * costs one look at those notes, whatever the device.
 *
 * It is the light of a photo studio: one big soft lamp from the side, a little
 * light from everywhere, and what floors, walls and the bright table throw
 * back at each other, in their own colours. There are two sets of notes, one
 * for the day and one for the evening, so one can turn into the other.
 */

/** Two pictures: light of the day (alpha: the big lamp), and of the evening (alpha: how open the place is). */
export type LightPicture = THREE.WebGLRenderTarget;

/** Furniture: the light sits at the corners of the shape. */
export interface Body {
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  light: LightPicture;
  /** How far each wall stands, by number; see `MeshBuilder.wall`. */
  open: number[];
}

/** Floors and walls: their light is a picture. */
export interface Flats {
  geometry: THREE.BufferGeometry;
  /** Its patches as they lie in the light picture. */
  spots: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  light: LightPicture;
  open: number[];
  /** It is land rather than a floor: its patches lean a little further from corner to corner. */
  bent?: boolean;
}

/** Something that only throws shade: another storey, people on their chairs. */
export type Shade = Pick<Body, 'geometry' | 'matrix' | 'open'>;

/** A lamp, a strip of light from `at` to `to`, or a window. */
export interface Lamp {
  at: Vec3;
  to?: Vec3;
  /** Points into the room: a window, or the wall a strip runs along. Without it the light goes straight down. */
  face?: Vec3;
  /** How bright by day and in the evening. */
  day: number;
  evening: number;
  /** Lit as one lamp, seen as these. */
  bulbs?: Vec3[];
  /** Hangs in the ceiling that was cut away: its light is there, the lamp is not. */
  unseen?: boolean;
  /** Number of the wall or piece it comes and goes with. While that is away nobody sees the lamp, only its light. */
  wall?: number;
}

export interface LightJob {
  bodies: Body[];
  flats: Flats[];
  shades?: Shade[];
  lamps: Lamp[];
  /** Everything that throws shade. */
  bounds: THREE.Box3;
  /** What floors and walls are made of: the light they throw back has its colour. */
  surfaces: THREE.Texture;
  /** Metres around a spot over which it looks for the big lamp; a room does with the usual few centimetres. */
  spread?: number;
}

/** Corners per row of a light picture. */
export const LIGHT_ROW = 512;
/** Most walls and pieces of a storey that can move by themselves. */
export const WALLS = 32;
/** From this number on it is no wall but a piece of furniture: it grows out of the floor. */
export const PIECE = 64;

const target = (w: number, h: number, count: number, smooth: boolean, depthBuffer = false) => new THREE.WebGLRenderTarget(w, h, {
  count, depthBuffer,
  type: THREE.HalfFloatType,
  format: THREE.RGBAFormat,
  magFilter: smooth ? THREE.LinearFilter : THREE.NearestFilter,
  minFilter: smooth ? THREE.LinearFilter : THREE.NearestFilter,
  generateMipmaps: false,
});
export const lightOfBody = (corners: number): LightPicture => target(LIGHT_ROW, Math.max(1, Math.ceil(corners / LIGHT_ROW)), 2, false);
export const lightOfFlats = (width: number, height: number): LightPicture => target(Math.max(8, Math.round(width)), Math.max(8, Math.round(height)), 2, true);

/** Where the big lamp stands: to the right, high up. */
const SUN = mood.uToSun.value;
/** Half its width as seen from the room, radians: that is what makes the shade soft. */
const SOFT = (21 * Math.PI) / 180;

/** Metres around a spot over which it looks for the big lamp: about half of what lies between two of its directions behind a table. */
const SPREAD = 0.03;

/** Walls that stand between the viewer and the room sink into the floor. */
export const STANDING = /* glsl */ `
  uniform float uOpen[${WALLS}];
  vec3 standing(vec3 p, float wall) {
    if (wall < 0.5) return p;
    float up = uOpen[int((wall > ${PIECE}.0 - 0.5 ? wall - ${PIECE}.0 : wall) + 0.5)];
    if (up < 0.01) return vec3(0.0, -50.0, 0.0);
    return vec3(p.x, p.y * up, p.z);
  }
`;

const PIPE = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler2D;
  precision highp sampler2DShadow;
`;

/**
 * What arrives at a spot from one direction: the big lamp, unless something
 * stands in the way, or else the light of the wall, floor or table over there.
 * `wide`: the spot looks for the lamp around itself as well.
 */
const ARRIVING = /* glsl */ `
  uniform mat4 uShade;
  uniform sampler2DShadow uDepth;
  uniform sampler2D uNearDay, uNearDusk, uFarDay, uFarDusk;
  uniform vec3 uDir, uVoidDay, uVoidDusk, uAside, uAloft;
  uniform float uBias, uWeight, uSpread;
  uniform bool uLampLooks, uBare;
  void arriving(vec3 p, vec3 n, bool wide, out vec4 day, out vec4 dusk) {
    day = dusk = vec4(0.0);
    float facing = dot(n, uDir);
    if (facing <= 0.0) return;
    float slope = facing * uWeight;
    vec3 s = (uShade * vec4(p + (n + uDir) * uBias, 1.0)).xyz;
    if (uLampLooks && wide) {
      // Four looks along its own surface fill the gaps between one direction and the next.
      vec3 a = uAside - uDir * dot(uAside, n) / max(facing, 0.2);
      vec3 b = uAloft - uDir * dot(uAloft, n) / max(facing, 0.2);
      a = mat3(uShade) * a;
      b = mat3(uShade) * b;
      day.a = slope * 0.25 * (texture(uDepth, s + a) + texture(uDepth, s - a) + texture(uDepth, s + b) + texture(uDepth, s - b));
      return;
    }
    float free = texture(uDepth, s);
    if (uLampLooks) {
      day.a = slope * free;
      return;
    }
    // Of the walls between here and there the last one counts.
    vec4 a = texture(uNearDay, s.xy);
    vec4 b = texture(uFarDay, s.xy);
    vec3 l = uVoidDay;
    vec3 e = uVoidDusk;
    if (a.a > 0.0 && a.a < s.z) {
      l = a.rgb;
      e = texture(uNearDusk, s.xy).rgb;
    }
    if (b.a > 0.0 && b.a < s.z) {
      l = b.rgb;
      e = texture(uFarDusk, s.xy).rgb;
    }
    if (uBare) free = 1.0;
    // Furniture in the way throws a little back as well: from above one sees it lit, from below in its own shade.
    float lit = clamp(0.42 - uDir.y, 0.12, 1.0);
    day.rgb = slope * mix(vec3(1.05, 0.79, 0.60) * lit, l, free);
    dusk = slope * vec4(mix(vec3(0.24, 0.144, 0.084) * lit, e, free), free);
  }
`;

/** Nothing arrives from behind: about half of all corners and patches need not be drawn at all. */
const TURNED_AWAY = 'if (dot(n, uDir) <= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);';

export const LAMPS = 48;
const LAMPLIGHT = /* glsl */ `
  uniform vec4 uLamps[${LAMPS}], uLampEnds[${LAMPS}];
  uniform vec3 uLampFaces[${LAMPS}];
  uniform int uLampCount;
  uniform vec3 uLampTint, uWindow;
  void lamplight(vec3 p, vec3 n, out vec4 day, out vec4 dusk) {
    vec2 sum = vec2(0.0);
    float panes = 0.0;
    for (int i = 0; i < uLampCount; i++) {
      vec3 way = uLampEnds[i].xyz - uLamps[i].xyz;
      vec3 face = uLampFaces[i];
      vec2 strong = vec2(uLamps[i].w, uLampEnds[i].w);
      float far = length(way);
      if (far > 0.0) {
        // All the light of a line at once: straight from it, and from its longer side.
        way /= far;
        vec3 d = uLamps[i].xyz - p;
        float s = dot(d, way);
        d -= way * s;
        float r = max(length(d), 0.02);
        vec3 l = d / r;
        float a = inversesqrt(r * r + s * s);
        float b = inversesqrt(r * r + (s + far) * (s + far));
        vec3 all = l * ((s + far) * b - s * a) / r + way * (a - b);
        vec3 aim = normalize(vec3(face.x * 0.5, -1.0, face.z * 0.5));
        sum += strong * 0.5 * max(0.0, dot(n, all)) * max(0.0, -dot(aim, l)) * smoothstep(2.4, 0.6, r);
        continue;
      }
      vec3 d = uLamps[i].xyz - p;
      float r2 = dot(d, d) + 1e-4;
      vec3 l = d / sqrt(r2);
      if (dot(face, face) > 0.0) {
        panes += strong.x * max(0.0, -dot(face, l)) * max(0.0, dot(n, l)) / (0.22 + r2);
        continue;
      }
      // The shade over the bulb keeps its light down.
      sum += strong * smoothstep(-0.35, 0.6, l.y) * max(0.0, dot(n, l) * 0.8 + 0.2) / (0.4 + r2);
    }
    day = vec4(uLampTint * sum.x + uWindow * panes, 0.0);
    dusk = vec4(uLampTint * sum.y, 0.0);
  }
`;

type Kind = 'lamp' | 'first' | 'second' | 'all';
interface Look {
  dir: THREE.Vector3;
  weight: number;
  /** The big lamp; or everything else, first only between floors and walls, twice, then for everything. */
  kind: Kind;
}

/** Directions evenly over the whole sphere, in an order that leaves no side out for long. */
function sphere(n: number, kind: Kind, turn: number): Look[] {
  const list: Look[] = Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * i + 1) / n;
    const r = Math.sqrt(1 - y * y);
    const a = i * Math.PI * (3 - Math.sqrt(5)) + turn;
    return { dir: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), weight: 4 / n, kind };
  });
  return list;
}

function looks({ suns, rounds, all }: LightCare): Look[] {
  const side = new THREE.Vector3(0, 1, 0).cross(SUN).normalize();
  const up = SUN.clone().cross(side);
  const lamp = Array.from({ length: suns }, (_, i): Look => {
    const r = Math.sqrt((i + 0.5) / suns) * Math.tan(SOFT);
    const a = i * Math.PI * (3 - Math.sqrt(5));
    return { dir: SUN.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize(), weight: 0, kind: 'lamp' };
  });
  // A level spot in the open gets exactly 1.
  const level = lamp.reduce((n, l) => n + l.dir.y, 0);
  for (const l of lamp) l.weight = 1 / level;
  return [...lamp, ...(rounds ? [...sphere(rounds, 'first', 0.4), ...sphere(rounds, 'second', 1.1)] : []), ...sphere(all, 'all', 0)];
}

const glsl = ({ vertexShader, fragmentShader, ...o }: { vertexShader: string; fragmentShader: string } & Partial<THREE.ShaderMaterialParameters>) =>
  new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, ...o, vertexShader: PIPE + vertexShader, fragmentShader: PIPE + fragmentShader });

const ADD: Partial<THREE.ShaderMaterialParameters> = {
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true,
};
const OUT = 'layout(location = 0) out vec4 day; layout(location = 1) out vec4 dusk;';

/** From how many directions the light is worked out. */
export interface LightCare {
  suns: number;
  /** For light that goes to and fro between floors and walls. */
  rounds: number;
  all: number;
  /** Too few of them for furniture to stand in the way: each would leave its outline on the floor. */
  bare?: boolean;
}

/** Light for something that is no part of a venue. */
export interface LightOrder {
  job: (surfaces: THREE.Texture) => LightJob;
  care: LightCare;
  /** Does anybody still want it? */
  holds: () => boolean;
  done: () => void;
}
export const FINE: LightCare = { suns: 56, rounds: 20, all: 96 };
/** For weak devices. */
export const PLAIN: LightCare = { suns: 28, rounds: 12, all: 48 };
/** For the very first picture; a better one follows. */
export const ROUGH: LightCare = { suns: 8, rounds: 0, all: 28, bare: true };

/** Works the light of one plan out, a few directions per frame. */
export class LightMaker {
  private plan: Look[] = [];
  private at = 0;
  private job: LightJob | null = null;
  /** Directions the chip gets done within a frame, as far as is known. */
  private share = 4;
  /** Stands while the chip is at its last share, given to it at `since`. */
  private fence: WebGLSync | null = null;
  private since = 0;
  /** What it got done for this job so far, and how long it had for that. */
  private tally = { looks: 0, ms: 0 };
  private depth: THREE.WebGLRenderTarget;
  /** Floors and walls as seen from one direction: the nearest and the furthest that turn their back. */
  private near: THREE.WebGLRenderTarget;
  private far: THREE.WebGLRenderTarget;
  /** Light of floors and walls while it goes to and fro. */
  private rounds: [LightPicture, LightPicture][] = [];
  private eye = new THREE.OrthographicCamera();
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private stage = new THREE.Scene();
  private solid = new THREE.Mesh();
  private sheet = new THREE.Mesh();
  private dots = new THREE.Points();
  private shared = {
    uShade: { value: new THREE.Matrix4() },
    uDepth: { value: null as THREE.Texture | null },
    uNearDay: { value: null as THREE.Texture | null },
    uNearDusk: { value: null as THREE.Texture | null },
    uFarDay: { value: null as THREE.Texture | null },
    uFarDusk: { value: null as THREE.Texture | null },
    uDir: { value: new THREE.Vector3() },
    uAside: { value: new THREE.Vector3() },
    uAloft: { value: new THREE.Vector3() },
    uWeight: { value: 0 },
    uLampLooks: { value: false },
    /** Furniture lets everything but the big lamp through. */
    uBare: { value: false },
    uVoidDay: { value: new THREE.Vector3() },
    uVoidDusk: { value: new THREE.Vector3() },
    uBias: { value: 0.02 },
    uSpread: { value: SPREAD },
    uBent: { value: false },
    uLamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) },
    uLampEnds: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) },
    uLampFaces: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
    uLampCount: { value: 0 },
    uLampTint: mood.uLampTint,
    uWindow: mood.uWindow,
    uOpen: { value: new Array<number>(WALLS).fill(1) },
    /** 1: floor boards are left out, their floors answer for them. */
    uBoards: { value: 0 },
  };
  private shade = glsl({
    uniforms: this.shared,
    side: THREE.DoubleSide,
    colorWrite: false,
    vertexShader: `${STANDING}
      in vec3 position; in vec4 aux; uniform mat4 projectionMatrix, viewMatrix, modelMatrix; uniform float uBoards;
      void main() {
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(standing(position, aux.y), 1.0);
        if (uBoards > 0.5 && aux.w > 254.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      }`,
    fragmentShader: 'out vec4 c; void main() { c = vec4(1.0); }',
  });
  private seen = [THREE.LessDepth, THREE.GreaterDepth].map((depthFunc) => glsl({
    // Its own surfaces: those of `mood` belong to the venue that was drawn last, and before the first picture to nobody.
    uniforms: {
      ...this.shared, ...mood, uSurfaces: { value: null as THREE.Texture | null },
      uAround: { value: null as THREE.Texture | null }, uAroundDusk: { value: null as THREE.Texture | null }, uDirect: { value: null as THREE.Texture | null },
    },
    side: THREE.BackSide,
    depthFunc,
    vertexShader: `${STANDING}
      in vec3 position; in vec4 tint; in vec4 aux; in vec2 spot; uniform mat4 projectionMatrix, viewMatrix, modelMatrix;
      out vec2 vSpot; flat out vec4 vTint; flat out vec2 vGlow;
      void main() {
        vSpot = spot;
        vTint = vec4(tint.rgb * tint.rgb, aux.x);
        float kind = floor(aux.z / 64.0);
        vGlow = vec2(kind, (aux.z - kind * 64.0) / 63.0);
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(standing(position, aux.y), 1.0);
      }`,
    fragmentShader: `precision mediump sampler2DArray;
      uniform sampler2D uAround, uAroundDusk, uDirect; uniform sampler2DArray uSurfaces; uniform vec3 uSun, uPaneDay, uPaneDusk; uniform bool uBare;
      in vec2 vSpot; flat in vec4 vTint; flat in vec2 vGlow; ${OUT}
      void main() {
        // The smallest copy of a surface is its average colour.
        vec3 albedo = vTint.rgb * textureLod(uSurfaces, vec3(0.5, 0.5, vTint.a), 16.0).rgb * 2.0;
        day = vec4(albedo * (texture(uAround, vSpot).rgb + uSun * texture(uDirect, vSpot).a), gl_FragCoord.z);
        dusk = vec4(albedo * texture(uAroundDusk, vSpot).rgb, 1.0);
        // Right under a strip of light a wall is so bright that its picture would show on the wall across, the clearer the fewer the directions.
        day.rgb /= max(1.0, max(max(day.r, day.g), day.b) / 2.4);
        dusk.rgb /= max(1.0, max(max(dusk.r, dusk.g), dusk.b) / (uBare ? 0.16 : 0.45));
        if (vGlow.x == 1.0) {
          day.rgb = mix(day.rgb, uPaneDay, vGlow.y);
          dusk.rgb = mix(dusk.rgb, uPaneDusk, vGlow.y);
        }
      }`,
  }));
  /** What hangs on a wall that is away is lit as if it were there: the moment it comes up it is not black. */
  private corners = [false, true].map((lamps) => glsl({
    uniforms: { ...this.shared, uRows: { value: 1 } },
    ...ADD,
    vertexShader: `${lamps ? LAMPLIGHT : ARRIVING}
      in vec3 position; in vec3 normal; uniform mat4 modelMatrix; uniform float uRows; flat out vec4 vDay; flat out vec4 vDusk;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        vec3 n = normalize(mat3(modelMatrix) * normal);
        ${lamps ? 'lamplight(p, n' : 'arriving(p, n, false'}, vDay, vDusk);
        vec2 at = vec2(gl_VertexID % ${LIGHT_ROW}, gl_VertexID / ${LIGHT_ROW}) + 0.5;
        gl_Position = vec4(at / vec2(${LIGHT_ROW}.0, uRows) * 2.0 - 1.0, 0.0, 1.0);
        gl_PointSize = 1.0;
        ${lamps ? '' : TURNED_AWAY}
      }`,
    fragmentShader: `flat in vec4 vDay; flat in vec4 vDusk; ${OUT} void main() { day = vDay; dusk = vDusk; }`,
  }));
  private patches = [false, true].map((lamps) => glsl({
    uniforms: { ...this.shared },
    ...ADD,
    side: THREE.DoubleSide,
    vertexShader: `in vec3 position; in vec3 normal; in vec2 spot; uniform mat4 modelMatrix; uniform vec3 uDir; uniform bool uBent; out vec3 vAt; out vec3 vNormal;
      void main() {
        vAt = (modelMatrix * vec4(position, 1.0)).xyz;
        vec3 n = normalize(mat3(modelMatrix) * normal);
        vNormal = n;
        gl_Position = vec4(spot, 0.0, 1.0);
        // Of a bent patch one corner may face the light and the next one not.
        ${lamps ? '' : `if (!uBent) ${TURNED_AWAY}`}
      }`,
    fragmentShader: `${lamps ? LAMPLIGHT : ARRIVING}
      in vec3 vAt; in vec3 vNormal; ${OUT}
      void main() { ${lamps ? 'lamplight(vAt, normalize(vNormal)' : 'arriving(vAt, normalize(vNormal), length(dFdx(vAt)) < 2.0 * uSpread'}, day, dusk); }`,
  }));

  /** `size`: side of the depth picture. */
  constructor(private gl: THREE.WebGLRenderer, size = 1536) {
    this.depth = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType) });
    const d = this.depth.depthTexture!;
    d.compareFunction = THREE.LessEqualCompare;
    d.magFilter = d.minFilter = THREE.LinearFilter;
    this.near = target(size / 4, size / 4, 2, false, true);
    this.far = target(size / 4, size / 4, 2, false, true);
    const s = this.shared;
    s.uDepth.value = d;
    [s.uNearDay.value, s.uNearDusk.value] = this.near.textures;
    [s.uFarDay.value, s.uFarDusk.value] = this.far.textures;
    this.stage.matrixWorldAutoUpdate = false;
    for (const o of [this.solid, this.sheet, this.dots]) o.matrixAutoUpdate = o.frustumCulled = false;
  }

  get done() {
    return this.at >= this.plan.length;
  }

  /** 0 to 1: how much of the work is behind. */
  get progress() {
    return this.plan.length ? this.at / this.plan.length : 1;
  }

  /** Directions the chip gets done in a sixtieth of a second, 0 as long as nobody knows. */
  get speed() {
    const { looks: n, ms } = this.tally;
    return ms > 60 ? (n / ms) * (1000 / 60) : 0;
  }

  begin(job: LightJob, care: LightCare = FINE) {
    this.drop();
    this.job = job;
    this.tally = { looks: 0, ms: 0 };
    this.plan = looks(care);
    this.at = 0;
    this.shared.uBare.value = !!care.bare;
    this.shared.uSpread.value = job.spread ?? SPREAD;
    for (const m of this.seen) m.uniforms.uSurfaces.value = job.surfaces;
    const lamps = job.lamps.slice(0, LAMPS);
    lamps.forEach((l, i) => {
      this.shared.uLamps.value[i].set(...l.at, l.day);
      this.shared.uLampEnds.value[i].set(...(l.to ?? l.at), l.evening);
      this.shared.uLampFaces.value[i].set(...(l.face ?? [0, 0, 0]));
    });
    this.shared.uLampCount.value = lamps.length;
    this.rounds = job.flats.map(({ light: l }) => [lightOfFlats(l.width / 2, l.height / 2), lightOfFlats(l.width / 2, l.height / 2)]);
    this.keepState(() => {
      for (const t of [...job.bodies.map((b) => b.light), ...job.flats.map((f) => f.light), ...this.rounds.flat()]) {
        this.gl.setRenderTarget(t);
        this.gl.clear(true, false, false);
      }
      if (!lamps.length) return;
      this.collect(1, job.flats.map((f) => f.light), true);
      this.collect(1, this.rounds.map((r) => r[0]), false);
      this.collect(1, this.rounds.map((r) => r[1]), false);
    });
  }

  /** Works out `n` more directions; true once the light is complete. */
  step(n: number): boolean {
    const { job } = this;
    if (!job || this.done) return true;
    this.keepState(() => {
      for (let i = 0; i < n && !this.done; i++) this.look(this.plan[this.at++], job);
    });
    if (this.done) this.drop(true);
    return this.done;
  }

  /**
   * Once a frame: as many more directions as the chip gets done in that time,
   * and none while it is still at the last ones. Given all of them at once a
   * slow one would do nothing else for seconds, and the whole page would wait.
   */
  advance(): boolean {
    const c = this.gl.getContext() as WebGL2RenderingContext;
    const now = performance.now();
    if (this.fence) {
      if (c.clientWaitSync(this.fence, 0, 0) === c.TIMEOUT_EXPIRED) return false;
      c.deleteSync(this.fence);
      this.fence = null;
      const ms = now - this.since;
      // Longer than this and nobody has asked in the meantime.
      if (ms < 250) {
        this.tally.looks += this.share;
        this.tally.ms += ms;
      }
      this.share = shareAfter(this.share, ms);
    }
    if (this.step(this.share)) return true;
    this.fence = c.fenceSync(c.SYNC_GPU_COMMANDS_COMPLETE, 0);
    c.flush();
    this.since = now;
    return false;
  }

  /** What a body needs before it is drawn or lit. */
  private wear(b: Pick<Shade, 'open'>) {
    for (let i = 0; i < WALLS; i++) this.shared.uOpen.value[i] = b.open[i] ?? 1;
  }

  private look(d: Look, job: LightJob) {
    const { eye, shared, gl, solid } = this;
    const c = job.bounds.getCenter(new THREE.Vector3());
    const r = job.bounds.getSize(new THREE.Vector3()).length() / 2;
    eye.left = eye.bottom = -r;
    eye.right = eye.top = r;
    eye.near = 0;
    eye.far = 2 * r;
    eye.position.copy(c).addScaledVector(d.dir, r);
    const steep = Math.abs(d.dir.y) > 0.95;
    eye.up.set(steep ? 1 : 0, steep ? 0 : 1, 0);
    eye.lookAt(c);
    eye.updateMatrixWorld();
    eye.updateProjectionMatrix();
    shared.uDir.value.copy(d.dir);
    // A cross in the plane of the picture, turned a little further each time.
    shared.uAside.value.setFromMatrixColumn(eye.matrixWorld, 0);
    shared.uAloft.value.setFromMatrixColumn(eye.matrixWorld, 1);
    for (const v of [shared.uAside.value, shared.uAloft.value]) v.applyAxisAngle(d.dir, this.at * 0.67).multiplyScalar(shared.uSpread.value);
    shared.uWeight.value = d.weight;
    const lamp = d.kind === 'lamp';
    shared.uLampLooks.value = lamp;
    shared.uBias.value = Math.max(0.01, (1.6 * r) / this.depth.width);
    shared.uShade.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);

    // `bare`: nothing stands in the way of any light but the big lamp's.
    if (lamp || !shared.uBare.value) {
      gl.setRenderTarget(this.depth);
      gl.clear(false, true, false);
      solid.material = this.shade;
      this.stage.children = [solid];
      const block = (b: Shade, boards: boolean) => {
        this.wear(b);
        shared.uBoards.value = boards ? 0 : 1;
        solid.geometry = b.geometry;
        solid.matrixWorld.copy(b.matrix);
        this.shade.uniformsNeedUpdate = true;
        gl.render(this.stage, eye);
      };
      for (const b of job.bodies) block(b, lamp);
      for (const b of job.shades ?? []) block(b, true);
      // Walls hold the big lamp off; for all other light they are what one sees.
      if (lamp) for (const f of job.flats) block(f, true);
    }
    if (!lamp) this.view(d, job);

    const to = d.kind === 'first' ? this.rounds.map((q) => q[1]) : d.kind === 'second' ? this.rounds.map((q) => q[0]) : job.flats.map((f) => f.light);
    this.collect(0, to, lamp || d.kind === 'all');
  }

  /** Draws floors and walls as they shine towards everything on the near side of them. */
  private view(d: Look, job: LightJob) {
    const { gl, sheet, shared } = this;
    const void1 = d.dir.y > 0 ? mood.uSkyDay.value : mood.uTableDay.value;
    const void2 = d.dir.y > 0 ? mood.uSkyDusk.value : mood.uTableDusk.value;
    shared.uVoidDay.value.set(void1.r, void1.g, void1.b);
    shared.uVoidDusk.value.set(void2.r, void2.g, void2.b);
    this.stage.children = [sheet];
    [this.near, this.far].forEach((to, k) => {
      const m = this.seen[k];
      gl.state.buffers.depth.setClear(k ? 0 : 1);
      gl.setRenderTarget(to);
      gl.clear(true, true, false);
      sheet.material = m;
      job.flats.forEach((f, i) => {
        this.wear(f);
        sheet.geometry = f.geometry;
        sheet.matrixWorld.copy(f.matrix);
        // Light so far: nothing but lamps, then once to and fro, then twice.
        const around = this.rounds[i][d.kind === 'second' ? 1 : 0].textures;
        m.uniforms.uAround.value = around[0];
        m.uniforms.uAroundDusk.value = around[1];
        m.uniforms.uDirect.value = f.light.textures[0];
        m.uniformsNeedUpdate = true;
        gl.render(this.stage, this.eye);
      });
    });
    gl.state.buffers.depth.setClear(1);
  }

  private collect(kind: 0 | 1, flats: LightPicture[], bodies: boolean) {
    const { job, gl, dots, sheet, stage } = this;
    if (!job) return;
    const corner = this.corners[kind];
    if (bodies) {
      for (const b of job.bodies) {
        this.wear(b);
        dots.geometry = dotsOf(b.geometry);
        dots.material = corner;
        dots.matrixWorld.copy(b.matrix);
        corner.uniforms.uRows.value = b.light.height;
        corner.uniformsNeedUpdate = true;
        gl.setRenderTarget(b.light);
        stage.children = [dots];
        gl.render(stage, this.flat);
      }
    }
    const patch = this.patches[kind];
    job.flats.forEach((f, i) => {
      sheet.geometry = f.spots;
      sheet.material = patch;
      sheet.matrixWorld.copy(f.matrix);
      this.shared.uBent.value = !!f.bent;
      patch.uniformsNeedUpdate = true;
      gl.setRenderTarget(flats[i]);
      stage.children = [sheet];
      gl.render(stage, this.flat);
    });
  }

  /** Forgets the job at hand. */
  drop(done = false) {
    for (const t of this.rounds.flat()) t.dispose();
    this.rounds = [];
    this.job = null;
    if (done) return;
    this.plan = [];
    this.at = 0;
  }

  /**
   * Fetches the light of some corners without making anybody wait: ask the
   * returned function once a frame until it has them, or `now`, which waits.
   * Four numbers for each corner by day, then as many for the evening.
   */
  read(light: LightPicture, from: number, count: number): (now?: boolean) => [Float32Array, Float32Array] | null {
    const c = this.gl.getContext() as WebGL2RenderingContext;
    const row = Math.floor(from / LIGHT_ROW);
    const rows = Math.floor((from + count - 1) / LIGHT_ROW) - row + 1;
    const size = LIGHT_ROW * rows * 4;
    const all = new Float32Array(size * 2);
    const buffer = c.createBuffer();
    this.keepState(() => {
      this.gl.setRenderTarget(light);
      c.bindBuffer(c.PIXEL_PACK_BUFFER, buffer);
      c.bufferData(c.PIXEL_PACK_BUFFER, all.byteLength, c.STREAM_READ);
      for (const k of [0, 1]) {
        c.readBuffer(c.COLOR_ATTACHMENT0 + k);
        c.readPixels(0, row, LIGHT_ROW, rows, c.RGBA, c.FLOAT, k * size * 4);
      }
      c.readBuffer(c.COLOR_ATTACHMENT0);
      c.bindBuffer(c.PIXEL_PACK_BUFFER, null);
    });
    const sync = c.fenceSync(c.SYNC_GPU_COMMANDS_COMPLETE, 0);
    c.flush();
    return (now = false) => {
      if (!now && sync && c.clientWaitSync(sync, 0, 0) === c.TIMEOUT_EXPIRED) return null;
      if (sync) c.deleteSync(sync);
      c.bindBuffer(c.PIXEL_PACK_BUFFER, buffer);
      c.getBufferSubData(c.PIXEL_PACK_BUFFER, 0, all);
      c.bindBuffer(c.PIXEL_PACK_BUFFER, null);
      c.deleteBuffer(buffer);
      const first = (from - row * LIGHT_ROW) * 4;
      return [all.subarray(first, first + count * 4), all.subarray(size + first, size + first + count * 4)];
    };
  }

  private keepState(work: () => void) {
    const { gl } = this;
    const auto = gl.autoClear;
    const at = gl.getRenderTarget();
    const color = gl.getClearColor(new THREE.Color());
    const alpha = gl.getClearAlpha();
    gl.autoClear = false;
    gl.setClearColor(0x000000, 0);
    work();
    gl.autoClear = auto;
    gl.setClearColor(color, alpha);
    gl.setRenderTarget(at);
  }

  dispose() {
    this.drop();
    if (this.fence) (this.gl.getContext() as WebGL2RenderingContext).deleteSync(this.fence);
    this.fence = null;
    this.depth.depthTexture?.dispose();
    for (const t of [this.depth, this.near, this.far]) t.dispose();
    for (const m of [this.shade, ...this.seen, ...this.corners, ...this.patches]) m.dispose();
  }
}

/** The corners of a shape by themselves, in the order the light is kept in. */
const dotted = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function dotsOf(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let d = dotted.get(g);
  if (!d) {
    d = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) d.setAttribute(name, g.getAttribute(name));
    dotted.set(g, d);
    g.addEventListener('dispose', () => dotted.get(g)?.dispose());
  }
  return d;
}
