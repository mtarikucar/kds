import * as THREE from 'three';
import { heightOf, type Frame, type Label } from '../labels';
import { STANDING } from './light';
import { mood } from './mood';
import type { Vec3 } from './mesh';
import { riseApart, shrinkToFit, stepAside, type Cover, type Spot } from './spread';

/**
 * What is drawn over the finished picture: status light round the tables,
 * numbers and calls, steam, halos, soft spots of shade. One draw call each,
 * however many there are.
 */

const glsl = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, o: Partial<THREE.ShaderMaterialParameters> = {}) =>
  new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: `precision highp float;\nuniform mat4 projectionMatrix, viewMatrix, modelMatrix;\n${vertexShader}`,
    fragmentShader: `precision highp float;\nout vec4 color;\n${fragmentShader}`,
    ...o,
  });

/** Many copies of one flat square, each with numbers of its own. */
class Flock {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  private size = 0;

  constructor(material: THREE.RawShaderMaterial, private fields: Record<string, number>, order: number, corners: number[] = [-1, -1, 1, -1, 1, 1, -1, 1]) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere();
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }

  /** Room for `n`; `write` gets the arrays by name. */
  fill(n: number, write: (arrays: Record<string, Float32Array>) => void) {
    const g = this.mesh.geometry;
    if (n > this.size) {
      this.size = Math.max(n, this.size * 2, 8);
      // three.js never draws more copies than it first saw room for, until it starts afresh.
      g.dispose();
      for (const [name, k] of Object.entries(this.fields)) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(this.size * k), k));
    }
    g.instanceCount = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    const arrays: Record<string, Float32Array> = {};
    for (const name of Object.keys(this.fields)) {
      arrays[name] = g.getAttribute(name).array as Float32Array;
      g.getAttribute(name).needsUpdate = true;
    }
    write(arrays);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Colours go to the screen as they are written. */
const plain = (hex: string): Vec3 => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export interface Ring {
  at: Vec3;
  angle: number;
  /** Half its size, and how round the corners are. */
  width: number;
  depth: number;
  corner: number;
  tint: string;
  /** 0 a hint … 1 look here. */
  strong: number;
  calls: boolean;
  /** The room it lies in: left, back, right, front. No light falls beyond its edge. */
  room: [number, number, number, number];
}

/** Light on the floor around a table somebody has picked, or that is calling. */
export class Rings {
  private flock = new Flock(glsl(
    `in vec2 position; in vec4 iAt; in vec4 iForm; in vec4 iTone; in vec4 iRoom; out vec2 vAt; out vec4 vForm; out vec4 vTone; out vec4 vRoom;
    void main() {
      vAt = position * (iForm.xy + 1.1); vForm = iForm; vTone = iTone;
      float c = cos(iAt.w); float s = sin(iAt.w);
      vec2 p = iAt.xz + vec2(vAt.x * c - vAt.y * s, vAt.x * s + vAt.y * c);
      vRoom = vec4(p - iRoom.xy, iRoom.zw - p);
      gl_Position = projectionMatrix * viewMatrix * vec4(p.x, iAt.y + 0.02, p.y, 1.0);
    }`,
    `uniform float uTime; in vec2 vAt; in vec4 vForm; in vec4 vTone; in vec4 vRoom;
    void main() {
      vec2 q = abs(vAt) - vForm.xy + vForm.z;
      float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - vForm.z;
      float w = fwidth(d);
      float line = 1.0 - smoothstep(0.022, 0.022 + max(w, 0.01), abs(d + 0.022));
      float body = 1.0 - smoothstep(-w, w, d);
      float halo = exp(-max(d, 0.0) * 6.0) * (1.0 - body);
      float p = fract(uTime * 0.7);
      float wave = vTone.a * (1.0 - smoothstep(0.02, 0.06 + w, abs(d - p * 0.95))) * (1.0 - p);
      float a = max(max(line * 0.9, body * 0.13) * vForm.w, max(halo * 0.22 * vForm.w, wave * 0.8));
      float inside = smoothstep(0.0, 0.1, min(min(vRoom.x, vRoom.y), min(vRoom.z, vRoom.w)));
      color = vec4(vTone.rgb, a * inside);
    }`,
    { uTime: mood.uTime }, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 },
  ), { iAt: 4, iForm: 4, iTone: 4, iRoom: 4 }, 1);
  readonly mesh = this.flock.mesh;

  set(rings: Ring[]) {
    this.flock.fill(rings.length, ({ iAt, iForm, iTone, iRoom }) => rings.forEach((r, i) => {
      iAt.set([...r.at, r.angle], i * 4);
      iForm.set([r.width, r.depth, r.corner, r.strong], i * 4);
      iTone.set([...plain(r.tint), r.calls ? 1 : 0], i * 4);
      iRoom.set(r.room, i * 4);
    }));
  }

  dispose() {
    this.flock.dispose();
  }
}

