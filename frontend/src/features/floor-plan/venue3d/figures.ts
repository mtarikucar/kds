import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { warmed } from './glow';
import type { Figure } from './life';

/**
 * Every person in a room is one instance of one jointed body: limbs bend in
 * the vertex shader, so eighty guests and their shadows cost two draw calls.
 */

/** Joints. Order matters: the shader tells them apart by range. */
const HIPS = 0;
const TORSO = 1;
const HEAD = 2;
const ARM_L = 3;
const FORE_L = 4;
const ARM_R = 5;
const FORE_R = 6;
const THIGH_L = 7;
const SHIN_L = 8;
const THIGH_R = 9;
const SHIN_R = 10;

/** What a part is coloured with: 0-3 differ per person, the rest are fixed. */
const TOP = 0;
const BOTTOM = 1;
const SKIN = 2;
const HAIR = 3;
const SLEEVE = 4;
const SHOE = 5;
const WHITE = 6;
const APRON = 7;
const TRAY = 8;
const FOOD = 9;
const EYE = 10;

/** Parts only some people have. */
const HAT = 1;
const APRONED = 2;
const CARRIES = 3;
const LONG_HAIR = 4;
const BUN = 5;

/** `plain`: rounder is not worth it for people who only pass by in the street. */
function bodyGeometry(plain: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const helper = new THREE.Object3D();
  const add = (
    geometry: THREE.BufferGeometry, bone: number, tone: number, at: [number, number, number],
    turn: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1], extra = 0,
  ) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    helper.position.set(...at);
    helper.rotation.set(...turn);
    helper.scale.set(...scale);
    helper.updateMatrix();
    g.applyMatrix4(helper.matrix);
    const n = g.attributes.position.count;
    const info = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) info.set([bone, tone, extra], i * 3);
    g.setAttribute('aPart', new THREE.BufferAttribute(info, 3));
    parts.push(g);
  };
  const sides = (n: number) => (plain ? Math.max(5, Math.round(n * 0.6)) : n);
  const capsule = (r: number, length: number) => new THREE.CapsuleGeometry(r, length, plain ? 1 : 2, sides(10));
  const ball = (r: number, n = 12) => new THREE.SphereGeometry(r, sides(n), Math.ceil(sides(n) * 0.75));

  // Trunk: a turned profile, flattened front to back.
  const profile = [[0.001, 0.83], [0.12, 0.84], [0.152, 0.92], [0.14, 1.05], [0.163, 1.21], [0.17, 1.33], [0.135, 1.42], [0.06, 1.465], [0.001, 1.47]];
  add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides(16)), TORSO, TOP, [0, 0, 0], [0, 0, 0], [1.08, 1, 0.72]);
  add(ball(0.15), HIPS, BOTTOM, [0, 0.9, 0], [0, 0, 0], [1.08, 0.72, 0.78]);
  add(new THREE.CylinderGeometry(0.046, 0.054, 0.12, sides(10)), TORSO, SKIN, [0, 1.5, 0]);

  add(ball(0.125, 18), HEAD, SKIN, [0, 1.63, 0], [0, 0, 0], [0.92, 1.08, 0.98]);
  add(ball(0.02, 6), HEAD, SKIN, [0, 1.62, 0.124]);
  for (const x of [-0.042, 0.042]) add(ball(0.0125, 6), HEAD, EYE, [x, 1.648, 0.112]);
  add(new THREE.SphereGeometry(0.134, sides(18), sides(10), 0, Math.PI * 2, 0, 1.72), HEAD, HAIR, [0, 1.648, -0.014], [-0.42, 0, 0], [0.95, 1.06, 1]);
  add(ball(0.12), HEAD, HAIR, [0, 1.55, -0.065], [0, 0, 0], [0.98, 1.4, 0.62], LONG_HAIR);
  add(ball(0.062, 10), HEAD, HAIR, [0, 1.75, -0.09], [0, 0, 0], [1, 1, 1], BUN);

  for (const s of [1, -1]) {
    const left = s > 0;
    const [arm, fore, thigh, shin] = left ? [ARM_L, FORE_L, THIGH_L, SHIN_L] : [ARM_R, FORE_R, THIGH_R, SHIN_R];
    add(capsule(0.052, 0.2), arm, TOP, [s * 0.215, 1.245, 0], [0, 0, s * 0.12]);
    add(capsule(0.041, 0.19), fore, SLEEVE, [s * 0.238, 1.0, 0], [0, 0, s * 0.04]);
    add(ball(0.045, 8), fore, SKIN, [s * 0.242, 0.865, 0.005], [0, 0, 0], [0.8, 1.2, 1]);
    add(capsule(0.076, 0.3), thigh, BOTTOM, [s * 0.088, 0.71, 0]);
    add(capsule(0.058, 0.32), shin, BOTTOM, [s * 0.09, 0.3, 0]);
    add(new RoundedBoxGeometry(0.095, 0.085, 0.235, 1, 0.035), shin, SHOE, [s * 0.09, 0.043, 0.045]);
  }

  if (!plain) {
    // Work clothes. The apron is a shell around the front of the body.
    add(new THREE.CylinderGeometry(0.132, 0.122, 0.17, 16), HEAD, WHITE, [0, 1.8, -0.02], [-0.08, 0, 0], [1, 1, 1], HAT);
    add(ball(0.158, 14), HEAD, WHITE, [0, 1.9, -0.03], [0, 0, 0], [1, 0.58, 1], HAT);
    add(new THREE.CylinderGeometry(0.172, 0.188, 0.56, 14, 1, true, -1.15, 2.3), TORSO, APRON, [0, 0.98, 0.012], [0, 0, 0], [1.06, 1, 0.8], APRONED);
    add(new THREE.CylinderGeometry(0.21, 0.19, 0.022, 24), TORSO, TRAY, [-0.2, 1.23, 0.36], [0, 0, 0], [1, 1, 1], CARRIES);
    for (const [x, z] of [[-0.27, 0.32], [-0.12, 0.42]]) {
      add(new THREE.CylinderGeometry(0.075, 0.05, 0.03, 14), TORSO, WHITE, [x, 1.256, z], [0, 0, 0], [1, 1, 1], CARRIES);
      add(ball(0.05, 8), TORSO, FOOD, [x, 1.275, z], [0, 0, 0], [1.1, 0.6, 1], CARRIES);
    }
  }

  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  // Shared corners: the shader that bends the limbs runs once for each.
  return mergeVertices(merged);
}

