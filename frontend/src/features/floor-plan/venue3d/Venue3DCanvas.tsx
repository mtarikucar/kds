import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FloorZoneKind, type FloorPlanTable, type FloorZone } from '../../../types';
import { useArrivalStore } from '../../arrival/arrivalStore';
import { arrangeStudio, arrangeVenue, type Arrangement, type ShownZone } from './arrange';
import { doorwayInto, placeZones, type PlacedZone } from './building';
import { City, PAVEMENT } from './city';
import { eveningAt } from './daylight';
import { FrameMeter, judge, type Quality } from './frameMeter';
import { frameVenue, type Edges, type Panels } from './framing';
import { roomGlow } from './glow';
import { FOV, ZoneView, lightRooms, type Air, type TableEvents } from './ZoneView';

/** The slice of drei's OrbitControls the camera rig drives. */
interface OrbitLike extends THREE.EventDispatcher<{ start: object; end: object }> {
  target: THREE.Vector3;
  minDistance: number;
  maxDistance: number;
  update: () => void;
}

const STUDIO_DIRECTION = new THREE.Vector3(0.45, 0.95, 1);
/** Lower than the studio: the street and the houses belong to the picture. */
const STREET_DIRECTION = new THREE.Vector3(0.52, 0.82, 1);

export type DayTime = 'auto' | 'day' | 'evening';

export interface Venue3DProps extends TableEvents {
  zones: FloorZone[];
  /** One zone, or null for the whole building. */
  focusZoneId: string | null;
  /** With no zone in focus: every zone of this storey (living venue only). */
  focusLevel?: number | null;
  /**
   * The venue at work in its street: guests, staff, traffic, evening lamps.
   * Without it, a calm model on a plain ground.
   */
  alive?: boolean;
  /** Name for the board on the back wall. */
  name?: string;
  /** Light of the living venue; `auto` follows the clock. */
  dayTime?: DayTime;
  /** Pixels at the edges that are covered by something else. */
  inset?: Partial<Edges>;
  /** Panels in the top corners: the venue keeps clear of them. */
  panels?: Panels;
  /** Called when the graphics context is lost and the view cannot go on. */
  onFail?: () => void;
  /** Called when even the light version crawls on this device. */
  onSlow?: () => void;
}

/** What this device turned out to manage; the next 3D view starts there. */
let deviceQuality: Quality = 'full';

const wantsCalm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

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

const mix = (a: string, b: string) => {
  const from = new THREE.Color(a);
  const to = new THREE.Color(b);
  return (out: THREE.Color, k: number) => out.lerpColors(from, to, k);
};
const LIGHT = {
  sun: mix('#ffedcf', '#98a2ff'),
  sky: mix('#fff3e2', '#7d6cc0'),
  bounce: mix('#d39a76', '#5a2f45'),
  haze: mix('#f6dcc4', '#4b3057'),
  zenith: mix('#9fcbd2', '#1d1638'),
  horizon: mix('#fbe3c9', '#a5566a'),
};

/** Runs the shared clock and turns day into evening. Must come before the rest. */
function Clockwork({ air, alive, calm, dayTime }: { air: Air; alive: boolean; calm: boolean; dayTime: DayTime }) {
  const { scene, gl, invalidate } = useThree();
  const target = useRef(0);
  const first = useRef(true);
  useEffect(() => {
    const read = () => {
      target.current = !alive ? 0 : dayTime === 'auto' ? eveningAt(new Date()) : dayTime === 'evening' ? 1 : 0;
      invalidate();
    };
    read();
    const timer = setInterval(read, 60_000);
    return () => clearInterval(timer);
  }, [alive, dayTime, invalidate]);
  useFrame((_, delta) => {
    air.dt = calm || !alive ? 0 : Math.min(delta, 0.1);
    air.time += air.dt;
    const jump = first.current || air.dt === 0;
    first.current = false;
    air.evening = jump ? target.current : air.evening + (target.current - air.evening) * (1 - Math.exp(-1.6 * air.dt));
    const e = air.evening;
    roomGlow.value = e * 0.34;
    lightRooms(e);
    scene.environmentIntensity = 0.45 - e * 0.31;
    gl.toneMappingExposure = 1 + e * 0.12;
    if (scene.fog) LIGHT.haze(scene.fog.color, e);
  }, -10);
  return null;
}