/** When a label is there: always, only with room for words, or only without. */
export type LabelKind = 'always' | 'words' | 'short';
export interface Written {
  /** Same key, same drawing. */
  key: string;
  draw: () => Label;
  at: Vec3;
  kind: LabelKind;
  /** The table it belongs to. */
  table?: string;
  /** It hops up and down until somebody comes. */
  calls?: boolean;
  /** Where the label is in its picture; without it, the picture is all label. */
  frame?: Frame;
  /** Height on the screen it tries to keep, and its limits in metres. */
  pixels: number;
  least: number;
  most: number;
}

const WIDTH = 2048;
const GAP = 6;

/** Everything written over the venue: one picture with all labels, one draw call. */
export class Labels {
  private canvas = document.createElement('canvas');
  private texture = new THREE.CanvasTexture(this.canvas);
  private drawn = new Map<string, Label>();
  private places = new Map<string, [x: number, y: number, w: number, h: number]>();
  /** As they are drawn, the nearest last. */
  private list: Written[] = [];
  /** How far each has moved to the right and up at the moment, and where one sees them: from the middle of the view, the nearest first. */
  private moves = new Map<string, [x: number, up: number]>();
  private spots: (Spot & { table: string })[] = [];
  /** From far away the numbers of a large venue are smaller, so that they stand side by side: now, and where that is going. */
  private crowd = { now: 1, to: 1 };
  private flock = new Flock(glsl(
    `in vec2 position; in vec4 iAt; in vec4 iRect; in vec4 iSize; in vec2 iMove; uniform float uPixel, uTime, uFar, uCrowd, uShown; out vec2 vUv;
    void main() {
      vec4 c = viewMatrix * vec4(iAt.xyz, 1.0);
      float px = -c.z * uPixel;
      float h = clamp(iSize.x * px, iSize.y, iSize.z) * uShown;
      float kind = mod(iAt.w, 4.0);
      if (kind > 0.5 && (kind > 1.5) != (uFar > 0.5)) h = 0.0;
      if (iAt.w > 3.5) c.y += abs(sin(uTime * 3.0)) * h * 0.13;
      else if (kind > 1.5) h *= uCrowd;
      c.xy += vec2(position.x * iSize.w * h, position.y * h) + iMove * px;
      vUv = mix(iRect.xy, iRect.zw, vec2(position.x + 0.5, 1.0 - position.y));
      gl_Position = projectionMatrix * c;
      // Hidden by the storey above, but not by a lamp right in front of it. Nothing hides who calls.
      vec4 near = projectionMatrix * vec4(c.xy, c.z + 1.6, 1.0);
      gl_Position.z = (iAt.w > 3.5 ? -1.0 : near.z / near.w) * gl_Position.w;
    }`,
    'uniform sampler2D uMap; in vec2 vUv; void main() { color = texture(uMap, vUv); }',
    { uMap: { value: this.texture }, uPixel: { value: 1e-3 }, uTime: mood.uTime, uFar: { value: 0 }, uCrowd: { value: 1 }, uShown: { value: 1 } },
    { depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
  ), { iAt: 4, iRect: 4, iSize: 4, iMove: 2 }, 10, [-0.5, 0, 0.5, 0, 0.5, 1, -0.5, 1]);
  readonly mesh = this.flock.mesh;

  constructor() {
    const t = this.texture;
    t.colorSpace = THREE.NoColorSpace;
    t.premultiplyAlpha = true;
    t.flipY = false;
    t.anisotropy = 4;
    this.canvas.width = this.canvas.height = 4;
  }

  /** How big they are, 0: not there … 1. */
  set shown(k: number) {
    this.mesh.material.uniforms.uShown.value = k;
  }

  /** `behind`: storeys that hang above hide the labels under them. */
  set(list: Written[], behind: boolean) {
    this.mesh.material.depthTest = behind;
    const fresh = list.some((l) => !this.places.has(l.key));
    if (fresh) this.pack(list);
    const { width: W, height: H } = this.canvas;
    const kinds: Record<LabelKind, number> = { always: 0, words: 1, short: 2 };
    // Who calls is in front.
    this.list = [...list].sort((a, b) => (a.calls ? 1 : 0) - (b.calls ? 1 : 0));
    this.flock.fill(this.list.length, ({ iAt, iRect, iSize, iMove }) => this.list.forEach((l, i) => {
      const [x, y, w, h] = this.places.get(l.key)!;
      iAt.set([...l.at, kinds[l.kind] + (l.calls ? 4 : 0)], i * 4);
      iRect.set([x / W, y / H, (x + w) / W, (y + h) / H], i * 4);
      const all = l.frame ? heightOf(l.frame) / l.frame.tall : 1;
      iSize.set([l.pixels * all, l.least * all, l.most * all, w / h], i * 4);
      iMove.set(this.moves.get(l.kind + l.table) ?? [0, 0], i * 2);
    }));
  }

  /**
   * Labels that would hide behind a nearer one rise until they can be read,
   * those a panel lies over (`covers`) step aside. True while one of them is
   * still on its way.
   */
  spread(camera: THREE.Camera, dt: number, covers: Cover[]): boolean {
    const { uPixel, uFar, uCrowd } = this.mesh.material.uniforms;
    const m = camera.matrixWorldInverse.elements;
    const seen: { i: number; name: string }[] = [];
    this.spots = [];
    const pins: (Spot & { ground: number })[] = [];
    for (let i = this.list.length - 1; i >= 0; i--) {
      const { table, kind, key, calls, frame, at: [x, y, z], pixels, least, most } = this.list[i];
      if (!table || !frame || kind === (uFar.value ? 'words' : 'short')) continue;
      const px = -(m[2] * x + m[6] * y + m[10] * z + m[14]) * uPixel.value;
      const h = Math.min(most, Math.max(least, pixels * px)) / px / frame.tall;
      const [, , w, tall] = this.places.get(key)!;
      const middle = (m[0] * x + m[4] * y + m[8] * z + m[12]) / px;
      const half = ((w / tall) * heightOf(frame) * 0.5 - frame.side) * h;
      const ground = -(m[1] * x + m[5] * y + m[9] * z + m[13]) / px;
      const name = kind + table;
      seen.push({ i, name });
      const spot = { table, left: middle - half, right: middle + half, top: ground - (frame.tall + frame.below) * h, foot: ground - frame.below * h, up: !!this.moves.get(name)?.[1], ground };
      this.spots.push(spot);
      if (kind === 'short' && !calls) pins.push(spot);
    }
    let moving = false;
    if (pins.length) {
      const { crowd } = this;
      const fit = shrinkToFit(pins);
      // A little more or less room is no reason to change.
      if (dt === Infinity || Math.abs(fit - crowd.to) > 0.05) crowd.to = fit;
      const rest = crowd.to - crowd.now;
      crowd.now = Math.abs(rest) < 0.005 ? crowd.to : crowd.to - rest * Math.exp(-7 * dt);
      moving = crowd.now !== crowd.to;
      uCrowd.value = crowd.now;
      for (const p of pins) {
        const middle = (p.left + p.right) / 2;
        p.left = middle + (p.left - middle) * crowd.now;
        p.right = middle + (p.right - middle) * crowd.now;
        p.top = p.ground + (p.top - p.ground) * crowd.now;
        p.foot = p.ground + (p.foot - p.ground) * crowd.now;
        // They are to be found over their tables: rather a little hidden than far up in the air.
        p.most = 1;
      }
    }
    const sides = this.spots.map((s) => stepAside(s, covers));
    sides.forEach((x, k) => {
      this.spots[k].left += x;
      this.spots[k].right += x;
    });
    const move = this.mesh.geometry.getAttribute('iMove') as THREE.InstancedBufferAttribute | undefined;
    const moves = new Map<string, [number, number]>();
    riseApart(this.spots).forEach((up, k) => {
      const { i, name } = seen[k];
      const to = [sides[k], up];
      const was = this.moves.get(name) ?? to;
      const now = to.map((goal, j) => (Math.abs(goal - was[j]) < 0.4 ? goal : goal - (goal - was[j]) * Math.exp(-9 * dt))) as [number, number];
      if (now[0] !== to[0] || now[1] !== up) moving = true;
      if (now[0] || now[1]) moves.set(name, now);
      const spot = this.spots[k];
      spot.left += now[0] - sides[k];
      spot.right += now[0] - sides[k];
      spot.top -= now[1];
      spot.foot -= now[1];
      if (move && (move.array[i * 2] !== now[0] || move.array[i * 2 + 1] !== now[1])) {
        move.array.set(now, i * 2);
        move.needsUpdate = true;
      }
    });
    this.moves = moves;
    return moving;
  }

  /** Whose label is at this point, in pixels from the middle of the view? */
  tableAt(x: number, y: number): string | null {
    const near = 5;
    return this.spots.find((s) => x > s.left - near && x < s.right + near && y > s.top - near && y < s.foot + near)?.table ?? null;
  }

  private pack(list: Written[]) {
    const keys = new Map(list.map((l) => [l.key, l]));
    for (const key of [...this.drawn.keys()]) if (!keys.has(key)) this.drawn.delete(key);
    for (const [key, l] of keys) if (!this.drawn.has(key)) this.drawn.set(key, l.draw());
    const items = [...this.drawn].sort(([, a], [, b]) => b.height - a.height);
    const lay = (scale: number) => {
      const places = new Map<string, [number, number, number, number]>();
      let [x, y, row] = [0, 0, 0];
      for (const [key, c] of items) {
        const [w, h] = [Math.ceil(c.width * scale), Math.ceil(c.height * scale)];
        if (x + w > WIDTH) {
          y += row + GAP;
          x = row = 0;
        }
        places.set(key, [x, y, w, h]);
        x += w + GAP;
        row = Math.max(row, h);
      }
      return { places, height: y + row };
    };
    let plan = lay(1);
    // Hundreds of tables: smaller, but all of them.
    for (let scale = 0.75; plan.height > WIDTH && scale > 0.2; scale -= 0.25) plan = lay(scale);
    const height = Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, plan.height))));
    const { canvas } = this;
    if (canvas.width !== WIDTH || canvas.height !== height) {
      // A texture keeps the size it was made with.
      this.texture.dispose();
      canvas.width = WIDTH;
      canvas.height = height;
    }
    const g = canvas.getContext('2d')!;
    g.clearRect(0, 0, WIDTH, height);
    this.places = plan.places;
    for (const [key, [x, y, w, h]] of plan.places) g.drawImage(this.drawn.get(key)!, x, y, w, h);
    this.texture.needsUpdate = true;
  }

  /** The typeface has arrived: draw everything once more. */
  redraw(list: Written[], behind: boolean) {
    this.drawn.clear();
    this.places.clear();
    this.set(list, behind);
  }

  /** `pixel`: metres one pixel covers at a distance of one metre. */
  look(pixel: number, far: boolean) {
    this.mesh.material.uniforms.uPixel.value = pixel;
    this.mesh.material.uniforms.uFar.value = far ? 1 : 0;
  }

  dispose() {
    this.flock.dispose();
    this.texture.dispose();
  }
}

