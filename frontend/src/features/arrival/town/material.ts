import * as THREE from 'three';
import { LIGHT_ROW } from '../../floor-plan/venue3d/world/light';
import { LIT, SURFACES, light, lit, type Lit } from '../../floor-plan/venue3d/world/material';
import { mood } from '../../floor-plan/venue3d/world/mood';

/** How a town looks: the same light and the same film as in the venue, with windows, water and a little haze. */

/** Nothing has sunk or gone. */
export const NOTHING = -100;
/** The town sinks along a front this wide, and the ground goes along one that wide. */
const [FRONT_OF_SINKING, FRONT_OF_GOING] = [45, 60];

/** What the materials of one town share. */
export const townLook = () => ({
  /** 0: bare ground, 1: all of the town stands. */
  uGrown: { value: 1 },
  /** Metres around the venue within which the town has sunk into the ground again, and within which the ground has gone as well. */
  uSunk: { value: NOTHING },
  uClear: { value: NOTHING },
  /** Where the venue stands, and the height of the ground under it. */
  uVenue: { value: new THREE.Vector2() },
  uLevel: { value: 0 },
  /** Up to this height its own house still stands. */
  uCut: { value: 1e4 },
  uRadius: { value: 600 },
  /** Far things fade into the backdrop. `x`: metres away where that begins, `y`: how thick it is for a metre. */
  uHaze: { value: new THREE.Vector2(1e6, 0) },
  uHazeDay: { value: new THREE.Color('#cfc4be').multiplyScalar(1.05) },
  uHazeDusk: { value: new THREE.Color('#55484f') },
  /** The ground from above: all of it, and the streets around the venue once more, sharper. */
  uPaint: { value: null as THREE.Texture | null },
  uPaintNear: { value: null as THREE.Texture | null },
  uGlow: { value: null as THREE.Texture | null },
  /** Half the sides of the squares those pictures cover. */
  uReach: { value: 640 },
  uReachNear: { value: 1 },
});
export type TownLook = ReturnType<typeof townLook>;
const HAZE = /* glsl */ `
  uniform vec2 uHaze; uniform vec3 uHazeDay, uHazeDusk;
  vec3 far(vec3 c, float away) { return mix(c, mix(uHazeDay, uHazeDusk, uDusk), 1.0 - exp(-max(0.0, away - uHaze.x) * uHaze.y)); }
`;
/** In the evening a town lights itself a little, from all around. */
export const TOWN_DUSK = 'vec3(0.105, 0.086, 0.088)';
/**
 * Grows out of the ground from the middle outwards, a little too tall at
 * first; later it sinks from the middle outwards. `away`: metres from the
 * venue. The ground itself is level by then.
 */
const STANDS = /* glsl */ `
  uniform float uGrown, uSunk, uRadius, uLevel; uniform vec2 uVenue;
  float grown(float away) {
    float t = uGrown >= 1.0 ? 9.0 : uGrown * 3.2 - away / uRadius * 1.9;
    return t <= 0.0 ? 0.0 : 1.0 - exp(-5.5 * t) * (cos(7.0 * t) + 0.75 * sin(7.0 * t));
  }
  float stays(float away) { return smoothstep(uSunk - ${FRONT_OF_SINKING}.0, uSunk, away); }
  float level(float y, vec2 at) { return mix(uLevel, y, smoothstep(uSunk - ${FRONT_OF_SINKING}.0, uSunk + 20.0, distance(at, uVenue))); }
`;
/** The ground goes from the middle outwards; what lies behind it shows. */
const GOES = `uniform float uClear; uniform vec2 uVenue; float there(vec2 at) { return smoothstep(uClear - ${FRONT_OF_GOING}.0, uClear, distance(at, uVenue)); }`;

export interface TownMaterial extends THREE.RawShaderMaterial { uniforms: typeof mood & TownLook & Lit }
/** Drawn over what is there already, by as much as it covers. */
const OVER = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

/** What is above the cut is not there; right under it the walls show how thick they are, and behind them one sees their inner side. */
const OPENED = /* glsl */ `        if (vHigh > uCut) discard;
        if (!gl_FrontFacing || vHigh > uCut - 0.34) {
          vec3 plaster = vec3(0.8, 0.75, 0.7) * mix(vec3(gl_FrontFacing ? 1.55 : 0.62), ${TOWN_DUSK} * (gl_FrontFacing ? 5.0 : 3.4), uDusk);
          color = vec4(shown(far(plaster, length(vEye))), 1.0);
          return;
        }
`;

