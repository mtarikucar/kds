import * as THREE from 'three';

/**
 * Light of the 3D venue. Nothing about it is worked out while the picture
 * runs: once per plan the graphics chip looks at the rooms from some hundred
 * directions and notes, for every corner of the furniture and every spot of
 * the floor, how much sky, sun and lamplight arrives there. Afterwards a frame
 * costs one look at those notes, whatever the device.
 *
 * A note keeps the kinds of light apart (r sky, g sun, b lamps, a light thrown
 * back by the floor), so day can turn into evening without working anything
 * out again.
 */

/** A flat piece of ground whose light is kept as a picture. */
export interface Ground {
  /** Metres in the world: back left corner, size and height. */
  x: number;
  z: number;
  width: number;
  depth: number;
  y: number;
  light: THREE.WebGLRenderTarget;
}

/** Furniture and walls: the light sits at the corners of the shape. */
export interface Body {
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  light: THREE.WebGLRenderTarget;
  /** How far each wall stands, by number; see `MeshBuilder.wall`. */
  open: number[];
  /** The ground that throws light back at it. */
  floor?: Ground;
}

/** A lamp: place and strength; its light falls off with the distance. */
export type Lamp = [x: number, y: number, z: number, power: number];

/** Something that only throws shade: the storey above. */
export type Shade = Pick<Body, 'geometry' | 'matrix' | 'open'>;

export interface LightJob {
  bodies: Body[];
  shades?: Shade[];
  grounds: Ground[];
  lamps: Lamp[];
  /** Everything that throws shade. */
  bounds: THREE.Box3;
}

/** Corners per row of a light picture. */
export const LIGHT_ROW = 512;
/** Height at which walls between the viewer and a room end. */
export const CUT = 0.16;
/** Most walls and pieces of a storey that can move by themselves. */
export const WALLS = 32;
/** From this number on it is no wall but a piece of furniture: it grows out of the floor. */
export const PIECE = 64;

const target = (w: number, h: number, smooth: boolean) => {
  const t = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    magFilter: smooth ? THREE.LinearFilter : THREE.NearestFilter,
    minFilter: smooth ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter,
    generateMipmaps: false,
  });
  return t;
};

export const lightOfBody = (corners: number) => target(LIGHT_ROW, Math.max(1, Math.ceil(corners / LIGHT_ROW)), false);
export const lightOfGround = (width: number, depth: number, perMetre = 64, most = 1024) => {
  const k = Math.min(perMetre, most / Math.max(width, depth));
  return target(Math.max(8, Math.round(width * k)), Math.max(8, Math.round(depth * k)), true);
};

/** Where the main light comes from: from the right, a little towards the viewer, so that shade falls beside things. */
export const SUN = new THREE.Vector3(0.9, 0.86, 0.3).normalize();

/** Walls that stand between the viewer and the room are folded down. */
export const STANDING = /* glsl */ `
  uniform float uOpen[${WALLS}];
  vec3 standing(vec3 p, float wall) {
    if (wall < 0.5) return p;
    bool grows = wall > ${PIECE}.0 - 0.5;
    float up = uOpen[int((grows ? wall - ${PIECE}.0 : wall) + 0.5)];
    if (up < 0.01) return vec3(0.0, -50.0, 0.0);
    return vec3(p.x, grows ? p.y * up : ${CUT} + (p.y - ${CUT}) * up, p.z);
  }
`;

const PIPE = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler2DShadow;
`;

const LAMPS = 48;
const ARRIVING = /* glsl */ `
  uniform mat4 uShade;
  uniform sampler2DShadow uDepth;
  uniform sampler2D uFloor;
  uniform vec4 uFloorAt;
  uniform float uFloorHeight;
  uniform vec3 uDir;
  uniform vec3 uWeight;
  uniform float uBias;
  vec4 arriving(vec3 p, vec3 n) {
    float slope = dot(n, uDir);
    if (slope <= 0.0) return vec4(0.0);
    vec3 s = (uShade * vec4(p + n * uBias + uDir * uBias, 1.0)).xyz;
    float seen = slope * texture(uDepth, s);
    if (uWeight.z == 0.0) return vec4(uWeight.xy * seen, 0.0, 0.0);
    // Looking down: what does the spot of the floor over there throw back?
    vec2 hit = p.xz + uDir.xz * max(0.0, p.y - uFloorHeight) / -uDir.y;
    vec2 uv = (hit - uFloorAt.xy) / uFloorAt.zw;
    vec4 f = textureLod(uFloor, clamp(uv, 0.0, 1.0), 3.0);
    vec2 off = max(abs(uv - 0.5) - 0.5, 0.0) * uFloorAt.zw;
    float there = exp(-dot(off, off) * 0.5);
    // Beyond it lies the bright table of the studio.
    return vec4(0.0, 0.0, 0.0, uWeight.z * seen * mix(1.5, f.r * 0.5 + f.g, there));
  }
