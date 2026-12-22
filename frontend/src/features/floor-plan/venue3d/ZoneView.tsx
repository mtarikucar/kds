import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { FloorZoneKind, TableStatus, type FloorPlanTable, type FloorZone } from '../../../types';
import type { AlertKind } from '../venueAlerts';
import type { ZoneMode } from './arrange';
import { WALL_CUT } from './building';
import { Crowd } from './figures';
import { warmed } from './glow';
import { CALL_COLOR, SELECTED, STATUS_COLOR, drawCall, drawName, drawPill, drawSign, type Label } from './labels';
import { ZoneLife, takenSeats } from './life';
import type { Spot } from './nav';
import { lightSpot } from './city';
import {
  Batch, block, buildChair, buildTableware, buildZoneModel, contactShade, floorSurface,
  type TableModel, type UpperWall, type ZoneModel,
} from './venueModel';

export const FOV = 32;

/** What the whole scene shares from frame to frame. */
export interface Air {
  /** 0 in daylight, 1 in the evening. */
  evening: number;
  /** Seconds the scene has been running; stands still when nothing may move. */
  time: number;
  /** Length of this frame, seconds. */
  dt: number;
  /** Seen from so far away that there is no room for words above the tables. */
  far: boolean;
}

export interface TableEvents {
  selectedIds?: ReadonlySet<string>;
  alerts?: ReadonlyMap<string, AlertKind>;
  /** Words for the bubble of a calling table; an icon alone without them. */
  callText?: Partial<Record<AlertKind, string>>;
  onTableClick?: (table: FloorPlanTable) => void;
}