function Lights({ center, radius, light, alive, air }: { center: THREE.Vector3; radius: number; light: boolean; alive: boolean; air: Air }) {
  // The light's target has to be in the scene, or it stays at the origin.
  const target = useMemo(() => new THREE.Object3D(), []);
  const sun = useRef<THREE.DirectionalLight>(null);
  const sky = useRef<THREE.HemisphereLight>(null);
  useFrame(() => {
    const e = air.evening;
    if (sun.current) {
      LIGHT.sun(sun.current.color, e);
      sun.current.intensity = alive ? 2.85 - e * 2.2 : 2.6;
    }
    if (sky.current && alive) {
      LIGHT.sky(sky.current.color, e);
      LIGHT.bounce(sky.current.groundColor, e);
      sky.current.intensity = 0.95 - e * 0.25;
    }
  }, -5);
  const reach = alive ? Math.max(radius * 1.2, 27) : radius;
  // In the street the sun stands low on the right: long shadows, lit fronts.
  const from: [number, number, number] = alive ? [reach * 1.15, reach * 1.35, reach * 0.95] : [-reach * 0.7, reach * 1.5, reach];
  return (
    <>
      <hemisphereLight ref={sky} args={['#fff6ea', '#c9a58a', 0.9]} />
      <primitive object={target} position={center} />
      <directionalLight
        key={`${alive}${reach.toFixed(0)}`}
        ref={sun}
        position={[center.x + from[0], center.y + from[1], center.z + from[2]]}
        target={target}
        color="#fff0d8"
        intensity={2.6}
        castShadow={!light}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.05}
      >
        <orthographicCamera attach="shadow-camera" args={[-reach, reach, reach, -reach, 0.1, reach * 4.6]} />
      </directionalLight>
    </>
  );
}

/** Peach haze by day, dusk with first stars in the evening. */
function Sky({ air }: { air: Air }) {
  const mesh = useMemo(() => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(500, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() }, uEvening: { value: 0 } },
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uHaze; uniform float uEvening; varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            vec3 c = mix(uHaze, uHorizon, smoothstep(-0.02, 0.08, d.y));
            c = mix(c, uZenith, smoothstep(0.05, 0.55, d.y));
            vec2 cell = floor(vec2(atan(d.z, d.x) * 90.0, d.y * 140.0));
            float r = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
            c += step(0.992, r) * smoothstep(0.1, 0.4, d.y) * uEvening * 0.7;
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    m.renderOrder = -10;
    m.frustumCulled = false;
    m.raycast = () => undefined;
    return m;
  }, []);
  useEffect(() => () => {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }, [mesh]);
  useFrame(({ camera }) => {
    const u = mesh.material.uniforms;
    LIGHT.zenith(u.uZenith.value as THREE.Color, air.evening);
    LIGHT.horizon(u.uHorizon.value as THREE.Color, air.evening);
    LIGHT.haze(u.uHaze.value as THREE.Color, air.evening);
    u.uEvening.value = air.evening;
    mesh.position.copy(camera.position);
  }, -4);
  return <primitive object={mesh} />;
}

/** Streets, houses, traffic and passers-by around the ground floor. */
function Neighbourhood({ placed, light, center, radius, air }: { placed: PlacedZone[]; light: boolean; center: THREE.Vector3; radius: number; air: Air }) {
  const ground = placed.filter((p) => p.zone.level === 0);
  const rects = ground.length ? ground : placed;
  const foot = [
    Math.min(...rects.map((p) => p.x)), Math.min(...rects.map((p) => p.y)),
    Math.max(...rects.map((p) => p.x + p.width)), Math.max(...rects.map((p) => p.y + p.depth)),
  ];
  const key = foot.map((n) => n.toFixed(2)).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const city = useMemo(() => new City({ foot: { x0: foot[0], z0: foot[1], x1: foot[2], z1: foot[3] }, light }), [key, light]);
  useEffect(() => () => city.dispose(), [city]);
  const venue = useMemo(() => ({ center: new THREE.Vector3(), radius: 1 }), []);
  venue.center.copy(center);
  venue.radius = radius;
  useFrame(({ camera }) => city.update(air.dt, camera.position, venue, air.evening), -2);
  return <primitive object={city.group} />;
}

interface Move {
  from: THREE.Vector3;
  to: THREE.Vector3;
  aimFrom: THREE.Vector3;
  aimTo: THREE.Vector3;
  t: number;
  seconds: number;
}

interface RigProps {
  center: THREE.Vector3;
  size: THREE.Vector3;
  /** From the centre. */
  tables: THREE.Vector3[];
  viewKey: string;
  direction: THREE.Vector3;
  alive: boolean;
  calm: boolean;
  inset: Edges;
  panels?: Panels;
  /** Table to step up to; leaving it brings the old view back. */
  close: { key: string; at: THREE.Vector3 } | null;
  air: Air;
}