const POSE_HEAD = /* glsl */ `
  attribute vec3 aPart;
  attribute vec4 iLegs; // hip L, hip R, knee L, knee R
  attribute vec4 iArms; // shoulder L, shoulder R, elbow L, elbow R
  attribute vec4 iBody; // lean, turn of the head, nod, short sleeves
  attribute vec4 iWears; // hat, apron, tray, hair (1 long, 2 bun)
  vec3 bend(vec3 p, vec3 joint, float a, float w) {
    p -= joint * w;
    float c = cos(a), s = sin(a);
    return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c) + joint * w;
  }
  // w is 1 for a point and 0 for a direction.
  vec3 pose(vec3 p, float w) {
    float bone = aPart.x;
    if (bone > 6.5) {
      bool left = bone < 8.5;
      float x = left ? 0.09 : -0.09;
      if (abs(bone - 8.0) < 0.5 || bone > 9.5) p = bend(p, vec3(x, 0.5, 0.0), left ? iLegs.z : iLegs.w, w);
      return bend(p, vec3(x, 0.9, 0.0), left ? -iLegs.x : -iLegs.y, w);
    }
    if (bone > 2.5) {
      bool left = bone < 4.5;
      float x = left ? 0.22 : -0.22;
      if (abs(bone - 4.0) < 0.5 || bone > 5.5) p = bend(p, vec3(x, 1.12, 0.0), left ? -iArms.z : -iArms.w, w);
      p = bend(p, vec3(x, 1.37, 0.0), left ? -iArms.x : -iArms.y, w);
    } else if (bone > 1.5) {
      p = bend(p, vec3(0.0, 1.52, 0.0), iBody.z, w);
      float c = cos(iBody.y), s = sin(iBody.y);
      p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
    }
    return bone > 0.5 ? bend(p, vec3(0.0, 0.94, 0.0), iBody.x, w) : p;
  }
  // Parts this person does not have collapse into a point inside the body.
  bool wears() {
    float e = aPart.z;
    if (e < 0.5) return true;
    if (e < 1.5) return iWears.x > 0.5;
    if (e < 2.5) return iWears.y > 0.5;
    if (e < 3.5) return iWears.z > 0.5;
    return e < 4.5 ? abs(iWears.w - 1.0) < 0.5 : abs(iWears.w - 2.0) < 0.5;
  }
`;
const POSE_POINT = 'vec3 transformed = wears() ? pose(position, 1.0) : vec3(0.0, 1.1, 0.0);';