/** Steam over pots, halos round lamps. */
export class Glows {
  private evening = { value: 0 };
  private flock = new Flock(glsl(
    `in vec2 position; in vec4 iAt; in vec2 iKind; uniform float uTime, uEvening; out vec2 vAt; out vec4 vTone;
    void main() {
      vAt = position;
      vec3 p = iAt.xyz;
      float size = iKind.y;
      if (iKind.x < 0.5) {
        float life = fract(uTime * 0.2 + iAt.w);
        p += vec3(sin(uTime * 0.9 + iAt.w * 20.0) * 0.06 * life, life * 0.62, cos(uTime * 0.7 + iAt.w * 14.0) * 0.04 * life);
        size *= 0.35 + 0.9 * life;
        float a = 0.30 * sin(life * 3.1416);
        vTone = vec4(vec3(1.0, 0.985, 0.96) * a, a);
      } else vTone = vec4(vec3(1.0, 0.76, 0.5) * 0.42 * uEvening, 0.0);
      vec4 c = viewMatrix * vec4(p, 1.0);
      c.xy += position * size;
      gl_Position = iKind.x > 0.5 && uEvening < 0.02 ? vec4(2.0) : projectionMatrix * c;
    }`,
    'in vec2 vAt; in vec4 vTone; void main() { float r = max(0.0, 1.0 - length(vAt)); color = vTone * r * r; }',
    { uTime: mood.uTime, uEvening: this.evening },
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
  ), { iAt: 4, iKind: 2 }, 5);
  readonly mesh = this.flock.mesh;