/** `own`: the house of the venue. It does not sink: it is taken down from the roof, and one sees into it. */
export function houseMaterial(look: TownLook, own = false): TownMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...mood, ...look, ...lit() },
    side: own ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: /* glsl */ `
      precision highp float; precision highp int; precision highp sampler2D;
      ${LIT}${STANDS}
      in vec3 position; in vec3 normal; in vec4 tint; in vec4 aux; in vec2 uv; in vec2 foot;
      uniform mat4 viewMatrix, projectionMatrix, modelMatrix; uniform vec3 cameraPosition, uToSun, uSkyDay, uSkyDusk, uTableDay, uTableDusk;
      uniform sampler2D uGlow; uniform float uReach;
      centroid out vec4 vLight; centroid out vec4 vTint; centroid out vec3 vNormal; centroid out vec3 vEye; centroid out vec2 vUv; flat out vec2 vFront;${own ? ' out float vHigh;' : ''}
      void main() {
        vec3 p = position;
        vec3 n = mat3(modelMatrix) * normal;
        // Bridges, landing stages and the rim are there from the start, and go piece by piece.
        ${own ? 'float up = grown(foot.x);' : 'float up = foot.x < 0.0 ? stays(distance(p.xz, uVenue)) : grown(foot.x) * stays(foot.x);'}
        p.y = foot.y + (p.y - foot.y) * max(up, 0.0);${own ? '\n        vHigh = p.y;' : ''}
        ivec2 at = ivec2(gl_VertexID % ${LIGHT_ROW}, gl_VertexID / ${LIGHT_ROW});
        ${light((picture) => `texelFetch(${picture}, at, 0)`)}
        vLight = light;
        // The edge of the disc stands in the open: its light needs no looking for.
        if (aux.x > 4.5) {
          float c = dot(n, uToSun);
          vLight = vec4(0.5 * mix(uSkyDay + uTableDay, uSkyDusk + uTableDusk, uDusk) * (0.72 + 0.28 * smoothstep(0.0, 14.0, p.y - foot.y)), (1.0 - uDusk) * 0.5 * (c + sqrt(c * c + 0.02)) / uToSun.y);
        }
        // In the evening the lamps of the streets reach up the walls.
        if (uDusk > 0.0) vLight.rgb += uDusk * ${TOWN_DUSK} + uDusk * textureLod(uGlow, p.xz / (2.0 * uReach) + 0.5 + normal.xz * 0.0016, 1.0).rgb * exp(-max(0.0, position.y - foot.y - 1.0) / 5.0);
        vTint = vec4(tint.rgb * tint.rgb, tint.a);
        vUv = uv;
        vFront = aux.xz;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vNormal = n;
        vEye = cameraPosition - w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        // What is not there lies past all there is to see: the ground above it may go as well.
        if (up < 0.004) gl_Position.z = 2.0 * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp int; precision highp sampler2D;
      uniform float uDusk;
      ${SURFACES}${HAZE}${own ? 'uniform float uCut; in float vHigh;' : ''}
      centroid in vec4 vLight; centroid in vec4 vTint; centroid in vec3 vNormal; centroid in vec3 vEye; centroid in vec2 vUv; flat in vec2 vFront;
      out vec4 color;
      // How much of a pixel w wide around x lies between a and b of every unit.
      float share(float x, float w, float a, float b) {
        vec2 e = vec2(x - 0.5 * w, x + 0.5 * w);
        vec2 n = floor(e);
        vec2 f = n * (b - a) + clamp(e - n - a, 0.0, b - a);
        return (f.y - f.x) / w;
      }
      float luck(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      void main() {
${own ? OPENED : ''}        vec3 albedo = vTint.rgb;
        float gloss = vTint.a;
        vec3 n = normalize(vNormal);
        vec3 e = normalize(vEye);
        vec3 shine = vec3(0.0);
        if (vFront.x > 0.5 && vFront.x < 4.5) {
          vec2 w = max(fwidth(vUv), 1e-4);
          float seed = vFront.y;
          float ground = step(vUv.y, 1.0) * step(150.0, seed);
          vec4 pane = vFront.x < 1.5 ? vec4(0.3, 0.7, 0.24, 0.8) : vFront.x < 2.5 ? vec4(0.17, 0.83, 0.3, 0.8) : vec4(0.05, 0.95, 0.14, 0.9);
          pane = mix(pane, vec4(0.07, 0.93, 0.03, 0.78), ground);
          float above = smoothstep(-0.02, 0.06, vUv.y);
          float glass = share(vUv.x, w.x, pane.x, pane.y) * share(vUv.y, w.y, pane.z, pane.w) * above;
          float rim = share(vUv.x, w.x, pane.x - 0.05, pane.y + 0.05) * share(vUv.y, w.y, pane.z - 0.05, pane.w + 0.05) * above;
          float close = 1.0 - smoothstep(0.35, 1.0, max(w.x, w.y));
          float k = mix(0.5, luck(floor(vUv) + seed * 7.0), close);
          // Set back a little: the top of a pane lies in the shade of the wall.
          float deep = mix(0.8, smoothstep(pane.w, pane.w - 0.2, fract(vUv.y)) * 0.45 + 0.55, close);
          vec3 inside = mix(vec3(0.05, 0.062, 0.072), vec3(0.19, 0.175, 0.155), k * k) * deep;
          albedo = mix(albedo, min(albedo * 1.12 + 0.02, 0.86), max(0.0, rim - glass));
          albedo = mix(albedo, inside, glass);
          gloss = mix(gloss, 0.85, glass);
          float on = mix(0.42, step(0.58, luck(floor(vUv) * 1.7 + seed * 3.0 + 11.0)), close);
          on = mix(on, 0.8, ground);
          shine = mix(vec3(2.6, 1.35, 0.5), vec3(2.9, 1.95, 1.05), k) * on * glass * uDusk * (0.4 + 0.6 * k);
        }
        vec3 c = lit(albedo, vLight, n, e, gloss) + shine;
        color = vec4(shown(far(c, length(vEye))), 1.0);
      }`,
  }) as unknown as TownMaterial;
}

