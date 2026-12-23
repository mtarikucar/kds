import * as THREE from 'three';
import { LIGHT_ROW, STANDING, WALLS, type LightPicture } from './light';
import { TABLE, mood } from './mood';

/**
 * The look of the 3D venue: one small shader for furniture, one for floors and
 * walls and one for the table underneath. The light was worked out before
 * (`light.ts`), so a pixel costs one look at the surface picture and a handful
 * of sums.
 */

/**
 * From light to what the screen shows: the curve of a film that lets nothing
 * burn out (AgX), its middle a little steeper (to the power of 1.6, times 1.03)
 * and its colours a touch calmer (0.98). The last two are part of the second
 * matrix, for every pixel goes through here.
 */
export const TONES = /* glsl */ `
  vec3 shown(vec3 c) {
    c = mat3(0.842479, 0.0423282, 0.0423757, 0.0784336, 0.8784686, 0.0784336, 0.0792237, 0.0791661, 0.879143) * c;
    vec3 x = clamp(log2(max(c, 1e-10)) * 0.0606061 + 0.7559958, 0.0, 1.0);
    vec3 y = (((((15.5 * x - 40.14) * x + 31.96) * x - 6.868) * x + 0.4298) * x + 0.1191) * x - 0.00232;
    y = pow(max(y, 0.0), vec3(1.6));
    return clamp(mat3(1.2342045, -0.0498914, -0.0499681, -0.0857185, 1.1985337, -0.0857382, -0.1002357, -0.1001648, 1.1841981) * y, 0.0, 1.0);
  }
`;

/** Light as it was worked out, and what it was before: one fades into the other. */
export type Lit = Record<'uDay' | 'uEvening' | 'uDayBefore' | 'uEveningBefore', { value: THREE.Texture | null }> & {
  /** 1: only the new one. */
  uFade: { value: number };
};
export const lit = (): Lit => ({ uDay: { value: null }, uEvening: { value: null }, uDayBefore: { value: null }, uEveningBefore: { value: null }, uFade: { value: 1 } });

export function putLight(u: Lit, now: LightPicture, then: LightPicture | null) {
  [u.uDay.value, u.uEvening.value] = now.textures;
  [u.uDayBefore.value, u.uEveningBefore.value] = (then ?? now).textures;
  u.uFade.value = then ? 0 : 1;
}
export const LIT = 'uniform sampler2D uDay, uEvening, uDayBefore, uEveningBefore; uniform float uFade, uDusk;';
/**
 * `light`: what comes from all around, and in the fourth number how much of
 * the big lamp arrives. A picture the hour has no use for is not looked at.
 */
export const light = (from: (picture: string) => string) => {
  const now = (is: string, was: string) => `(uFade < 1.0 ? mix(${from(was)}, ${from(is)}, uFade) : ${from(is)})`;
  return /* glsl */ `
        vec4 light = vec4(0.0);
        if (uDusk < 1.0) light += (1.0 - uDusk) * ${now('uDay', 'uDayBefore')};
        if (uDusk > 0.0) light.rgb += uDusk * ${now('uEvening', 'uEveningBefore')}.rgb;`;
};

/** What a surface does with the light: its colour, a soft mirror of the room, a wide highlight where it is polished. */
export const SURFACES = /* glsl */ `
  uniform vec3 uSun, uToSun, uRoom;
  uniform mediump sampler2DArray uSurfaces;
  ${TONES}
  vec3 lit(vec3 albedo, vec4 light, vec3 n, vec3 e, float gloss) {
    vec3 lamp = uSun * light.a;
    vec3 c = albedo * (light.rgb + lamp);
    float front = max(0.0, dot(n, e));
    float rim = 1.0 - front;
    float rim2 = rim * rim;
    float h = max(0.0, dot(n, normalize(e + uToSun)));
    float h2 = h * h;
    float h8 = h2 * h2 * h2 * h2;
    // Steeply up there is only the pale studio. What stands in the dark mirrors little.
    float up = smoothstep(0.45, 0.95, 2.0 * front * n.y - e.y);
    c += uRoom * (1.0 - 0.8 * up) * min(1.0, 2.0 * light.g) * gloss * (0.15 + 0.25 * rim2 * rim2 * rim);
    c += lamp * gloss * h8 * (0.05 + 0.22 * h8 * h8);
    return c;
  }
`;

export interface BodyMaterial extends THREE.RawShaderMaterial {
  uniforms: typeof mood & Lit & { uOpen: { value: number[] }; uStands: { value: number } };
}

/**
 * What travels from the corners to a pixel. `centroid`: a pixel that a shape
 * only just touches takes its values from the part that is covered. Without it
 * narrow edges would show dark specks all along the outline.
 */
const CARRIED = (way: 'in' | 'out') => ['vec4 vLight', 'vec4 vTint', 'vec3 vUv', 'vec3 vNormal', 'vec3 vEye'].map((v) => `centroid ${way} ${v};`).join(' ');

