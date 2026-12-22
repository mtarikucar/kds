import * as THREE from 'three';
import { LIGHT_ROW, STANDING, SUN, WALLS } from './light';
import { SURFACE, rootTint, type Surface } from './mesh';

/**
 * The look of the 3D venue: one small shader for everything that stands still
 * and one for floors. The light was worked out before (`light.ts`), so a pixel
 * costs one look at the surface picture and a handful of sums.
 */

/** Shared by all materials; the scene moves them from day to evening. */
export const mood = {
  uSky: { value: new THREE.Color() },
  uSun: { value: new THREE.Color() },
  uLamp: { value: new THREE.Color() },
  uBack: { value: new THREE.Color() },
  /** The sky behind a window pane. */
  uPane: { value: new THREE.Color() },
  /** Lamp shades. */
  uShine: { value: new THREE.Color() },
  /** 0 daylight … 1 lamps on. */
  uDusk: { value: 0 },
  /** Each venue has its own; see `loadSurfaces`. */
  uSurfaces: { value: null as THREE.DataArrayTexture | null },
  uToSun: { value: SUN },
  /** Seconds, for leaves in the wind. */
  uTime: { value: 0 },
};

const DAY = { sky: '#fbf8f4', sun: '#fff3e2', lamp: '#ffb870', back: '#ffe6cc', pane: '#ffffff', shine: '#fff9ee' };
const NIGHT = { sky: '#8f96d6', sun: '#8c97e0', lamp: '#ffb066', back: '#ffb27a', pane: '#5a6aa8', shine: '#ffdca4' };
const mix = (out: THREE.Color, a: string, b: string, k: number, from: number, to: number) =>
  out.set(a).multiplyScalar(from).lerp(tmp.set(b).multiplyScalar(to), k);
const tmp = new THREE.Color();

let now = -1;
/** `evening`: 0 daylight … 1 lamps on. */
export function setMood(evening: number) {
  if (evening === now) return;
  now = evening;
  mix(mood.uSky.value, DAY.sky, NIGHT.sky, evening, 0.56, 0.2);
  mix(mood.uSun.value, DAY.sun, NIGHT.sun, evening, 0.7, 0.05);
  mix(mood.uLamp.value, DAY.lamp, NIGHT.lamp, evening, 0.04, 1.4);
  mix(mood.uBack.value, DAY.back, NIGHT.back, evening, 0.3, 0.12);
  mix(mood.uPane.value, DAY.pane, NIGHT.pane, evening, 1.15, 0.5);
  mix(mood.uShine.value, DAY.shine, NIGHT.shine, evening, 1.05, 1.5);
  mood.uDusk.value = evening;
}
setMood(0);

export const TONES = /* glsl */ `
  // Corners of a bright room are brighter than the open sky alone makes them:
  // light goes to and fro between the walls and takes their colour along.
  // Nothing indoors is ever quite dark.
  vec3 toAndFro(float open, vec3 albedo) {
    open = 0.07 + 0.93 * open;
    vec3 a = 2.0404 * albedo - 0.3324;
    vec3 b = -4.7951 * albedo + 0.6417;
    vec3 c = 2.7552 * albedo + 0.6903;
    return mix(vec3(open), max(vec3(open), ((open * a + b) * open + c) * open), 0.35);
  }
  vec3 shown(vec3 c) {
    // A soft shoulder keeps white walls from burning out.
    c = c * (1.0 + c * 0.12) / (1.0 + c * 0.22);
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
`;

const MOOD = /* glsl */ `
  uniform vec3 uSky, uSun, uLamp, uBack, uToSun;
  uniform mediump sampler2DArray uSurfaces;
`;

/** Light as it was worked out, and what it was before: one fades into the other. */
export type Lit = {
  uLight: { value: THREE.Texture | null };
  uBefore: { value: THREE.Texture | null };
  /** 1: only the new one. */
  uFade: { value: number };
};
const lit = (light: THREE.Texture | null): Lit => ({ uLight: { value: light }, uBefore: { value: light }, uFade: { value: 1 } });