export function groundMaterial(look: TownLook): TownMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...mood, ...look, ...lit() },
    ...OVER,
    vertexShader: /* glsl */ `
      precision highp float; precision highp int;
      ${STANDS}
      in vec3 position; in vec3 normal; in vec2 spot;
      uniform mat4 viewMatrix, projectionMatrix, modelMatrix; uniform vec3 cameraPosition;
      uniform vec3 uSkyDay, uSkyDusk; uniform float uDusk;
      out vec2 vSpot; out vec3 vNormal; out vec3 vEye; out vec2 vAt; flat out vec3 vOpen;
      void main() {
        vOpen = mix(uSkyDay, uSkyDusk, uDusk);
        vec4 w = modelMatrix * vec4(position.x, level(position.y, position.xz), position.z, 1.0);
        vSpot = spot;
        vAt = position.xz;
        vNormal = mat3(modelMatrix) * normal;
        vEye = cameraPosition - w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler2D;
      ${LIT}${SURFACES}${HAZE}${GOES}
      uniform sampler2D uPaint, uPaintNear, uGlow; uniform float uReachNear, uSunk, uGrown, uRadius; flat in vec3 vOpen;
      in vec2 vSpot; in vec3 vNormal; in vec3 vEye; in vec2 vAt;
      out vec4 color;
      void main() {
        vec3 albedo = texture(uPaint, vSpot).rgb;
        vec2 near = (vAt - uVenue) / uReachNear;
        vec3 sharp = texture(uPaintNear, near * 0.5 + 0.5).rgb;
        albedo = mix(sharp, albedo, smoothstep(0.86, 0.99, max(abs(near.x), abs(near.y))));
        ${light((picture) => `texture(${picture}, vSpot)`)}
        // Nothing throws its shade on the ground any more once it has sunk.
        float away = distance(vAt, uVenue);
        float open = 1.0 - smoothstep(uSunk - 30.0, uSunk + 8.0, away);
        // And before it stands, nothing does either.
        if (uGrown < 1.0) open = max(open, 1.0 - smoothstep(0.0, 0.3, uGrown * 3.2 - away / uRadius * 1.9));
        light = mix(light, vec4(vOpen, 1.0 - uDusk), open);
        if (uDusk > 0.0) light.rgb += uDusk * (${TOWN_DUSK} + texture(uGlow, vSpot).rgb * (1.0 - open));
        vec3 c = shown(far(lit(albedo, light, normalize(vNormal), normalize(vEye), 0.1), length(vEye)));
        float k = there(vAt);
        color = vec4(c * k, k);
      }`,
  }) as unknown as TownMaterial;
}

