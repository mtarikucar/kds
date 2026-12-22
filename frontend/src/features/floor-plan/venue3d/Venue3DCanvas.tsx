import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FloorZoneKind, TableStatus, type FloorPlanTable, type FloorZone } from '../../../types';
import { placeZones, type PlacedZone } from './building';
import { useArrivalStore } from '../../arrival/arrivalStore';
import type { AlertKind } from '../venueAlerts';
import { FrameMeter, judge, type Quality } from './frameMeter';
import { buildChair, buildZoneModel, fitDistance, floorSurface, type TableModel, type UpperWall } from './venueModel';

const STATUS_COLOR: Record<TableStatus, string> = {
  [TableStatus.AVAILABLE]: '#10b981',
  [TableStatus.OCCUPIED]: '#ef4444',
  [TableStatus.RESERVED]: '#f59e0b',
};
/** The slice of drei's OrbitControls the camera rig drives. */
interface OrbitLike {
  target: THREE.Vector3;
  maxDistance: number;
  update: () => void;
}

const SELECTED = '#0ea5e9';

const FOV = 32;
/** Smallest height of a table's number badge on screen. */
const PILL_PIXELS = 38;
const VIEW_DIRECTION = new THREE.Vector3(0.45, 0.95, 1);

export interface Venue3DProps {
  zones: FloorZone[];
  /** One zone, or null for the whole building. */
  focusZoneId: string | null;
  selectedIds?: ReadonlySet<string>;
  /** Call sign to float above a table, by table id. */
  alerts?: ReadonlyMap<string, AlertKind>;
  onTableClick?: (table: FloorPlanTable) => void;
  /** Called when the graphics context is lost and the view cannot go on. */
  onFail?: () => void;
  /** Called when even the light version crawls on this device. */
  onSlow?: () => void;
}

/** What this device turned out to manage; the next 3D view starts there. */
let deviceQuality: Quality = 'full';