const paint = warmed(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
const glass = new THREE.MeshStandardMaterial({ color: '#bfe6e6', transparent: true, opacity: 0.24, roughness: 0.05, depthWrite: false, emissive: '#ffb469', emissiveIntensity: 0 });
const bulb = new THREE.MeshBasicMaterial({ color: '#ffe3b0', toneMapped: false });
const bulbShape = new THREE.SphereGeometry(1, 10, 8);

/** Frees a label's texture when it is replaced. Redraws once the font is in. */
let fontReady = false;
const waiting = new Set<() => void>();
if (typeof document !== 'undefined') {
  document.fonts?.load?.('800 40px Gabarito').then(() => {
    fontReady = true;
    waiting.forEach((redraw) => redraw());
  }).catch(() => undefined);
}
function useLabel(make: () => Label, deps: unknown[]): Label {
  const { invalidate } = useThree();
  const [font, setFont] = useState(fontReady);
  useEffect(() => {
    if (font) return;
    const redraw = () => setFont(true);
    if (fontReady) redraw();
    waiting.add(redraw);
    return () => void waiting.delete(redraw);
  }, [font]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const l = useMemo(make, [...deps, font]);
  useEffect(() => {
    invalidate();
    return () => l.texture.dispose();
  }, [l, invalidate]);
  return l;
}

const spot = new THREE.Vector3();
/** Metres that one pixel covers at the place of `o`. */
function metresPerPixel(o: THREE.Object3D, camera: THREE.Camera, height: number): number {
  return (2 * o.getWorldPosition(spot).distanceTo(camera.position) * Math.tan((FOV * Math.PI) / 360)) / Math.max(1, height);
}
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Number and call bubble above a table. They never get too small to read: far
 * away they grow, up to a point. In the whole-building view the storey above
 * hides them instead of letting them shine through.
 */
function TableLabels({ table, selected, hidden, call, text, air }: {
  table: FloorPlanTable; selected: boolean; hidden: boolean; call?: AlertKind; text?: string; air: Air;
}) {
  const { number, status, activeOrderCount } = table;
  const pill = useLabel(() => drawPill({ number, status, activeOrderCount }, selected), [number, status, activeOrderCount, selected]);
  const pillRef = useRef<THREE.Sprite>(null);
  const callRef = useRef<THREE.Sprite>(null);
  useFrame(({ camera, size }) => {
    if (!pillRef.current) return;
    const px = metresPerPixel(pillRef.current, camera, size.height);
    const h = clamp(38 * px, 0.6, 1.7);
    const foot = 1.12;
    pillRef.current.scale.set(h * pill.aspect, h, 1);
    pillRef.current.position.y = foot + h / 2;
    const bubble = callRef.current;
    if (!bubble) return;
    const { words, sign } = bubble.userData as { words: Label; sign: Label };
    const l = air.far ? sign : words;
    bubble.material.map = l.texture;
    const b = clamp(46 * px, 0.72, 2);
    const bounce = Math.abs(Math.sin(air.time * 3.4)) * b * 0.22;
    bubble.scale.set(b * l.aspect, b, 1);
    bubble.position.y = foot + h * 0.86 + b / 2 + bounce;
  }, -1);
  return (
    <>
      <sprite ref={pillRef} renderOrder={10}>
        <spriteMaterial map={pill.texture} depthTest={hidden} depthWrite={false} transparent toneMapped={false} fog={false} />
      </sprite>
      {call && <CallBubble kind={call} text={text} spriteRef={callRef} />}
    </>
  );
}

function CallBubble({ kind, text, spriteRef }: { kind: AlertKind; text?: string; spriteRef: React.RefObject<THREE.Sprite> }) {
  const words = useLabel(() => drawCall(kind, text), [kind, text]);
  const sign = useLabel(() => drawCall(kind), [kind]);
  return (
    <sprite ref={spriteRef} renderOrder={12} userData={{ words, sign }}>
      <spriteMaterial map={words.texture} depthTest={false} depthWrite={false} transparent toneMapped={false} fog={false} />
    </sprite>
  );
}

function Sign({ text, at }: { text: string; at: [number, number, number] }) {
  const l = useLabel(() => drawSign(text), [text]);
  const ref = useRef<THREE.Sprite>(null);
  useFrame(({ camera, size }) => {
    if (!ref.current) return;
    const h = clamp(22 * metresPerPixel(ref.current, camera, size.height), 0.32, 0.8);
    ref.current.scale.set(h * l.aspect, h, 1);
    ref.current.position.y = at[1] + h / 2;
  }, -1);
  return (
    <sprite ref={ref} position={at} renderOrder={9}>
      <spriteMaterial map={l.texture} depthTest={false} depthWrite={false} transparent toneMapped={false} fog={false} />
    </sprite>
  );
}

const PAD = 0.46;

/** Status light on the floor around every table: one draw call for all of them. */
const ringMaterial = () => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -4,
  uniforms: { uTime: { value: 0 } },
  vertexShader: /* glsl */ `
    attribute vec3 iTone;
    attribute vec4 iForm; // half width, half depth, corner radius, strength
    attribute float iCall;
    varying vec2 vAt; varying vec3 vTone; varying vec4 vForm; varying float vCall;
    void main() {
      vTone = iTone; vForm = iForm; vCall = iCall;
      vAt = position.xz * (iForm.xy + 1.1);
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(vAt.x, 0.0, vAt.y, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    varying vec2 vAt; varying vec3 vTone; varying vec4 vForm; varying float vCall;
    void main() {
      vec2 q = abs(vAt) - vForm.xy + vForm.z;
      float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - vForm.z;
      float w = fwidth(d);
      float line = 1.0 - smoothstep(0.035, 0.035 + max(w, 0.012), abs(d + 0.035));
      float body = 1.0 - smoothstep(-w, w, d);
      float halo = exp(-max(d, 0.0) * 7.0) * (1.0 - body);
      float p = fract(uTime * 0.7);
      float wave = vCall * (1.0 - smoothstep(0.02, 0.07 + w, abs(d - p * 0.95))) * (1.0 - p);
      float a = max(max(line * 0.95, body * (0.16 + 0.34 * vForm.w)), max(halo * (0.18 + 0.34 * vForm.w), wave));
      gl_FragColor = vec4(mix(vTone, vec3(1.0), line * 0.18), a);
      #include <colorspace_fragment>
    }`,
});
const tile = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);