export function waterMaterial(look: TownLook): TownMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...mood, ...look, ...lit() },
    ...OVER,
    vertexShader: /* glsl */ `
      precision highp float; precision highp int;
      in vec3 position; in vec2 spot;
      uniform mat4 viewMatrix, projectionMatrix, modelMatrix; uniform vec3 cameraPosition;
      out vec2 vSpot; out vec3 vEye; out vec2 vAt; out vec2 vWay;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vSpot = spot;
        vAt = position.xz;
        vEye = cameraPosition - w.xyz;
        vWay = (transpose(mat3(modelMatrix)) * vEye).xz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler2D;
      uniform float uTime;
      ${LIT}${SURFACES}${HAZE}${GOES}
      uniform sampler2D uGlow; uniform float uReach;
      in vec2 vSpot; in vec3 vEye; in vec2 vAt; in vec2 vWay;
      out vec4 color;
      float luck(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      // Which way a soft, irregular surface leans.
      vec2 swell(vec2 p) {
        vec2 i = floor(p);
        vec2 f = p - i;
        vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
        float a = luck(i), b = luck(i + vec2(1.0, 0.0)), c = luck(i + vec2(0.0, 1.0)), d = luck(i + vec2(1.0, 1.0));
        return du * vec2(mix(b - a, d - c, u.y), mix(c - a, d - b, u.x));
      }
      void main() {
        ${light((picture) => `texture(${picture}, vSpot)`)}
        vec3 e = normalize(vEye);
        // Gusts, waves and ripples, none of them regular. What is smaller than a pixel is not drawn.
        float px = length(fwidth(vAt));
        vec2 lean = vec2(0.0);
        lean += 0.07 * swell(vAt / 58.0 + uTime * vec2(0.012, 0.009)) * (1.0 - smoothstep(14.0, 34.0, px));
        lean += 0.075 * swell(vAt.yx / 17.0 + uTime * vec2(-0.05, 0.04)) * (1.0 - smoothstep(4.0, 10.0, px));
        lean += 0.06 * swell(vAt / 5.3 + uTime * vec2(0.16, -0.13)) * (1.0 - smoothstep(1.2, 3.2, px));
        lean += 0.05 * swell(vAt.yx / 1.9 + uTime * vec2(0.4, 0.3)) * (1.0 - smoothstep(0.4, 1.1, px));
        vec3 n = normalize(vec3(lean.x, 1.0, lean.y));
        vec3 albedo = mix(vec3(0.045, 0.155, 0.17), vec3(0.055, 0.1, 0.15), uDusk);
        vec3 lamp = uSun * light.a;
        vec3 c = albedo * (light.rgb + lamp + uDusk * ${TOWN_DUSK});
        float front = max(0.0, dot(n, e));
        float rim = 1.0 - front;
        float mirror = 0.03 + 0.62 * rim * rim * rim * rim;
        vec3 sky = mix(vec3(0.86, 0.80, 0.76), vec3(0.17, 0.135, 0.165), uDusk);
        c = mix(c, sky, mirror);
        float h = max(0.0, dot(n, normalize(e + uToSun)));
        c += lamp * 0.12 * pow(h, 60.0);
        if (uDusk > 0.0) {
          // The lamps of the other shore lie on the water as long streaks towards the viewer.
          vec2 way = -normalize(vWay) / (2.0 * uReach);
          vec3 streak = vec3(0.0);
          for (int i = 0; i < 6; i++) {
            float d = 6.0 + 15.0 * float(i);
            streak += textureLod(uGlow, vSpot + way * d + n.xz * 0.05, 1.0 + 0.4 * float(i)).rgb * (1.0 - float(i) / 7.0);
          }
          c += uDusk * streak * (0.06 + 0.8 * mirror);
        }
        float k = there(vAt);
        color = vec4(shown(far(c, length(vEye))) * k, k);
      }`,
  }) as unknown as TownMaterial;
}