/** Number pill (and open-order badge) drawn once per distinct look. */
function drawPill(text: string, color: string, badge: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const label = text.length > 6 ? `${text.slice(0, 5)}…` : text;
  g.font = `700 ${label.length > 3 ? 42 : 56}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = Math.min(172, Math.max(84, g.measureText(label).width + 44));
  g.fillStyle = color;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 7;
  g.beginPath();
  g.roundRect(96 - w / 2, 30, w, 78, 39);
  g.fill();
  g.stroke();
  g.fillStyle = '#ffffff';
  g.fillText(label, 96, 72);
  if (badge > 0) {
    g.beginPath();
    g.arc(96 + w / 2 - 6, 32, 25, 0, Math.PI * 2);
    g.fillStyle = '#1e293b';
    g.fill();
    g.lineWidth = 5;
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = '700 30px system-ui, sans-serif';
    g.fillText(badge > 9 ? '9+' : String(badge), 96 + w / 2 - 6, 34);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function drawSign(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const g = canvas.getContext('2d')!;
  g.font = '600 46px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = Math.min(504, g.measureText(text).width + 48);
  g.fillStyle = 'rgba(15,23,42,0.82)';
  g.beginPath();
  g.roundRect(256 - w / 2, 8, w, 80, 22);
  g.fill();
  g.fillStyle = '#ffffff';
  g.fillText(text, 256, 50, 460);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A texture that is redrawn when its inputs change and freed when replaced. */
function useTexture(make: () => THREE.CanvasTexture, deps: unknown[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const texture = useMemo(make, deps);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

/**
 * A sprite that stays readable: it grows with distance so that it covers at
 * least `pixels` on screen, between `min` and `max` metres high, standing on
 * `foot`.
 */
function useReadable(pixels: number, min: number, max: number, aspect: number, foot: number) {
  const ref = useRef<THREE.Sprite>(null);
  const at = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    if (!ref.current) return;
    const distance = ref.current.getWorldPosition(at).distanceTo(camera.position);
    const metresPerPixel = (2 * distance * Math.tan((FOV * Math.PI) / 360)) / Math.max(1, size.height);
    const h = Math.min(max, Math.max(min, pixels * metresPerPixel));
    ref.current.scale.set(h * aspect, h, 1);
    ref.current.position.y = foot + h / 2;
  }, -1);
  return ref;
}

/**
 * Number above a table. It never gets too small to read: far away it grows,
 * up to a point. In the whole-building view the storey above hides it instead
 * of letting it shine through.
 */
function Pill({ table, color, far }: { table: FloorPlanTable; color: string; far: boolean }) {
  const map = useTexture(() => drawPill(table.number, color, table.activeOrderCount), [table.number, color, table.activeOrderCount]);
  const ref = useReadable(PILL_PIXELS, 0.64, 1.7, 1.5, 1);
  return (
    <sprite ref={ref} renderOrder={10}>
      <spriteMaterial map={map} depthTest={far} depthWrite={false} transparent toneMapped={false} />
    </sprite>
  );
}

/** 24 x 24 line icons (lucide): clipboard with a tick, receipt, bell. */
const CALL_ICON: Record<AlertKind, string> = {
  order: 'M9 2h6v4H9z M15 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2 M9 14l2 2 4-4',
  bill: 'M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z M8 8h8 M8 12h8',
  waiter: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0',
};

function drawCall(kind: AlertKind): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f59e0b';
  g.strokeStyle = '#ffffff';
  g.lineWidth = 7;
  g.beginPath();
  g.arc(64, 54, 46, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.beginPath();
  g.moveTo(48, 98);
  g.lineTo(64, 122);
  g.lineTo(80, 98);
  g.fill();
  g.translate(64 - 27, 54 - 27);
  g.scale(2.25, 2.25);
  g.lineWidth = 2.2;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.stroke(new Path2D(CALL_ICON[kind]));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Call sign bouncing above a waiting table. It stands still on weak devices. */
function Call({ kind, still }: { kind: AlertKind; still: boolean }) {
  const map = useTexture(() => drawCall(kind), [kind]);
  const { invalidate } = useThree();
  const ref = useRef<THREE.Sprite>(null);
  const at = useMemo(() => new THREE.Vector3(), []);
  const calm = still || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (calm) return;
    // 20 frames a second is plenty for a bounce and leaves the till its power.
    const timer = setInterval(() => !document.hidden && invalidate(), 50);
    return () => clearInterval(timer);
  }, [calm, invalidate]);
  useFrame(({ camera, size }) => {
    if (!ref.current) return;
    const distance = ref.current.getWorldPosition(at).distanceTo(camera.position);
    const perPixel = (2 * distance * Math.tan((FOV * Math.PI) / 360)) / Math.max(1, size.height);
    const h = Math.min(1.9, Math.max(0.72, 42 * perPixel));
    // The number pill below grows the same way; stand on top of it.
    const pill = Math.min(1.7, Math.max(0.64, PILL_PIXELS * perPixel));
    const bounce = calm ? 0 : Math.abs(Math.sin(performance.now() / 280)) * h * 0.3;
    ref.current.scale.set(h, h, 1);
    ref.current.position.y = 1 + pill * 0.8 + h / 2 + bounce;
  }, -1);
  return (
    <sprite ref={ref} renderOrder={11}>
      <spriteMaterial map={map} depthTest={false} depthWrite={false} transparent toneMapped={false} />
    </sprite>
  );
}

function Sign({ text, at }: { text: string; at: [number, number, number] }) {
  const map = useTexture(() => drawSign(text), [text]);
  const ref = useReadable(24, 0.36, 0.8, 512 / 96, at[1]);
  return (
    <sprite ref={ref} position={at} renderOrder={9}>
      <spriteMaterial map={map} depthTest={false} transparent toneMapped={false} />
    </sprite>
  );
}

function TableMarker({ model, selected, far, call, still, onClick }: { model: TableModel; selected: boolean; far: boolean; call?: AlertKind; still: boolean; onClick?: (t: FloorPlanTable) => void }) {
  const { table, width, depth, round } = model;
  const color = STATUS_COLOR[table.status] ?? STATUS_COLOR[TableStatus.AVAILABLE];
  const pad = 0.42;
  const busy = table.status === TableStatus.OCCUPIED;
  const plates = busy ? Math.min(4, table.capacity) : 0;
  return (
    <group position={[model.x, 0, model.z]} rotation={[0, -model.angle, 0]}>
      {/* status light on the floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.022, 0]}>
        {round ? <circleGeometry args={[Math.min(width, depth) / 2 + pad, 32]} /> : <planeGeometry args={[width + 2 * pad, depth + 2 * pad]} />}
        <meshBasicMaterial color={selected ? SELECTED : color} transparent opacity={selected ? 0.75 : busy ? 0.5 : 0.32} depthWrite={false} toneMapped={false} />
      </mesh>
      {Array.from({ length: plates }, (_, i) => {
        const a = (i * 2 * Math.PI) / plates;
        return (
          <mesh key={i} position={[Math.sin(a) * width * 0.28, 0.775, Math.cos(a) * depth * 0.28]}>
            <cylinderGeometry args={[0.1, 0.07, 0.02, 16]} />
            <meshStandardMaterial color="#fffdf8" roughness={0.4} />
          </mesh>
        );
      })}
      <Pill table={table} color={selected ? SELECTED : color} far={far} />
      {call && <Call kind={call} still={still} />}
      {/* generous invisible target: table, chairs and pill */}
      <mesh
        visible={false}
        position={[0, 0.7, 0]}
        onClick={(e) => {
          e.stopPropagation();
          // `delta` is how far the pointer travelled: a camera drag is no tap.
          if (e.delta < 8) onClick?.(table);
        }}
        onPointerOver={(e) => {
          if (onClick) (e.nativeEvent.target as HTMLElement).style.cursor = 'pointer';
        }}
        onPointerOut={(e) => {
          (e.nativeEvent.target as HTMLElement).style.cursor = '';
        }}
      >
        <boxGeometry args={[width + 2 * pad, 1.4, depth + 2 * pad]} />
        <meshBasicMaterial />
      </mesh>
    </group>
  );
}

const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
const glass = new THREE.MeshStandardMaterial({ color: '#bfe6e6', transparent: true, opacity: 0.22, roughness: 0.05, depthWrite: false });

function Upper({ wall }: { wall: UpperWall }) {
  const ref = useRef<THREE.Group>(null);
  // Walls between the camera and the room open up as the camera goes round.
  useFrame(({ camera }) => {
    if (!ref.current) return;
    const view = camera.getWorldDirection(new THREE.Vector3());
    const l = Math.hypot(view.x, view.z) || 1;
    ref.current.visible = (-view.x * wall.outward[0] - view.z * wall.outward[1]) / l < 0.12;
  }, -1);
  return (
    <group ref={ref}>
      {wall.geometry && <mesh geometry={wall.geometry} material={paint} castShadow receiveShadow dispose={null} />}
      {wall.glass && <mesh geometry={wall.glass} material={glass} dispose={null} />}
    </group>
  );
}

function Zone({
  placed, y, hasAbove, lowWalls, light, selectedIds, alerts, onTableClick,
}: {
  placed: PlacedZone;
  y: number;
  hasAbove: boolean;
  lowWalls: boolean;
  light: boolean;
  selectedIds?: ReadonlySet<string>;
  alerts?: ReadonlyMap<string, AlertKind>;
  onTableClick?: (t: FloorPlanTable) => void;
}) {
  const { zone } = placed;
  // Live status changes arrive as whole new plans every few seconds. Rebuild
  // the meshes only when something with a shape changed.
  const shapeKey = JSON.stringify([
    zone.canvasWidth, zone.canvasHeight, zone.unitsPerMeter, zone.wallHeight, zone.theme,
    zone.elements.map((e) => [e.type, e.x, e.y, e.width, e.height, e.rotation, e.label, e.style?.fill, e.style?.height]),
    zone.tables.map((t) => [t.id, t.posX, t.posY, t.width, t.height, t.rotation, t.tableShape, t.capacity]),
  ]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const model = useMemo(() => buildZoneModel(zone, { hasAbove, lowWalls }), [shapeKey, hasAbove, lowWalls]);
  useEffect(() => () => model.dispose(), [model]);
  const furniture = zone.theme?.furniture;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const chair = useMemo(() => buildChair(zone), [furniture]);
  useEffect(() => () => chair.dispose(), [chair]);

  const chairs = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!chairs.current) return;
    model.chairs.forEach((m, i) => chairs.current!.setMatrixAt(i, m));
    chairs.current.instanceMatrix.needsUpdate = true;
    chairs.current.computeBoundingSphere();
  }, [model, chair]);

  const material = zone.theme?.floor ?? (zone.kind === FloorZoneKind.OUTDOOR ? 'STONE' : 'WOOD');
  const surface = useMemo(() => {
    const { texture, size } = floorSurface(material);
    const t = texture.clone();
    t.repeat.set(model.width / size, model.depth / size);
    return t;
  }, [material, model.width, model.depth]);
  useEffect(() => () => surface.dispose(), [surface]);

  const live = new Map(zone.tables.map((t) => [t.id, t]));
  return (
    <group position={[placed.x, y, placed.y]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[model.width / 2, 0, model.depth / 2]} receiveShadow>
        <planeGeometry args={[model.width, model.depth]} />
        <meshStandardMaterial map={surface} roughness={0.7} />
      </mesh>
      {model.base && <mesh geometry={model.base} material={paint} castShadow receiveShadow dispose={null} />}
      {model.uppers.map((w, i) => <Upper key={i} wall={w} />)}
      {model.chairs.length > 0 && (
        <instancedMesh
          key={`${model.chairs.length}-${furniture ?? ''}`}
          ref={chairs}
          args={[chair, paint, model.chairs.length]}
          castShadow
          receiveShadow
        />
      )}
      {model.tables.map((m) => {
        const table = live.get(m.table.id) ?? m.table;
        return (
          <TableMarker
            key={table.id}
            model={{ ...m, table }}
            selected={selectedIds?.has(table.id) ?? false}
            far={lowWalls}
            call={alerts?.get(table.id)}
            still={light}
            onClick={onTableClick}
          />
        );
      })}
      {!lowWalls && model.signs.map((s, i) => <Sign key={i} text={s.text} at={s.at} />)}
    </group>
  );
}

/** Soft studio light for reflections, generated locally (no download). */
function Environment() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const target = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = target.texture;
    scene.environmentIntensity = 0.45;
    return () => {
      scene.environment = null;
      target.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** Frames the shown zones whenever they, or the shape of the view, change. */
function CameraRig({ center, size, viewKey }: { center: THREE.Vector3; size: THREE.Vector3; viewKey: string }) {
  const { camera, controls, size: view, invalidate } = useThree();
  const move = useRef<{ from: THREE.Vector3; to: THREE.Vector3; aimFrom: THREE.Vector3; aimTo: THREE.Vector3; t: number } | null>(null);
  const first = useRef(true);
  const portrait = view.width / Math.max(1, view.height);

  useEffect(() => {
    const orbit = controls as unknown as OrbitLike | null;
    if (!orbit) return;
    const distance = fitDistance(size, VIEW_DIRECTION, FOV, portrait) * 1.06;
    const to = VIEW_DIRECTION.clone().normalize().multiplyScalar(distance).add(center);
    orbit.maxDistance = distance * 2.2;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (first.current || calm) {
      first.current = false;
      camera.position.copy(to);
      orbit.target.copy(center);
      orbit.update();
    } else {
      move.current = { from: camera.position.clone(), to, aimFrom: orbit.target.clone(), aimTo: center.clone(), t: 0 };
    }
    invalidate();
    // The key stands for centre and size; fresh vectors of equal value must not
    // throw the operator's own camera angle away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey, portrait, controls]);

  useFrame((_, delta) => {
    const m = move.current;
    const orbit = controls as unknown as OrbitLike | null;
    if (!m || !orbit) return;
    m.t = Math.min(1, m.t + Math.min(delta, 0.05) / 0.6);
    const k = 1 - Math.pow(1 - m.t, 3);
    camera.position.lerpVectors(m.from, m.to, k);
    orbit.target.lerpVectors(m.aimFrom, m.aimTo, k);
    orbit.update();
    if (m.t >= 1) move.current = null;
    invalidate();
  });
  return null;
}

function ContextGuard({ onFail }: { onFail?: () => void }) {
  const { gl } = useThree();
  useEffect(() => {
    const canvas = gl.domElement;
    const lost = () => onFail?.();
    canvas.addEventListener('webglcontextlost', lost);
    return () => canvas.removeEventListener('webglcontextlost', lost);
  }, [gl, onFail]);
  return null;
}

/**
 * Times a short run of frames once the scene has settled. A software-rendered
 * or worn-out till can draw 3D and still be useless in it; only the clock
 * tells.
 */
function FrameProbe({ onDone }: { onDone: (msPerFrame: number) => void }) {
  const { invalidate } = useThree();
  const meter = useRef<FrameMeter | null>(null);
  // An arrival flight draws a whole city on the same graphics chip.
  const busy = useArrivalStore((s) => !!s.flight);
  useEffect(() => {
    if (busy) return;
    const timer = setTimeout(() => {
      meter.current = new FrameMeter();
      invalidate();
    }, 700);
    return () => clearTimeout(timer);
  }, [invalidate, busy]);
  useFrame(() => {
    const m = meter.current;
    if (!m) return;
    const result = m.tick(performance.now(), document.hidden);
    if (result === null) invalidate();
    else {
      meter.current = null;
      onDone(result);
    }
  });
  return null;
}

/** The 3D venue. Loaded on demand (three.js is heavy): use `Venue3D` instead. */
export default function Venue3DCanvas({ zones, focusZoneId, selectedIds, alerts, onTableClick, onFail, onSlow }: Venue3DProps) {
  const [quality, setQuality] = useState<Quality>(deviceQuality);
  const light = quality === 'light';
  const placed = useMemo(() => placeZones(zones), [zones]);
  const focused = focusZoneId ? placed.filter((p) => p.zone.id === focusZoneId) : [];
  const shown = focused.length ? focused : placed;
  const whole = shown.length > 1;
  const levels = [...new Set(placed.map((p) => p.zone.level))].sort((a, b) => a - b);
  // Pull the storeys apart far enough to look into each one from the camera.
  const gap = Math.max(2.4, 0.5 * Math.max(0, ...placed.map((p) => p.depth)));
  const heightOf = (p: PlacedZone) => (whole ? p.elevation + levels.indexOf(p.zone.level) * gap : 0);
  const at = (p: PlacedZone): PlacedZone => (whole ? p : { ...p, x: 0, y: 0 });

  // The light's target has to be in the scene, or it stays at the origin.
  const sunTarget = useMemo(() => new THREE.Object3D(), []);

  const box = new THREE.Box3();
  for (const p of shown) {
    const o = at(p);
    const y = heightOf(p);
    box.expandByPoint(new THREE.Vector3(o.x, y, o.y));
    box.expandByPoint(new THREE.Vector3(o.x + p.width, y + (whole ? 1.4 : 2.2), o.y + p.depth));
  }
  if (box.isEmpty()) box.set(new THREE.Vector3(), new THREE.Vector3(8, 2, 6));
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = size.length() / 2 + 1;
  const viewKey = `${focused.length ? focusZoneId : 'all'}:${[...center.toArray(), ...size.toArray()].map((n) => n.toFixed(1)).join()}`;

  return (
    <Canvas
      shadows
      frameloop="demand"
      dpr={light ? 1 : [1, 1.75]}
      camera={{ fov: FOV, near: 0.5, far: 1200, position: [10, 18, 20] }}
      style={{ background: 'linear-gradient(#f8efe6, #e7d9cc)', touchAction: 'none' }}
    >
      <Environment />
      <ContextGuard onFail={onFail} />
      <FrameProbe
        key={quality}
        onDone={(ms) => {
          const verdict = judge(quality, ms);
          if (verdict === 'lighten') setQuality((deviceQuality = 'light'));
          else if (verdict === 'give-up') onSlow?.();
        }}
      />
      <hemisphereLight args={['#fff6ea', '#c9a58a', 0.9]} />
      <primitive object={sunTarget} position={center} />
      <directionalLight
        key={radius.toFixed(0)}
        position={[center.x - radius * 0.7, center.y + radius * 1.5, center.z + radius]}
        target={sunTarget}
        color="#fff0d8"
        intensity={2.6}
        castShadow={!light}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.04}
      >
        <orthographicCamera attach="shadow-camera" args={[-radius, radius, radius, -radius, 0.1, radius * 4]} />
      </directionalLight>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, box.min.y - 0.27, center.z]} receiveShadow>
        <planeGeometry args={[radius * 8, radius * 8]} />
        <shadowMaterial opacity={0.18} />
      </mesh>
      {shown.map((p) => (
        <Zone
          key={p.zone.id}
          placed={at(p)}
          y={heightOf(p)}
          hasAbove={levels.some((l) => l > p.zone.level)}
          lowWalls={whole}
          light={light}
          selectedIds={selectedIds}
          alerts={alerts}
          onTableClick={onTableClick}
        />
      ))}
      <OrbitControls makeDefault enableDamping={false} minDistance={3} maxPolarAngle={1.45} />
      <CameraRig center={center} size={size} viewKey={viewKey} />
    </Canvas>
  );
}