`;
const LAMPLIGHT = /* glsl */ `
  uniform vec4 uLamps[${LAMPS}];
  uniform int uLampCount;
  float lamplight(vec3 p, vec3 n) {
    float sum = 0.0;
    for (int i = 0; i < uLampCount; i++) {
      vec3 d = uLamps[i].xyz - p;
      float r2 = dot(d, d) + 1e-4;
      vec3 l = d / sqrt(r2);
      // The shade over the bulb keeps its light down.
      float down = smoothstep(-0.35, 0.6, l.y);
      sum += uLamps[i].w * down * max(0.0, dot(n, l) * 0.8 + 0.2) / (0.4 + r2);
    }
    return sum;
  }
`;

/** Evenly spread points in the unit square. */
const spread = (i: number): [number, number] => [(i * 0.754877666 + 0.5) % 1, (i * 0.569840291 + 0.5) % 1];

interface Look {
  dir: THREE.Vector3;
  sky: number;
  sun: number;
  /** Thrown back by the floor: these looks go down and come last. */
  back: number;
}

function looks(skies: number, suns: number, backs: number): Look[] {
  const list: Look[] = [];
  const dome = (n: number, sign: number) => Array.from({ length: n }, (_, i) => {
    const [u, v] = spread(i);
    // Even steps in height are even areas of the dome.
    const y = 0.02 + 0.98 * u;
    const r = Math.sqrt(1 - y * y);
    return new THREE.Vector3(Math.cos(v * 2 * Math.PI) * r, sign * y, Math.sin(v * 2 * Math.PI) * r);
  });
  let total = 0;
  for (const dir of dome(skies, 1)) {
    // Like a big soft box: brighter overhead and on the side of the sun.
    const sky = 0.7 + 0.4 * dir.y + 0.45 * Math.max(0, dir.dot(SUN));
    total += sky * dir.y;
    list.push({ dir, sky, sun: 0, back: 0 });
  }
  for (const l of list) l.sky /= total;
  const side = new THREE.Vector3(1, 0, 0).cross(SUN).normalize();
  const up = SUN.clone().cross(side);
  for (let i = 0; i < suns; i++) {
    const [u, v] = spread(i + 7);
    const r = Math.sqrt(u) * 0.15;
    const dir = SUN.clone().addScaledVector(side, Math.cos(v * 2 * Math.PI) * r).addScaledVector(up, Math.sin(v * 2 * Math.PI) * r).normalize();
    list.push({ dir, sky: 0, sun: 1 / suns / SUN.y, back: 0 });
  }
  let down = 0;
  const below = dome(backs, -1);
  for (const d of below) down -= d.y;
  for (const dir of below) list.push({ dir, sky: 0, sun: 0, back: 1 / down });
  return list;
}

const glsl = ({ vertexShader, fragmentShader, ...o }: { vertexShader: string; fragmentShader: string } & Partial<THREE.ShaderMaterialParameters>) =>
  new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, ...o, vertexShader: PIPE + vertexShader, fragmentShader: PIPE + fragmentShader });

const ADD: Partial<THREE.ShaderMaterialParameters> = {
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true,
};

/** From how many directions the light is worked out. */
export interface LightCare {
  skies: number;
  suns: number;
  backs: number;
}
export const FINE: LightCare = { skies: 96, suns: 40, backs: 28 };
/** For weak devices. */
export const PLAIN: LightCare = { skies: 48, suns: 18, backs: 12 };
/** For the very first picture; a better one follows. */
export const ROUGH: LightCare = { skies: 16, suns: 5, backs: 5 };

/** Works the light of one plan out, a few directions per frame. */
export class LightMaker {
  private plan: Look[] = [];
  private at = 0;
  private job: LightJob | null = null;
  private depth: THREE.WebGLRenderTarget;
  private eye = new THREE.OrthographicCamera();
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private stage = new THREE.Scene();
  private solid = new THREE.Mesh();
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private dots = new THREE.Points();
  private shared = {
    uShade: { value: new THREE.Matrix4() },
    uDepth: { value: null as THREE.Texture | null },
    uFloor: { value: null as THREE.Texture | null },
    uFloorAt: { value: new THREE.Vector4(0, 0, 1, 1) },
    uFloorHeight: { value: 0 },
    uDir: { value: new THREE.Vector3() },
    uWeight: { value: new THREE.Vector3() },
    uBias: { value: 0.02 },
    uLamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) },
    uLampCount: { value: 0 },
    uOpen: { value: new Array<number>(WALLS).fill(1) },
    /** 1 when looked at from below: floors are not in the way then. */
    uBelow: { value: 0 },
  };
  private shade = glsl({
    uniforms: this.shared,
    side: THREE.DoubleSide,
    colorWrite: false,
    vertexShader: `${STANDING}
      in vec3 position; in vec4 aux; uniform mat4 projectionMatrix, viewMatrix, modelMatrix; uniform float uBelow;
      void main() {
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(standing(position, aux.y), 1.0);
        if (uBelow > 0.5 && aux.w > 254.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      }`,
    fragmentShader: 'out vec4 c; void main() { c = vec4(1.0); }',
  });
  private corners = [false, true].map((lamps) => glsl({
    uniforms: { ...this.shared, uRows: { value: 1 } },
    ...ADD,
    vertexShader: `${STANDING}${lamps ? LAMPLIGHT : ARRIVING}
      in vec3 position; in vec3 normal; in vec4 aux; uniform mat4 modelMatrix; uniform float uRows; flat out vec4 vSum;
      void main() {
        vec3 p = (modelMatrix * vec4(standing(position, aux.y), 1.0)).xyz;
        vec3 n = normalize(mat3(modelMatrix) * normal);
        vSum = ${lamps ? 'vec4(0.0, 0.0, lamplight(p, n), 0.0)' : 'arriving(p, n)'};
        vec2 at = vec2(gl_VertexID % ${LIGHT_ROW}, gl_VertexID / ${LIGHT_ROW}) + 0.5;
        gl_Position = vec4(at / vec2(${LIGHT_ROW}.0, uRows) * 2.0 - 1.0, 0.0, 1.0);
        gl_PointSize = 1.0;
      }`,
    fragmentShader: 'flat in vec4 vSum; out vec4 c; void main() { c = vSum; }',
  }));
  private spots = [false, true].map((lamps) => glsl({
    uniforms: { ...this.shared, uRect: { value: new THREE.Vector4() }, uHeight: { value: 0 } },
    ...ADD,
    vertexShader: 'in vec3 position; out vec2 vAt; void main() { vAt = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `${lamps ? LAMPLIGHT : ARRIVING}
      in vec2 vAt; out vec4 c; uniform vec4 uRect; uniform float uHeight;
      void main() {
        vec3 p = vec3(uRect.x + vAt.x * uRect.z, uHeight, uRect.y + vAt.y * uRect.w);
        c = ${lamps ? 'vec4(0.0, 0.0, lamplight(p, vec3(0.0, 1.0, 0.0)), 0.0)' : 'arriving(p, vec3(0.0, 1.0, 0.0))'};
      }`,
  }));

  /** `size`: side of the depth picture. */
  constructor(private gl: THREE.WebGLRenderer, size = 1536) {
    this.depth = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType) });
    const d = this.depth.depthTexture!;
    d.compareFunction = THREE.LessEqualCompare;
    d.magFilter = d.minFilter = THREE.LinearFilter;
    this.shared.uDepth.value = d;
    this.stage.matrixWorldAutoUpdate = false;
    for (const o of [this.solid, this.quad, this.dots]) o.matrixAutoUpdate = o.frustumCulled = false;
  }

  get done() {
    return this.at >= this.plan.length;
  }

  /** 0 to 1: how much of the work is behind. */
  get progress() {
    return this.plan.length ? this.at / this.plan.length : 1;
  }

  begin(job: LightJob, care: LightCare = FINE) {
    this.job = job;
    this.plan = looks(care.skies, care.suns, care.backs);
    this.at = 0;
    const lamps = job.lamps.slice(0, LAMPS);
    lamps.forEach((l, i) => this.shared.uLamps.value[i].set(...l));
    this.shared.uLampCount.value = lamps.length;
    this.keepState(() => {
      for (const t of [...job.bodies, ...job.grounds]) {
        this.gl.setRenderTarget(t.light);
        this.gl.clear(true, false, false);
      }
      if (lamps.length) this.collect(1);
    });
  }

  /** Works out `n` more directions; true once the light is complete. */
  step(n: number): boolean {
    const { job } = this;
    if (!job || this.done) return true;
    this.keepState(() => {
      for (let i = 0; i < n && !this.done; i++) {
        const next = this.plan[this.at];
        if (next.back && !this.plan[this.at - 1]?.back) this.blurGrounds(job);
        this.look(next, job);
        this.at++;
      }
      if (this.done) this.blurGrounds(job);
    });
    if (this.done) this.job = null;
    return this.done;
  }

  /** Smaller copies of the floor's light, for what is thrown back and for people. */
  private blurGrounds(job: LightJob) {
    for (const g of job.grounds) {
      const { texture } = g.light;
      texture.generateMipmaps = true;
      // three.js makes the copies when a target is left.
      this.gl.setRenderTarget(g.light);
      this.quad.material = this.nothing;
      this.stage.children = [this.quad];
      this.gl.render(this.stage, this.flat);
      texture.generateMipmaps = false;
    }
  }
  /** What a body needs before it is drawn or lit. */
  private wear(b: Shade & Partial<Body>) {
    const { uOpen, uFloor, uFloorAt, uFloorHeight } = this.shared;
    for (let i = 0; i < WALLS; i++) uOpen.value[i] = b.open[i] ?? 1;
    if (!b.floor) return;
    uFloor.value = b.floor.light.texture;
    uFloorAt.value.set(b.floor.x, b.floor.z, b.floor.width, b.floor.depth);
    uFloorHeight.value = b.floor.y;
  }
  private nothing = glsl({ ...ADD, uniforms: {}, vertexShader: 'void main() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }', fragmentShader: 'out vec4 c; void main() { c = vec4(0.0); }' });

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
    shared.uWeight.value.set(d.sky, d.sun, d.back);
    shared.uBias.value = Math.max(0.01, (2.2 * r) / this.depth.width);
    shared.uShade.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);

    gl.setRenderTarget(this.depth);
    gl.clear(false, true, false);
    solid.material = this.shade;
    shared.uBelow.value = d.back ? 1 : 0;
    this.stage.children = [solid];
    for (const b of [...job.bodies, ...(job.shades ?? [])]) {
      this.wear(b);
      solid.geometry = b.geometry;
      solid.matrixWorld.copy(b.matrix);
      this.shade.uniformsNeedUpdate = true;
      gl.render(this.stage, eye);
    }
    this.collect(0, !!d.back);
  }

  private collect(kind: 0 | 1, bodiesOnly = false) {
    const { job, gl, dots, quad, stage } = this;
    if (!job) return;
    const corner = this.corners[kind];
    for (const b of job.bodies) {
      if (bodiesOnly && !b.floor) continue;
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
    if (bodiesOnly) return;
    const spot = this.spots[kind];
    for (const g of job.grounds) {
      quad.material = spot;
      (spot.uniforms.uRect.value as THREE.Vector4).set(g.x, g.z, g.width, g.depth);
      spot.uniforms.uHeight.value = g.y;
      spot.uniformsNeedUpdate = true;
      gl.setRenderTarget(g.light);
      stage.children = [quad];
      gl.render(stage, this.flat);
    }
  }

  /** Forgets the job at hand. */
  drop() {
    this.job = null;
    this.plan = [];
    this.at = 0;
  }

  /**
   * Fetches the light of some corners without making anybody wait: ask the
   * returned function once a frame until it has them.
   */
  read(light: THREE.WebGLRenderTarget, from: number, count: number): () => Float32Array | null {
    const c = this.gl.getContext() as WebGL2RenderingContext;
    const row = Math.floor(from / LIGHT_ROW);
    const rows = Math.floor((from + count - 1) / LIGHT_ROW) - row + 1;
    const all = new Float32Array(LIGHT_ROW * rows * 4);
    const buffer = c.createBuffer();
    this.keepState(() => {
      this.gl.setRenderTarget(light);
      c.bindBuffer(c.PIXEL_PACK_BUFFER, buffer);
      c.bufferData(c.PIXEL_PACK_BUFFER, all.byteLength, c.STREAM_READ);
      c.readPixels(0, row, LIGHT_ROW, rows, c.RGBA, c.FLOAT, 0);
      c.bindBuffer(c.PIXEL_PACK_BUFFER, null);
    });
    const sync = c.fenceSync(c.SYNC_GPU_COMMANDS_COMPLETE, 0);
    c.flush();
    return () => {
      if (sync && c.clientWaitSync(sync, 0, 0) === c.TIMEOUT_EXPIRED) return null;
      if (sync) c.deleteSync(sync);
      c.bindBuffer(c.PIXEL_PACK_BUFFER, buffer);
      c.getBufferSubData(c.PIXEL_PACK_BUFFER, 0, all);
      c.bindBuffer(c.PIXEL_PACK_BUFFER, null);
      c.deleteBuffer(buffer);
      const first = (from - row * LIGHT_ROW) * 4;
      return all.subarray(first, first + count * 4);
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
    this.job = null;
    this.depth.depthTexture?.dispose();
    this.depth.dispose();
    for (const m of [this.shade, this.nothing, ...this.corners, ...this.spots]) m.dispose();
    this.quad.geometry.dispose();
  }
}

/** The corners of a shape by themselves, in the order the light is kept in. */
const dotted = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function dotsOf(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let d = dotted.get(g);
  if (!d) {
    d = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'aux']) d.setAttribute(name, g.getAttribute(name));
    dotted.set(g, d);
    g.addEventListener('dispose', () => dotted.get(g)?.dispose());
  }
  return d;
}
