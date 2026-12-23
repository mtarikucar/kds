import * as THREE from 'three';

/** The way from one venue to the next: dashes in an arc over the table, one after the other. */

const DASHES = 30;
/** So much of the way from one dash to the next is a dash. */
const FULL = 0.56;
const SIDES = 7;
/** The rings of a dash: how far along it, and how thick there. */
const RINGS = [[0, 0], [0.035, 0.62], [0.1, 1], [0.9, 1], [0.965, 0.62], [1, 0]];
/** Half its metres across, nearer to the camera than that hardly any wider on the screen, and how high the arc is for a metre of its way. */
const THICK = 2.3;
const NEAR = '1100.0';
const ARC = 0.2;

export class Route {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;

  constructor(from: THREE.Vector3, to: THREE.Vector3) {
    const way = to.clone().sub(from);
    const side = new THREE.Vector3(-way.z, 0, way.x).normalize();
    const height = Math.hypot(way.x, way.z) * ARC;
    const at = (s: number) => from.clone().addScaledVector(way, s).setY(from.y + way.y * s + 4 * height * s * (1 - s));
    const position: number[] = [];
    const off: number[] = [];
    const part: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < DASHES; i++) for (const [j, [along, thick]] of RINGS.entries()) {
      const s = (i + 0.5 - FULL / 2 + along * FULL) / DASHES;
      const up = at(s + 0.002).sub(at(s - 0.002)).normalize().cross(side).negate();
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * 2 * Math.PI;
        const n = position.length / 3;
        position.push(...at(s).toArray());
        off.push(...side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a)).multiplyScalar(thick * THICK).toArray());
        part.push((i + 0.5) / DASHES);
        if (j < RINGS.length - 1) {
          const next = n - k + ((k + 1) % SIDES);
          index.push(n, next, n + SIDES, next, next + SIDES, n + SIDES);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('off', new THREE.Float32BufferAttribute(off, 3));
    g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      side: THREE.DoubleSide,
      uniforms: { uShown: { value: new THREE.Vector2() } },
      vertexShader: /* glsl */ `
        precision highp float;
        in vec3 position; in vec3 off; in float part;
        uniform mat4 modelViewMatrix, projectionMatrix; uniform vec2 uShown;
        void main() {
          // Each dash swells up when the line gets there, and goes the same way.
          float k = clamp((uShown.y - part) * 14.0, 0.0, 1.0) * clamp((part - uShown.x) * 14.0, 0.0, 1.0);
          float thin = pow(clamp(-(modelViewMatrix * vec4(position, 1.0)).z / ${NEAR}, 0.02, 1.0), 0.75);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position + off * thin * k * (1.0 + 0.7 * sin(3.14159 * k)), 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision mediump float;
        out vec4 color;
        void main() { color = vec4(0.949, 0.376, 0.047, 1.0); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** The part of the way that is there, each 0 … 1. */
  show(from: number, to: number) {
    this.mesh.material.uniforms.uShown.value.set(from, to);
    this.mesh.visible = to > from && from < 1;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