/** Frames the shown zones whenever they, or the shape of the view, change. */
function CameraRig({ center, size, tables, viewKey, direction, alive, calm, inset, panels, close, air }: RigProps) {
  const { camera, controls, size: view, invalidate } = useThree();
  const orbit = controls as unknown as OrbitLike | null;
  const move = useRef<Move | null>(null);
  const first = useRef(true);
  const held = useRef(false);
  const touched = useRef(0);
  const home = useRef<{ eye: THREE.Vector3; aim: THREE.Vector3 } | null>(null);

  const framing = frameVenue({ size, tables, direction }, { width: view.width, height: view.height, fov: FOV }, inset, alive ? 0.98 : 1.06, panels);
  // Things on top of the picture push the venue into the part that is free.
  const offset = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => invalidate(), [framing.x, framing.y, view.width, view.height, invalidate]);
  useEffect(() => () => (camera as THREE.PerspectiveCamera).clearViewOffset(), [camera]);
  useFrame((_, delta) => {
    const now = (offset.current ??= { x: framing.x, y: framing.y });
    const k = alive && !calm ? 1 - Math.exp(-4 * Math.min(delta, 0.05)) : 1;
    for (const axis of ['x', 'y'] as const) {
      const rest = framing[axis] - now[axis];
      now[axis] = Math.abs(rest) < 0.3 ? framing[axis] : now[axis] + rest * k;
    }
    (camera as THREE.PerspectiveCamera).setViewOffset(view.width, view.height, -now.x, -now.y, view.width, view.height);
    if (!orbit) return;
    const metresPerPixel = (2 * camera.position.distanceTo(orbit.target) * Math.tan((FOV * Math.PI) / 360)) / view.height;
    air.far = metresPerPixel > (air.far ? 0.032 : 0.035);
  }, -4);

  const go = (eye: THREE.Vector3, aim: THREE.Vector3, seconds: number) => {
    if (!orbit) return;
    if (calm || seconds === 0) {
      move.current = null;
      camera.position.copy(eye);
      orbit.target.copy(aim);
      orbit.update();
    } else move.current = { from: camera.position.clone(), to: eye, aimFrom: orbit.target.clone(), aimTo: aim, t: 0, seconds };
    invalidate();
  };

  /** Where the camera stands to see everything there is to see. */
  const post = () => direction.clone().setLength(framing.distance).add(center);

  useEffect(() => {
    // A panel that grew takes room from the picture; a camera in hand stays put.
    if (!orbit || first.current || held.current || home.current) return;
    const rest = move.current ? (1 - move.current.t) * move.current.seconds : 0;
    orbit.maxDistance = framing.distance * 2.2;
    go(post(), center.clone(), Math.max(1.3, rest));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [framing.distance, orbit]);

  const shape = [view.width / view.height, inset.top / view.height, inset.bottom / view.height, inset.left / view.width, inset.right / view.width]
    .map((n) => n.toFixed(2)).join();
  useEffect(() => {
    if (!orbit) return;
    orbit.maxDistance = framing.distance * 2.2;
    home.current = null;
    held.current = false;
    if (!first.current) go(post(), center.clone(), alive ? 1.3 : 0.6);
    else if (alive && !calm) {
      // Enter over the roofs, from the side, and settle in front of the venue.
      camera.position.copy(post()).sub(center).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.75).multiplyScalar(2).add(center);
      orbit.target.copy(center);
      orbit.update();
      go(post(), center.clone(), 3.2);
    } else go(post(), center.clone(), 0);
    first.current = false;
    // The key stands for centre and size; fresh vectors of equal value must not
    // throw the operator's own camera angle away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey, shape, orbit]);

  useEffect(() => {
    if (!orbit || !alive) return;
    if (!close) {
      if (home.current) go(home.current.eye, home.current.aim, 1);
      home.current = null;
      return;
    }
    const flying = move.current;
    home.current ??= flying ? { eye: flying.to, aim: flying.aimTo } : { eye: camera.position.clone(), aim: orbit.target.clone() };
    const back = home.current.eye.clone().sub(home.current.aim);
    const near = Math.min(back.length(), 13);
    go(back.setLength(near).add(close.at), close.at.clone(), 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [close?.key, orbit, alive]);

  useEffect(() => {
    if (!orbit) return;
    const grab = () => {
      // A hand on the picture wins over any flight.
      move.current = null;
      home.current = null;
      held.current = true;
      touched.current = performance.now();
    };
    const release = () => (touched.current = performance.now());
    orbit.addEventListener('start', grab);
    orbit.addEventListener('end', release);
    return () => {
      orbit.removeEventListener('start', grab);
      orbit.removeEventListener('end', release);
    };
  }, [orbit]);

  const sway = useRef(0);
  useFrame((_, delta) => {
    if (!orbit) return;
    const m = move.current;
    if (m) {
      m.t = Math.min(1, m.t + Math.min(delta, 0.05) / m.seconds);
      const k = alive ? 1 - Math.pow(1 - m.t, 3.2) : 1 - Math.pow(1 - m.t, 3);
      camera.position.lerpVectors(m.from, m.to, k);
      orbit.target.lerpVectors(m.aimFrom, m.aimTo, k);
      orbit.update();
      if (m.t >= 1) {
        move.current = null;
        touched.current = performance.now();
      }
      invalidate();
      return;
    }
    if (!alive || calm || performance.now() - touched.current < 5000) return;
    // A breath of movement while nobody touches the picture.
    const before = Math.sin(sway.current * 0.16);
    sway.current += air.dt;
    const turn = (Math.sin(sway.current * 0.16) - before) * 0.055;
    camera.position.sub(orbit.target).applyAxisAngle(camera.up, turn).add(orbit.target);
  }, -3);
  return null;
}

/**
 * Keeps a living scene going at 30 frames a second, 60 while the camera moves;
 * a hidden tab draws nothing.
 */
function Ticker({ busy }: { busy: boolean }) {
  const { invalidate, controls } = useThree();
  useEffect(() => {
    if (busy) return;
    const orbit = controls as unknown as OrbitLike | null;
    let last = 0;
    let quick = 0;
    let frame = 0;
    const hurry = () => (quick = performance.now() + 1500);
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (document.hidden || (now > quick && now - last < 30)) return;
      last = now;
      invalidate();
    };
    frame = requestAnimationFrame(tick);
    orbit?.addEventListener('start', hurry);
    orbit?.addEventListener('end', hurry);
    return () => {
      cancelAnimationFrame(frame);
      orbit?.removeEventListener('start', hurry);
      orbit?.removeEventListener('end', hurry);
    };
  }, [invalidate, controls, busy]);
  return null;
}

/** Shadows of a living scene are redrawn every other frame: nobody can tell. */
function ShadowPace({ alive }: { alive: boolean }) {
  const { gl } = useThree();
  const n = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = !alive;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl, alive]);
  useFrame(() => {
    if (alive && n.current++ % 2 === 0) gl.shadowMap.needsUpdate = true;
  }, -1);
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

/** Tells the page once the first picture is on screen. */
function FirstFrame({ onReady }: { onReady: () => void }) {
  const frames = useRef(0);
  const { invalidate } = useThree();
  useFrame(() => {
    frames.current++;
    if (frames.current === 1) invalidate();
    if (frames.current === 2) onReady();
  });
  return null;
}

function boundsOf(arrangement: Arrangement, alive: boolean): THREE.Box3 {
  const box = new THREE.Box3();
  for (const { placed: p, y, mode } of arrangement.framed) {
    const top = mode === 'stacked' ? 1.4 : alive ? 1.8 : 2.2;
    // On the table the plinth has to be seen whole as well.
    const rim = alive ? 0 : 0.4;
    box.expandByPoint(new THREE.Vector3(p.x - rim, y - rim, p.y - rim));
    box.expandByPoint(new THREE.Vector3(p.x + p.width + rim, y + top, p.y + p.depth + rim));
  }
  if (box.isEmpty()) box.set(new THREE.Vector3(), new THREE.Vector3(8, 2, 6));
  return box;
}

/** A table at the height where its number floats. */
function tableAt({ placed: p, y }: ShownZone, t: FloorPlanTable): THREE.Vector3 {
  const k = p.zone.unitsPerMeter || 100;
  return new THREE.Vector3(p.x + (t.posX + t.width / 2) / k, y + 1, p.y + (t.posY + t.height / 2) / k);
}

/** The 3D venue. Loaded on demand (three.js is heavy): use `Venue3D` instead. */
export default function Venue3DCanvas({
  zones, focusZoneId, focusLevel = null, alive = false, name, dayTime = 'auto', inset, panels, onFail, onSlow, ...events
}: Venue3DProps) {
  const [quality, setQuality] = useState<Quality>(deviceQuality);
  const [ready, setReady] = useState(false);
  const light = quality === 'light';
  const calm = useMemo(wantsCalm, []);
  const air = useMemo<Air>(() => ({ evening: 0, time: 0, dt: 0, far: false }), []);
  const placed = useMemo(() => placeZones(zones), [zones]);
  const arrangement = useMemo(
    () => (alive ? arrangeVenue(placed, { zoneId: focusZoneId, level: focusLevel }) : arrangeStudio(placed, focusZoneId)),
    [placed, alive, focusZoneId, focusLevel],
  );
  const { shown, street } = arrangement;
  const levels = placed.map((p) => p.zone.level);

  const box = boundsOf(arrangement, alive);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = size.length() / 2 + 1;
  const low = Math.min(...(arrangement.framed.length ? arrangement.framed.map((s) => s.y) : [0]));
  const viewKey = `${focusZoneId ?? `level ${focusLevel}`}:${[...center.toArray(), ...size.toArray()].map((n) => n.toFixed(1)).join()}`;

  // The restaurant's name goes on its biggest room of the storey in view.
  const main = shown
    .filter((s) => s.mode === 'open' && s.placed.zone.kind !== FloorZoneKind.OUTDOOR)
    .sort((a, b) => b.placed.width * b.placed.depth - a.placed.width * a.placed.depth)[0];

  // The one selected table, for the camera to step up to.
  const picked = events.selectedIds?.size === 1 ? [...events.selectedIds][0] : null;
  const close = useMemo(() => {
    for (const s of picked && alive ? shown : []) {
      if (s.mode === 'closed') continue;
      const table = s.placed.zone.tables.find((t) => t.id === picked);
      if (table) return { key: table.id, at: tableAt(s, table) };
    }
    return null;
  }, [picked, alive, shown]);

  const flying = useArrivalStore((s) => !!s.flight);
  const edges = { top: 0, right: 0, bottom: 0, left: 0, ...inset };

  return (
    <Canvas
      shadows
      frameloop="demand"
      dpr={light ? 1 : [1, 1.75]}
      camera={{ fov: FOV, near: 0.5, far: 1200, position: [10, 18, 20] }}
      style={{
        background: alive ? '#f6dcc4' : 'linear-gradient(#f8efe6, #e7d9cc)',
        touchAction: 'none',
        opacity: ready ? 1 : 0,
        transition: 'opacity .6s ease-out',
      }}
    >
      {alive && <fog attach="fog" args={['#f6dcc4', 62 + radius, 175 + radius]} />}
      <Clockwork air={air} alive={alive} calm={calm} dayTime={dayTime} />
      <Environment />
      <ContextGuard onFail={onFail} />
      <FirstFrame onReady={() => setReady(true)} />
      <ShadowPace alive={alive} />
      {alive && !calm && <Ticker busy={flying} />}
      <FrameProbe
        key={quality}
        onDone={(ms) => {
          const verdict = judge(quality, ms);
          if (verdict === 'lighten') setQuality((deviceQuality = 'light'));
          else if (verdict === 'give-up') onSlow?.();
        }}
      />
      <Lights center={center} radius={radius} light={light} alive={alive} air={air} />
      {alive && <Sky air={air} />}
      {alive && street ? (
        <Neighbourhood placed={placed} light={light} center={center} radius={radius} air={air} />
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, low - 0.35 + PAVEMENT / 2, center.z]} receiveShadow>
          <planeGeometry args={[radius * 8, radius * 8]} />
          <shadowMaterial opacity={0.18} />
        </mesh>
      )}
      {shown.map(({ placed: p, y, mode }) => (
        <ZoneView
          key={p.zone.id}
          zone={p.zone}
          x={p.x}
          y={y}
          z={p.y}
          mode={mode}
          hasAbove={levels.some((l) => l > p.zone.level)}
          doorway={alive ? doorwayInto(p, placed) : null}
          lowWalls={!alive && mode === 'stacked'}
          light={light}
          alive={alive && !calm}
          name={main?.placed === p ? name : undefined}
          air={air}
          {...events}
        />
      ))}
      <OrbitControls makeDefault enableDamping={alive && !calm} dampingFactor={0.09} minDistance={3} maxPolarAngle={alive ? 1.36 : 1.45} />
      <CameraRig
        center={center}
        size={size}
        tables={arrangement.framed.flatMap((s) => s.placed.zone.tables.map((t) => tableAt(s, t).sub(center)))}
        viewKey={viewKey}
        direction={alive && shown.every((s) => s.mode !== 'stacked') ? STREET_DIRECTION : STUDIO_DIRECTION}
        alive={alive}
        calm={calm}
        inset={edges}
        panels={panels}
        close={close}
        air={air}
      />
    </Canvas>
  );
}