export interface BodyMaterial extends THREE.RawShaderMaterial {
  uniforms: typeof mood & Lit & { uOpen: { value: number[] } };
}

export function bodyMaterial(light: THREE.Texture | null = null): BodyMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...mood, ...lit(light), uOpen: { value: new Array<number>(WALLS).fill(1) } },
    vertexShader: /* glsl */ `
      precision highp float; precision highp int; precision highp sampler2D;
      ${STANDING}
      in vec3 position; in vec3 normal; in vec4 tint; in vec4 aux; in vec2 uv;
      uniform mat4 viewMatrix, projectionMatrix, modelMatrix;
      uniform vec3 cameraPosition;
      uniform sampler2D uLight, uBefore; uniform float uFade, uTime, uDusk;
      uniform vec3 uPane, uShine;
      out vec4 vLight; out vec3 vTint; out vec3 vUv; out vec3 vNormal; out vec3 vEye; flat out float vGloss; flat out vec4 vGlow;
      void main() {
        vec3 p = (modelMatrix * vec4(standing(position, aux.y), 1.0)).xyz;
        if (aux.w > 0.5 && aux.w < 254.5) {
          float k = aux.w * 0.00007;
          float gust = uTime * 1.2 + p.x * 0.8 + p.z * 0.6;
          p.x += k * (sin(gust) + 0.5 * sin(gust * 2.7 + p.y * 5.0 + p.z * 9.0));
          p.y += k * 0.5 * sin(gust * 2.1 + p.x * 11.0);
          p.z += k * cos(gust * 0.8 + p.x * 3.0);
        }
        ivec2 at = ivec2(gl_VertexID % ${LIGHT_ROW}, gl_VertexID / ${LIGHT_ROW});
        vLight = texelFetch(uLight, at, 0);
        if (uFade < 1.0) vLight = mix(texelFetch(uBefore, at, 0), vLight, uFade);
        vTint = tint.rgb * tint.rgb;
        vUv = vec3(uv, aux.x);
        vGloss = tint.a;
        float kind = floor(aux.z / 64.0);
        float glow = (aux.z - kind * 64.0) / 63.0;
        vGlow = kind < 0.5 ? vec4(vTint * uShine, max(glow, step(0.01, glow) * uDusk))
          : kind < 1.5 ? vec4(vTint * uPane, glow)
          : vec4(uShine * vec3(0.8, 0.52, 0.26), glow * uDusk);
        vNormal = mat3(modelMatrix) * normal;
        vEye = cameraPosition - p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${MOOD}${TONES}
      in vec4 vLight; in vec3 vTint; in vec3 vUv; in vec3 vNormal; in vec3 vEye; flat in float vGloss; flat in vec4 vGlow;
      out vec4 color;
      void main() {
        vec3 albedo = vTint * texture(uSurfaces, vUv).rgb * 2.0;
        vec3 n = normalize(vNormal);
        vec3 e = normalize(vEye);
        vec3 c = albedo * (uSky * toAndFro(vLight.r, albedo) + uSun * vLight.g + uLamp * vLight.b * (0.35 + 0.65 * vLight.r) + uBack * vLight.a);
        // Soft sheen along the edges, a highlight on what is polished.
        float rim = 1.0 - max(0.0, dot(n, e));
        c += uSky * vLight.r * (0.03 + 0.10 * vGloss) * rim * rim * rim;
        float h = max(0.0, dot(n, normalize(e + uToSun)));
        c += (uSun * vLight.g + uSky * vLight.r * 0.3) * vGloss * (pow(h, 60.0) * 0.55 + pow(h, 8.0) * 0.06);
        c = mix(c, vGlow.rgb, vGlow.a);
        color = vec4(shown(c), 1.0);
      }`,
  }) as unknown as BodyMaterial;
}

export interface FloorLook {
  surface: Surface;
  /** Metres one square of the surface covers here. */
  covers: number;
  turn: number;
  tint: string;
}