function Rings({ tables, selectedIds, alerts, hovered, air }: { tables: TableModel[]; hovered: string | null; air: Air } & Pick<TableEvents, 'selectedIds' | 'alerts'>) {
  const material = useMemo(ringMaterial, []);
  const mesh = useMemo(() => {
    const g = tile.clone();
    const n = Math.max(1, tables.length);
    g.setAttribute('iTone', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('iForm', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
    g.setAttribute('iCall', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
    const m = new THREE.InstancedMesh(g, material, n);
    m.count = tables.length;
    m.frustumCulled = false;
    m.renderOrder = 1;
    m.raycast = () => undefined;
    return m;
  }, [material, tables.length]);
  useEffect(() => () => {
    mesh.geometry.dispose();
    mesh.dispose();
  }, [mesh]);
  useEffect(() => () => material.dispose(), [material]);
  useLayoutEffect(() => {
    const { iTone, iForm, iCall } = mesh.geometry.attributes;
    const helper = new THREE.Object3D();
    const tone = new THREE.Color();
    tables.forEach((m, i) => {
      const { table } = m;
      const selected = selectedIds?.has(table.id);
      const call = alerts?.get(table.id);
      tone.set(selected ? SELECTED : call ? CALL_COLOR[call] : STATUS_COLOR[table.status] ?? STATUS_COLOR[TableStatus.AVAILABLE]);
      iTone.setXYZ(i, tone.r, tone.g, tone.b);
      const w = m.width / 2 + PAD;
      const d = m.depth / 2 + PAD;
      const r = m.round ? Math.min(w, d) : 0.34;
      const strong = selected || call ? 1 : hovered === table.id ? 0.9 : table.status === TableStatus.OCCUPIED ? 0.55 : table.status === TableStatus.RESERVED ? 0.45 : 0.12;
      iForm.setXYZW(i, m.round ? r : w, m.round ? r : d, r, strong);
      iCall.setX(i, call ? 1 : 0);
      helper.position.set(m.x, 0.03, m.z);
      helper.rotation.set(0, -m.angle, 0);
      helper.updateMatrix();
      mesh.setMatrixAt(i, helper.matrix);
    });
    iTone.needsUpdate = iForm.needsUpdate = iCall.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
  }, [mesh, tables, selectedIds, alerts, hovered]);
  useFrame(() => {
    material.uniforms.uTime.value = air.time;
  }, -1);
  return <primitive object={mesh} />;
}

let ware: ReturnType<typeof buildTableware> | null = null;

/** Plates where people eat, flowers on free tables, a card on reserved ones. */
function Tableware({ tables, light }: { tables: TableModel[]; light: boolean }) {
  const parts = useMemo(() => {
    ware ??= buildTableware();
    const seats = tables.reduce((n, t) => n + t.seats.length, 0);
    const make = (g: THREE.BufferGeometry, n: number) => {
      const m = new THREE.InstancedMesh(g, paint, Math.max(1, n));
      m.castShadow = false;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.raycast = () => undefined;
      return m;
    };
    return { settings: ware.settings.map((g) => make(g, seats)), vase: make(ware.vase, tables.length), card: make(ware.card, tables.length) };
    // Only the number of seats and tables sizes the buffers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables.length, tables.reduce((n, t) => n + t.seats.length, 0)]);
  useEffect(() => () => [...parts.settings, parts.vase, parts.card].forEach((m) => m.dispose()), [parts]);
  useLayoutEffect(() => {
    const helper = new THREE.Object3D();
    const count = new Map<THREE.InstancedMesh, number>();
    const add = (m: THREE.InstancedMesh, x: number, z: number, turn: number) => {
      const n = count.get(m) ?? 0;
      helper.position.set(x, 0, z);
      helper.rotation.set(0, turn, 0);
      helper.updateMatrix();
      m.setMatrixAt(n, helper.matrix);
      count.set(m, n + 1);
    };
    for (const t of tables) {
      const { table } = t;
      if (table.status === TableStatus.OCCUPIED && table.activeOrderCount > 0) {
        takenSeats({ id: table.id, seats: t.seats }, table.capacity).forEach((s, i) => {
          // From the chair onto the table top: 17 cm in from its edge.
          const cos = Math.cos(t.angle);
          const sin = Math.sin(t.angle);
          const dx = s.x - t.x;
          const dz = s.z - t.z;
          let u = dx * cos + dz * sin;
          let v = -dx * sin + dz * cos;
          if (t.round) {
            const k = Math.max(0.1, Math.min(t.width, t.depth) / 2 - 0.17) / (Math.hypot(u, v) || 1);
            u *= k;
            v *= k;
          } else {
            u = clamp(u, 0.17 - t.width / 2, t.width / 2 - 0.17);
            v = clamp(v, 0.17 - t.depth / 2, t.depth / 2 - 0.17);
          }
          add(parts.settings[(i + table.number.length) % parts.settings.length], t.x + u * cos - v * sin, t.z + u * sin + v * cos, s.heading + Math.PI);
        });
      } else if (table.status === TableStatus.RESERVED) add(parts.card, t.x, t.z, -t.angle);
      else if (table.status === TableStatus.AVAILABLE) add(parts.vase, t.x, t.z, -t.angle);
    }
    for (const m of [...parts.settings, parts.vase, parts.card]) {
      m.count = count.get(m) ?? 0;
      m.instanceMatrix.needsUpdate = true;
    }
  }, [parts, tables]);
  if (light) return null;
  return (
    <>
      {[...parts.settings, parts.vase, parts.card].map((m, i) => <primitive key={i} object={m} />)}
    </>
  );
}

/** The people of the zone. `still`: seated guests only, and nobody moves. */
function People({ zone, model, alerts, still, doorway, air }: { zone: FloorZone; model: ZoneModel; still: boolean; doorway?: Spot | null; air: Air } & Pick<TableEvents, 'alerts'>) {
  const life = useMemo(
    () => new ZoneLife(zone, model.tables.map((t) => ({ id: t.table.id, x: t.x, z: t.z, seats: t.seats })), still, doorway),
    // The model is rebuilt whenever something in the zone changes shape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, still, doorway?.join()],
  );
  const crowd = useMemo(() => new Crowd(Math.max(1, life.capacity), true), [life]);
  useEffect(() => () => crowd.dispose(), [crowd]);
  useLayoutEffect(() => {
    life.sync(zone.tables, alerts);
    if (still) life.update(0.5);
    crowd.draw(life.figures);
  }, [life, crowd, zone.tables, alerts, still]);
  useFrame(() => {
    if (still || air.dt === 0) return;
    life.update(Math.min(air.dt, 0.1));
    crowd.draw(life.figures);
  }, -1);
  return <primitive object={crowd.mesh} />;
}

const view = new THREE.Vector3();
/** Does a wall stand between the camera and the room? */
function faces(camera: THREE.Camera, outward: [number, number]): boolean {
  camera.getWorldDirection(view);
  const l = Math.hypot(view.x, view.z) || 1;
  return (-view.x * outward[0] - view.z * outward[1]) / l >= 0.12;
}

/** Walls in front of the room sink as the camera goes round, and rise again. */
function useWallHeight(outward: [number, number], mode: ZoneMode, air: Air) {
  const ref = useRef<THREE.Group>(null);
  const up = useRef<number | null>(null);
  useFrame(({ camera }) => {
    if (!ref.current) return;
    const want = mode === 'closed' ? 1 : mode === 'stacked' ? 0 : faces(camera, outward) ? 0 : 1;
    const now = up.current ?? want;
    // Without a running clock (nothing may move) the wall just jumps.
    up.current = air.dt === 0 ? want : now + (want - now) * (1 - Math.exp(-9 * air.dt));
    if (Math.abs(want - up.current) < 0.004) up.current = want;
    ref.current.visible = up.current > 0.004;
    ref.current.scale.y = Math.max(0.004, up.current);
  }, -1);
  return ref;
}

function Upper({ wall, mode, air }: { wall: UpperWall; mode: ZoneMode; air: Air }) {
  const ref = useWallHeight(wall.outward, mode, air);
  return (
    <group ref={ref} position={[0, WALL_CUT, 0]}>
      {wall.geometry && <mesh geometry={wall.geometry} material={paint} castShadow receiveShadow dispose={null} />}
      {wall.glass && <mesh geometry={wall.glass} material={glass} renderOrder={3} dispose={null} />}
    </group>
  );
}

/** The restaurant's name on top of the back wall; it sinks along with it. */
function NameBoard({ text, board, mode, air, accent }: { text: string; board: NonNullable<ZoneModel['nameBoard']>; mode: ZoneMode; air: Air; accent: string }) {
  const l = useLabel(() => drawName(text), [text]);
  const outward: [number, number] = [-Math.sin(board.angle), -Math.cos(board.angle)];
  const ref = useWallHeight(outward, mode, air);
  const frame = useMemo(() => {
    const b = new Batch(null);
    b.put(block(1, 1, 1), accent, [0, 0, 0]);
    return b.build()!;
  }, [accent]);
  useEffect(() => () => frame.dispose(), [frame]);
  const w = board.width;
  const h = w / 6;
  return (
    <group ref={ref} position={[board.at[0], WALL_CUT, board.at[2]]} rotation={[0, board.angle, 0]}>
      <group position={[0, board.at[1] - WALL_CUT + 0.34 + h / 2, 0]}>
        <mesh geometry={frame} material={paint} scale={[w + 0.3, h + 0.3, 0.2]} castShadow dispose={null} />
        {[-0.36, 0.36].map((k) => (
          <mesh key={k} geometry={frame} material={paint} position={[k * w, -h / 2 - 0.2, 0]} scale={[0.1, 0.4, 0.1]} dispose={null} />
        ))}
        {[0, Math.PI].map((turn) => (
          <mesh key={turn} rotation={[0, turn, 0]} position={[0, 0, turn ? -0.105 : 0.105]}>
            <planeGeometry args={[w, h]} />
            <meshBasicMaterial map={l.texture} toneMapped={false} fog={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Bulbs with their halos, and the pools of light under them in the evening. */
function Lamps({ model, air }: { model: ZoneModel; air: Air }) {
  const { bulbs, tables, lamps } = model;
  const { mesh, halo, pools } = useMemo(() => {
    const helper = new THREE.Object3D();
    const m = new THREE.InstancedMesh(bulbShape, bulb, Math.max(1, bulbs.length));
    m.count = bulbs.length;
    const at = new Float32Array(bulbs.length * 3);
    bulbs.forEach(([x, y, z, r], i) => {
      helper.position.set(x, y, z);
      helper.scale.setScalar(r);
      helper.updateMatrix();
      m.setMatrixAt(i, helper.matrix);
      at.set([x, y, z], i * 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    const size = (bulbs[0]?.[3] ?? 0.05) * 15;
    const h = new THREE.Points(g, new THREE.PointsMaterial({ map: lightSpot(), color: '#ffb45e', size, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    const p = new THREE.InstancedMesh(
      tile, new THREE.MeshBasicMaterial({ map: lightSpot(), color: '#ff9c4a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
      Math.max(1, tables.length),
    );
    p.count = tables.length;
    tables.forEach((t, i) => {
      helper.position.set(t.x, 0.02, t.z);
      helper.scale.set(Math.max(t.width, t.depth) / 2 + 1.3, 1, Math.max(t.width, t.depth) / 2 + 1.3);
      helper.updateMatrix();
      p.setMatrixAt(i, helper.matrix);
    });
    for (const o of [m, h, p]) {
      o.raycast = () => undefined;
      o.frustumCulled = false;
    }
    return { mesh: m, halo: h, pools: p };
  }, [bulbs, tables]);
  useEffect(() => () => {
    mesh.dispose();
    halo.geometry.dispose();
    halo.material.dispose();
    pools.material.dispose();
    pools.dispose();
  }, [mesh, halo, pools]);
  useFrame(() => {
    halo.material.opacity = 0.12 + air.evening * 0.75;
    pools.material.opacity = air.evening * 0.42;
    pools.visible = air.evening > 0.02;
  }, -1);
  return (
    <>
      {lamps && <mesh geometry={lamps} material={paint} dispose={null} />}
      <primitive object={mesh} />
      <primitive object={halo} />
      <primitive object={pools} />
    </>
  );
}

/** Steam over the pots and the coffee machine. */
function Steam({ spots, air }: { spots: ZoneModel['steam']; air: Air }) {
  const points = useMemo(() => {
    const per = 5;
    const at = new Float32Array(spots.length * per * 3);
    const phase = new Float32Array(spots.length * per);
    spots.forEach((s, i) => {
      for (let k = 0; k < per; k++) {
        at.set(s, (i * per + k) * 3);
        phase[i * per + k] = k / per + i * 0.137;
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uMap: { value: lightSpot() }, uScale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aPhase; uniform float uTime; uniform float uScale; varying float vLife;
        void main() {
          vLife = fract(uTime * 0.22 + aPhase);
          vec3 p = position + vec3(sin(uTime * 0.9 + aPhase * 20.0) * 0.07 * vLife, vLife * 0.85, cos(uTime * 0.7 + aPhase * 14.0) * 0.05 * vLife);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = uScale * (0.16 + 0.42 * vLife) / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; varying float vLife;
        void main() { gl_FragColor = vec4(vec3(1.0, 0.97, 0.93), texture2D(uMap, gl_PointCoord).a * 0.34 * sin(vLife * 3.1416)); }`,
    }));
    p.frustumCulled = false;
    p.raycast = () => undefined;
    return p;
  }, [spots]);
  useEffect(() => () => {
    points.geometry.dispose();
    points.material.dispose();
  }, [points]);
  useFrame(({ size, viewport }) => {
    points.material.uniforms.uTime.value = air.time;
    points.material.uniforms.uScale.value = (size.height * viewport.dpr) / (2 * Math.tan((FOV * Math.PI) / 360));
  }, -1);
  return <primitive object={points} />;
}

/** Generous invisible target: table, chairs and number. */
function Target({ model, table, onClick, onHover }: { model: TableModel; table: FloorPlanTable; onClick?: (t: FloorPlanTable) => void; onHover: (id: string | null) => void }) {
  return (
    <mesh
      visible={false}
      position={[0, 0.7, 0]}
      onClick={(e) => {
        e.stopPropagation();
        // `delta` is how far the pointer travelled: a camera drag is no tap.
        if (e.delta < 8) onClick?.(table);
      }}
      onPointerOver={(e) => {
        if (!onClick) return;
        (e.nativeEvent.target as HTMLElement).style.cursor = 'pointer';
        onHover(table.id);
      }}
      onPointerOut={(e) => {
        (e.nativeEvent.target as HTMLElement).style.cursor = '';
        onHover(null);
      }}
    >
      <boxGeometry args={[model.width + 2 * PAD, 1.4, model.depth + 2 * PAD]} />
      <meshBasicMaterial />
    </mesh>
  );
}

interface Props extends TableEvents {
  zone: FloorZone;
  x: number;
  y: number;
  z: number;
  mode: ZoneMode;
  hasAbove: boolean;
  /** Where the room next door opens onto this one. */
  doorway?: Spot | null;
  /** Walls cut low for good: the studio's whole-building view. */
  lowWalls: boolean;
  light: boolean;
  /** People walk, lamps glow, pots steam. */
  alive: boolean;
  name?: string;
  air: Air;
}

export function ZoneView({ zone, x, y, z, mode, hasAbove, doorway, lowWalls, light, alive, name, air, selectedIds, alerts, callText, onTableClick }: Props) {
  // Live status changes arrive as whole new plans every few seconds. Rebuild
  // the meshes only when something with a shape changed.
  const shapeKey = JSON.stringify([
    zone.canvasWidth, zone.canvasHeight, zone.unitsPerMeter, zone.wallHeight, zone.theme, zone.level, zone.kind,
    zone.elements.map((e) => [e.type, e.x, e.y, e.width, e.height, e.rotation, e.label, e.style?.fill, e.style?.height]),
    zone.tables.map((t) => [t.id, t.posX, t.posY, t.width, t.height, t.rotation, t.tableShape, t.capacity]),
  ]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const model = useMemo(() => buildZoneModel(zone, { hasAbove, lowWalls }), [shapeKey, hasAbove, lowWalls]);
  useEffect(() => () => model.dispose(), [model]);
  const furniture = zone.theme?.furniture;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const chair = useMemo(() => buildChair(zone), [furniture, zone.kind]);
  useEffect(() => () => chair.dispose(), [chair]);
  const [hovered, setHovered] = useState<string | null>(null);

  const chairs = useMemo(() => {
    const m = new THREE.InstancedMesh(chair, paint, Math.max(1, model.chairs.length));
    m.count = model.chairs.length;
    model.chairs.forEach((at, i) => m.setMatrixAt(i, at));
    m.castShadow = m.receiveShadow = true;
    m.raycast = () => undefined;
    m.computeBoundingSphere();
    return m;
  }, [chair, model]);
  useEffect(() => () => void chairs.dispose(), [chairs]);

  const material = zone.theme?.floor ?? (zone.kind === FloorZoneKind.OUTDOOR ? 'STONE' : 'WOOD');
  const surface = useMemo(() => {
    const { texture, size } = floorSurface(material);
    const t = texture.clone();
    t.repeat.set(model.width / size, model.depth / size);
    return t;
  }, [material, model.width, model.depth]);
  useEffect(() => () => surface.dispose(), [surface]);
  const floor = useMemo(() => warmed(new THREE.MeshStandardMaterial({ map: surface, color: '#f6e6d3', roughness: 0.62 })), [surface]);
  useEffect(() => () => floor.dispose(), [floor]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shade = useMemo(() => contactShade(zone, model.tables), [model]);
  useEffect(() => () => shade.dispose(), [shade]);
  const roof = useMemo(() => {
    if (mode !== 'closed' || zone.kind === FloorZoneKind.OUTDOOR) return null;
    const b = new Batch(null);
    const { width: w, depth: d } = model;
    b.put(block(w + 0.5, 0.26, d + 0.5), '#cdb29b', [w / 2, zone.wallHeight + 0.11, d / 2]);
    b.put(block(w + 0.7, 0.1, d + 0.7), '#fff3e2', [w / 2, zone.wallHeight + 0.02, d / 2]);
    return b.build();
  }, [mode, zone.kind, zone.wallHeight, model]);
  useEffect(() => () => roof?.dispose(), [roof]);

  // Storeys glide to their place instead of jumping.
  const group = useRef<THREE.Group>(null);
  const height = useRef<number | null>(null);
  useFrame(() => {
    if (!group.current) return;
    const now = height.current ?? y;
    height.current = air.dt === 0 || Math.abs(y - now) < 0.004 ? y : now + (y - now) * (1 - Math.exp(-5 * air.dt));
    group.current.position.y = height.current;
  }, -1);

  // Same furniture, latest status.
  const tables = useMemo(() => {
    const live = new Map(zone.tables.map((t) => [t.id, t]));
    return model.tables.map((m) => ({ ...m, table: live.get(m.table.id) ?? m.table }));
  }, [model, zone.tables]);

  // Under a roof nobody sees the inside.
  const inside = mode !== 'closed' || zone.kind === FloorZoneKind.OUTDOOR;
  const labels = mode !== 'closed';
  return (
    <group ref={group} position={[x, height.current ?? y, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[model.width / 2, 0, model.depth / 2]} material={floor} receiveShadow dispose={null}>
        <planeGeometry args={[model.width, model.depth]} />
      </mesh>
      {model.base && <mesh geometry={model.base} material={paint} castShadow receiveShadow dispose={null} />}
      {model.uppers.map((w, i) => <Upper key={i} wall={w} mode={mode} air={air} />)}
      {roof && <mesh geometry={roof} material={paint} castShadow receiveShadow dispose={null} />}
      {inside && (
        <>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[model.width / 2, 0.012, model.depth / 2]} renderOrder={1}>
            <planeGeometry args={[model.width, model.depth]} />
            <meshBasicMaterial map={shade} transparent depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-2} />
          </mesh>
          <primitive object={chairs} />
          {tables.length > 0 && <Rings tables={tables} selectedIds={selectedIds} alerts={alerts} hovered={hovered} air={air} />}
          <Tableware tables={tables} light={light} />
          <People zone={zone} model={model} alerts={alerts} still={!alive} doorway={doorway} air={air} />
          {mode !== 'stacked' && !lowWalls && <Lamps model={model} air={air} />}
          {alive && !light && <Steam spots={model.steam} air={air} />}
        </>
      )}
      {labels && tables.map((m) => (
        <group key={m.table.id} position={[m.x, 0, m.z]} rotation={[0, -m.angle, 0]}>
          <TableLabels
            table={m.table}
            selected={selectedIds?.has(m.table.id) ?? false}
            hidden={mode === 'stacked'}
            call={alerts?.get(m.table.id)}
            text={(() => {
              const c = alerts?.get(m.table.id);
              return c && callText?.[c];
            })()}
            air={air}
          />
          <Target model={m} table={m.table} onClick={onTableClick} onHover={setHovered} />
        </group>
      ))}
      {name && model.nameBoard && mode === 'open' && <NameBoard text={name} board={model.nameBoard} mode={mode} air={air} accent="#d9512c" />}
      {mode === 'open' && model.signs.map((s, i) => <Sign key={i} text={s.text} at={s.at} />)}
    </group>
  );
}

/** Shared materials follow the evening; called once a frame by the scene. */
export function lightRooms(evening: number) {
  glass.emissiveIntensity = evening * 0.5;
  bulb.color.set('#ffe3b0').multiplyScalar(0.92 + evening * 0.5);
}