/** Shapes that carry their light at their corners. */
export function bodyMaterial(open: { value: number[] } = { value: new Array<number>(WALLS).fill(1) }): BodyMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...mood, ...lit(), uOpen: open },
    vertexShader: /* glsl */ `
      precision highp float; precision highp int; precision highp sampler2D;
      ${STANDING}${LIT}
      in vec3 position; in vec3 normal; in vec4 tint; in vec4 aux; in vec2 uv;
      uniform mat4 viewMatrix, projectionMatrix, modelMatrix;
      uniform vec3 cameraPosition;
      uniform float uTime;
      uniform vec3 uPaneDay, uPaneDusk, uShineDay, uShineDusk;
      ${CARRIED('out')} flat out vec4 vGlow; flat out float vScreen;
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
        ${light((picture) => `texelFetch(${picture}, at, 0)`)}
        vLight = light;
        vTint = vec4(tint.rgb * tint.rgb, tint.a);
        vUv = vec3(uv, aux.x);
        float kind = floor(aux.z / 64.0);
        float glow = (aux.z - kind * 64.0) / 63.0;
        vScreen = kind > 2.5 ? glow : 0.0;
        vGlow = kind < 0.5 ? vec4(vTint.rgb * mix(uShineDay, uShineDusk, uDusk), max(glow, step(0.01, glow) * uDusk))
          : kind < 1.5 ? vec4(vTint.rgb * mix(uPaneDay, uPaneDusk, uDusk), glow)
          : kind < 2.5 ? vec4(uShineDusk * vec3(0.4, 0.26, 0.13), glow * uDusk) : vec4(0.0);
        vNormal = mat3(modelMatrix) * normal;
        vEye = cameraPosition - p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${SURFACES}
      ${CARRIED('in')} flat in vec4 vGlow; flat in float vScreen;
      out vec4 color;
      void main() {
        vec3 albedo = vTint.rgb * texture(uSurfaces, vUv).rgb * 2.0;
        vec3 c = lit(albedo, vLight, normalize(vNormal), normalize(vEye), vTint.a) + albedo * vScreen;
        color = vec4(shown(mix(c, vGlow.rgb, vGlow.a)), 1.0);
      }`,
  }) as unknown as BodyMaterial;
}

/** Floors and walls. */
export function flatMaterial(open: { value: number[] }): BodyMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...mood, ...lit(), uOpen: open },
    vertexShader: /* glsl */ `
      precision highp float; precision highp int;
      ${STANDING}
      in vec3 position; in vec3 normal; in vec4 tint; in vec4 aux; in vec2 uv; in vec2 spot;
      uniform mat4 viewMatrix, projectionMatrix, modelMatrix; uniform vec3 cameraPosition;
      centroid out vec2 vSpot; centroid out vec3 vUv; centroid out vec3 vEye; flat out vec4 vTint; flat out vec3 vNormal;
      void main() {
        vec3 p = (modelMatrix * vec4(standing(position, aux.y), 1.0)).xyz;
        vSpot = spot;
        vUv = vec3(uv, aux.x);
        vTint = vec4(tint.rgb * tint.rgb, tint.a);
        vNormal = mat3(modelMatrix) * normal;
        vEye = cameraPosition - p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler2D;
      ${LIT}${SURFACES}
      centroid in vec2 vSpot; centroid in vec3 vUv; centroid in vec3 vEye; flat in vec4 vTint; flat in vec3 vNormal;
      out vec4 color;
      void main() {
        vec3 albedo = vTint.rgb * texture(uSurfaces, vUv).rgb * 2.0;
        ${light((picture) => `texture(${picture}, vSpot)`)}
        color = vec4(shown(lit(albedo, light, vNormal, normalize(vEye), vTint.a)), 1.0);
      }`,
  }) as unknown as BodyMaterial;
}

/** The table a model stands on: only its shade is drawn, the page behind it gives the colour. `uStands`: how much of the shade there is; `tint`: another ground. */
export function tableMaterial(tint = TABLE): BodyMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...mood, ...lit(), uTable: { value: tint }, uStands: { value: 1 } },
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    vertexShader: /* glsl */ `
      precision highp float;
      ${TONES}
      uniform vec3 uTable, uSun, uSkyDay, uSkyDusk; uniform float uDusk;
      in vec3 position; in vec2 spot; in vec2 uv; uniform mat4 viewMatrix, projectionMatrix, modelMatrix;
      out vec2 vSpot; out vec2 vEdge; flat out vec3 vOpen;
      void main() {
        vSpot = spot;
        vEdge = uv;
        // How it looks where nothing stands in the way.
        vOpen = shown(uTable * mix(uSkyDay + uSun, uSkyDusk + 0.12, uDusk));
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler2D;
      ${LIT}${TONES}
      uniform vec3 uTable, uSun; uniform float uStands;
      in vec2 vSpot; in vec2 vEdge; flat in vec3 vOpen; out vec4 color;
      void main() {
        ${light((picture) => `texture(${picture}, vSpot)`)}
        vec3 here = shown(uTable * (light.rgb + uSun * light.a + 0.12 * uDusk));
        vec3 k = here / vOpen;
        // Nothing may show where the picture of the light ends.
        vec2 rim = smoothstep(0.0, 0.18, min(vEdge, 1.0 - vEdge));
        float most = dot(k, vec3(0.3, 0.59, 0.11));
        float shade = clamp((1.0 - most) * rim.x * rim.y, 0.0, 1.0);
        // In the evening the light of the rooms falls out onto the table.
        vec3 spill = vec3(0.46, 0.4, 0.34) * max(here - vOpen, 0.0) * rim.x * rim.y * uDusk;
        color = vec4(vec3(0.055, 0.03, 0.02) * shade + spill, shade) * uStands;
      }`,
  }) as unknown as BodyMaterial;
}

const SIDE = 512;
let picture: Promise<HTMLImageElement> | null = null;

/**
 * The surface picture, squares stacked on top of each other in one file, as a
 * texture for one venue. A texture shared by all of them would hold on to the
 * graphics context of every venue there ever was.
 */
export function loadSurfaces(url: string): Promise<THREE.DataArrayTexture> {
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
    // One looks down at the floor, never along it: more than this shows nowhere, but costs.
    texture.anisotropy = 2;
    texture.needsUpdate = true;
    // The graphics chip has its own copy then.
    texture.onUpdate = () => (texture.image.data = new Uint8Array());
    return texture;
  });
}