/** A level rectangle of floor, pavement or road; metres. */
export interface Tile {
  x: number;
  z: number;
  width: number;
  depth: number;
  y: number;
  look: FloorLook;
}

/** All floors that share one light picture, as one shape. */
export function groundGeometry(tiles: Tile[]): THREE.BufferGeometry {
  const n = tiles.length;
  const position = new Float32Array(n * 12);
  const uv = new Float32Array(n * 8);
  const tint = new Uint8Array(n * 16);
  const index: number[] = [];
  tiles.forEach(({ x, z, width, depth, y, look }, i) => {
    const [c, s] = [Math.cos(look.turn) / look.covers, Math.sin(look.turn) / look.covers];
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], k) => {
      const [px, pz] = [x + u * width, z + v * depth];
      position.set([px, y, pz], (i * 4 + k) * 3);
      uv.set([(px - x) * c - (pz - z) * s, (px - x) * s + (pz - z) * c], (i * 4 + k) * 2);
      tint.set([...rootTint(look.tint), SURFACE[look.surface]], (i * 4 + k) * 4);
    });
    index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 4));
  g.setIndex(index);
  return g;
}

export interface GroundMaterial extends THREE.RawShaderMaterial {
  uniforms: typeof mood & Lit & {
    /** Back left corner and size of the light picture. */
    uAt: { value: THREE.Vector4 };
  };
}

export function groundMaterial(area: { x: number; z: number; width: number; depth: number }): GroundMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...mood, ...lit(null), uAt: { value: new THREE.Vector4(area.x, area.z, area.width, area.depth) } },
    vertexShader: /* glsl */ `
      precision highp float;
      in vec3 position; in vec2 uv; in vec4 tint;
      uniform mat4 projectionMatrix, modelViewMatrix; uniform vec4 uAt;
      out vec2 vAt; out vec2 vUv; flat out vec4 vTint;
      void main() {
        vAt = (position.xz - uAt.xy) / uAt.zw;
        vUv = uv;
        vec3 root = tint.rgb / 255.0;
        vTint = vec4(root * root, tint.a);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler2D;
      ${MOOD}${TONES}
      uniform sampler2D uLight, uBefore; uniform float uFade;
      in vec2 vAt; in vec2 vUv; flat in vec4 vTint; out vec4 color;
      void main() {
        vec3 albedo = vTint.rgb * texture(uSurfaces, vec3(vUv, vTint.a)).rgb * 2.0;
        vec4 l = textureLod(uLight, vAt, 0.0);
        if (uFade < 1.0) l = mix(textureLod(uBefore, vAt, 0.0), l, uFade);
        vec3 c = albedo * (uSky * toAndFro(l.r, albedo) + uSun * l.g + uLamp * l.b * (0.35 + 0.65 * l.r));
        color = vec4(shown(c), 1.0);
      }`,
  }) as unknown as GroundMaterial;
}

const SIDE = 512;
let picture: Promise<HTMLImageElement> | null = null;

/**
 * The surface picture, squares stacked on top of each other in one file, as a
 * texture for one venue. A texture shared by all of them would hold on to the
 * graphics context of every venue there ever was.
 */
export function loadSurfaces(url: string, sharp = 8): Promise<THREE.DataArrayTexture> {
  picture ??= new Promise<HTMLImageElement>((ok, no) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => {
      picture = null;
      no(new Error('The surfaces of the 3D venue did not load'));
    };
    img.src = url;
  });
  return picture.then((img) => {
    const layers = Math.round(img.height / SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = SIDE;
    canvas.height = img.height;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const texture = new THREE.DataArrayTexture(new Uint8Array(g.getImageData(0, 0, SIDE, img.height).data.buffer), SIDE, SIDE, layers);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = sharp;
    texture.needsUpdate = true;
    // The graphics chip has its own copy then.
    texture.onUpdate = () => (texture.image.data = new Uint8Array());
    return texture;
  });
}