  /** Of a lamp: where it is and how far its halo reaches, metres. */
  set(steam: Vec3[], lamps: [...Vec3, number][]) {
    const PUFFS = 5;
    this.flock.fill(steam.length * PUFFS + lamps.length, ({ iAt, iKind }) => {
      steam.forEach((s, i) => {
        for (let k = 0; k < PUFFS; k++) {
          iAt.set([...s, k / PUFFS + i * 0.137], (i * PUFFS + k) * 4);
          iKind.set([0, 0.2], (i * PUFFS + k) * 2);
        }
      });
      lamps.forEach(([x, y, z, reach], i) => {
        iAt.set([x, y, z, 0], (steam.length * PUFFS + i) * 4);
        iKind.set([1, reach], (steam.length * PUFFS + i) * 2);
      });
    });
  }

  light(evening: number) {
    this.evening.value = evening;
  }

  dispose() {
    this.flock.dispose();
  }
}

/** Soft patches of shade under small things that come and go: whatever stays has its shade in the light of the room. */
export class Patches {
  private flock: Flock;
  readonly mesh: THREE.Mesh;

  /** `soft`: metres over which the edge fades. */
  constructor(soft: number, strength: number, order: number) {
    this.flock = new Flock(glsl(
      `in vec2 position; in vec4 iAt; in vec2 iHalf; uniform float uSoft; out vec2 vAt; out vec3 vForm;
      void main() {
        vAt = position * (iHalf + uSoft); vForm = vec3(iHalf, iAt.w);
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(iAt.x + vAt.x, iAt.y, iAt.z + vAt.y, 1.0);
      }`,
      `in vec2 vAt; in vec3 vForm; uniform float uSoft, uStrength;
      void main() {
        vec2 q = abs(vAt) - vForm.xy + uSoft * 0.6;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uSoft * 0.6;
        float k = clamp(0.5 - d / uSoft * 0.5, 0.0, 1.0);
        color = vec4(0.17, 0.12, 0.1, k * k * (3.0 - 2.0 * k) * uStrength * vForm.z);
      }`,
      { uSoft: { value: soft }, uStrength: { value: strength } },
      { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
    ), { iAt: 4, iHalf: 2 }, order);
    this.mesh = this.flock.mesh;
  }

  set(list: { at: Vec3; width: number; depth: number; strong: number }[]) {
    this.flock.fill(list.length, ({ iAt, iHalf }) => list.forEach((p, i) => {
      iAt.set([...p.at, p.strong], i * 4);
      iHalf.set([p.width, p.depth], i * 2);
    }));
  }

  dispose() {
    this.flock.dispose();
  }
}

/** The restaurant's name on a wall, by day and with its lights on; it sinks along with the wall. `open` belongs to the storey. */
export function lettering(day: Label, evening: Label, middle: Vec3, along: Vec3, height: number, wall: number, open: { value: number[] }): THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial> {
  const textures = [day, evening].map((picture) => {
    const t = new THREE.CanvasTexture(picture);
    t.colorSpace = THREE.NoColorSpace;
    t.premultiplyAlpha = true;
    t.anisotropy = 8;
    return t;
  });
  const half = (height * day.width) / day.height / 2;
  const g = new THREE.BufferGeometry();
  const corner = (k: number, up: number) => [middle[0] + along[0] * half * k, middle[1] + (up * height) / 2, middle[2] + along[2] * half * k];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].flat()), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const m = glsl(
    `${STANDING} in vec3 position; in vec2 uv; uniform float uWall; out vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(standing(position, uWall), 1.0); }`,
    'uniform sampler2D uDay, uEvening; uniform float uDusk; in vec2 vUv; void main() { color = mix(texture(uDay, vUv), texture(uEvening, vUv), uDusk); }',
    { uDay: { value: textures[0] }, uEvening: { value: textures[1] }, uDusk: mood.uDusk, uWall: { value: wall }, uOpen: open },
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
  );
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.addEventListener('removed', () => {
    for (const t of textures) t.dispose();
    g.dispose();
    m.dispose();
  });
  return mesh;
}