const TONES = /* glsl */ `
  attribute vec3 iTop;
  attribute vec3 iBottom;
  attribute vec3 iSkin;
  attribute vec3 iHair;
  varying vec3 vTone;
  vec3 tone() {
    float t = aPart.y;
    if (t < 0.5) return iTop;
    if (t < 1.5) return iBottom;
    if (t < 2.5) return iSkin;
    if (t < 3.5) return iHair;
    if (t < 4.5) return iBody.w > 0.5 ? iSkin : iTop;
    if (t < 5.5) return vec3(0.022, 0.012, 0.016);
    if (t < 6.5) return vec3(0.96, 0.93, 0.87);
    if (t < 7.5) return iWears.x > 0.5 ? vec3(0.80, 0.70, 0.57) : vec3(0.030, 0.010, 0.024);
    if (t < 8.5) return vec3(0.25, 0.09, 0.035);
    if (t < 9.5) return vec3(0.52, 0.16, 0.04);
    return vec3(0.02, 0.012, 0.014);
  }
`;

const bodies = new Map<boolean, THREE.BufferGeometry>();
let shade: THREE.MeshDepthMaterial | null = null;
const skins = new Map<boolean, THREE.MeshStandardMaterial>();

function materials(indoors: boolean) {
  let skin = skins.get(indoors);
  if (!skin) {
    skin = new THREE.MeshStandardMaterial({ roughness: 0.78, side: THREE.DoubleSide });
    skin.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${POSE_HEAD}\n${TONES}`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = pose(normal, 0.0);\nvTone = tone();')
        .replace('#include <begin_vertex>', POSE_POINT);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTone;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vTone;');
    };
    if (indoors) warmed(skin);
    skins.set(indoors, skin);
  }
  if (!shade) {
    shade = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    shade.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${POSE_HEAD}`)
        .replace('#include <begin_vertex>', POSE_POINT);
    };
  }
  return { skin, shade };
}

const tint = new Map<string, THREE.Color>();
const colorOf = (hex: string) => {
  let c = tint.get(hex);
  if (!c) tint.set(hex, (c = new THREE.Color(hex)));
  return c;
};

/** Draws a list of figures; call `draw` after they moved. */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private slots: Record<'iLegs' | 'iArms' | 'iBody' | 'iWears' | 'iTop' | 'iBottom' | 'iSkin' | 'iHair', THREE.InstancedBufferAttribute>;
  private helper = new THREE.Object3D();

  /** `indoors`: people of the venue, who take on its evening light and are seen up close. */
  constructor(readonly capacity: number, indoors = false) {
    let body = bodies.get(!indoors);
    if (!body) bodies.set(!indoors, (body = bodyGeometry(!indoors)));
    const g = new THREE.BufferGeometry();
    g.setIndex(body.index);
    for (const name of ['position', 'normal', 'aPart']) g.setAttribute(name, body.getAttribute(name));
    const slot = (size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.slots = { iLegs: slot(4), iArms: slot(4), iBody: slot(4), iWears: slot(4), iTop: slot(3), iBottom: slot(3), iSkin: slot(3), iHair: slot(3) };
    for (const [name, a] of Object.entries(this.slots)) g.setAttribute(name, a);
    const m = materials(indoors);
    this.mesh = new THREE.InstancedMesh(g, m.skin, capacity);
    this.mesh.customDepthMaterial = m.shade;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    // Bent limbs and walkers leave the box three.js would compute.
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => undefined;
    this.mesh.count = 0;
  }

  draw(figures: readonly Figure[]) {
    const { slots, helper, mesh } = this;
    let n = 0;
    for (const f of figures) {
      if (f.hidden || n >= this.capacity) continue;
      helper.position.set(f.x, f.y, f.z);
      helper.rotation.set(0, f.heading, 0);
      helper.scale.setScalar(f.look.size * f.grown);
      helper.updateMatrix();
      mesh.setMatrixAt(n, helper.matrix);
      slots.iLegs.setXYZW(n, f.hipL, f.hipR, f.kneeL, f.kneeR);
      slots.iArms.setXYZW(n, f.armL, f.armR, f.elbowL, f.elbowR);
      slots.iBody.setXYZW(n, f.lean, f.turn, f.nod, f.look.shortSleeves ? 1 : 0);
      slots.iWears.setXYZW(n, f.look.hat ? 1 : 0, f.look.apron ? 1 : 0, f.tray ? 1 : 0, f.look.hairStyle);
      for (const [slot, hex] of [[slots.iTop, f.look.top], [slots.iBottom, f.look.bottom], [slots.iSkin, f.look.skin], [slots.iHair, f.look.hair]] as const) {
        const c = colorOf(hex);
        slot.setXYZ(n, c.r, c.g, c.b);
      }
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    for (const a of Object.values(slots)) a.needsUpdate = true;
  }

  dispose() {
    // The body itself is shared between crowds; only the per-person data goes.
    this.mesh.geometry.setIndex(null);
    for (const name of ['position', 'normal', 'aPart']) this.mesh.geometry.deleteAttribute(name);
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
