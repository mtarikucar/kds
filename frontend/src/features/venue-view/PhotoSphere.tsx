import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const DEG = Math.PI / 180;

/** A 360 photo to look around in. Loaded on demand. */
export default function PhotoSphere({ src, onFail }: { src: string; onFail: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const fail = useRef(onFail);
  fail.current = onFail;

  useEffect(() => {
    const box = host.current!;
    let gl: THREE.WebGLRenderer;
    try {
      gl = new THREE.WebGLRenderer({ antialias: false });
    } catch {
      fail.current();
      return;
    }
    const canvas = gl.domElement;
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' });
    box.append(canvas);
    gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 10);
    const shape = new THREE.SphereGeometry(5, 64, 32).scale(-1, 1, 1);
    const skin = new THREE.MeshBasicMaterial();
    let dead = false;
    let [yaw, pitch] = [0, 0];
    const draw = () => {
      if (dead) return;
      camera.lookAt(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw));
      gl.render(scene, camera);
    };
    new THREE.TextureLoader().setCrossOrigin('anonymous').load(
      src,
      (picture) => {
        if (dead) return picture.dispose();
        picture.colorSpace = THREE.SRGBColorSpace;
        skin.map = picture;
        scene.add(new THREE.Mesh(shape, skin));
        draw();
      },
      undefined,
      () => !dead && fail.current(),
    );
    const size = new ResizeObserver(() => {
      if (!box.clientWidth || !box.clientHeight) return;
      gl.setSize(box.clientWidth, box.clientHeight, false);
      camera.aspect = box.clientWidth / box.clientHeight;
      camera.updateProjectionMatrix();
      draw();
    });
    size.observe(box);
    const look = (dx: number, dy: number) => {
      const perPixel = (camera.fov * DEG) / box.clientHeight;
      yaw -= dx * perPixel;
      pitch = Math.max(-1.45, Math.min(1.45, pitch + dy * perPixel));
      draw();
    };
    let held: { id: number; x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      held ??= { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (held?.id !== e.pointerId) return;
      look(e.clientX - held.x, e.clientY - held.y);
      held = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const up = (e: PointerEvent) => {
      if (held?.id === e.pointerId) held = null;
    };
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
      if (!step) return;
      e.preventDefault();
      look(step[0], step[1]);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    box.addEventListener('keydown', onKey);
    return () => {
      dead = true;
      size.disconnect();
      box.removeEventListener('keydown', onKey);
      shape.dispose();
      skin.map?.dispose();
      skin.dispose();
      gl.dispose();
      gl.forceContextLoss();
      canvas.remove();
    };
  }, [src]);

  return <div ref={host} tabIndex={0} className="absolute inset-0 outline-none" />;
}
