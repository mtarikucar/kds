import * as THREE from 'three';
import type { Reach } from '../useElementSize';

export interface Edges {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Panels that hang in the top corners of the picture, top to bottom. */
export interface Panels {
  left: Reach[];
  right: Reach[];
}

interface Subject {
  /** Bounds of the rooms in view. */
  size: THREE.Vector3;
  /** Their tables, from the middle of the bounds. */
  tables: THREE.Vector3[];
  /** From the middle towards the camera. */
  direction: THREE.Vector3;
}

interface View {
  width: number;
  height: number;
  /** Field of view of the camera, in degrees. */
  fov: number;
}

export interface Framing {
  /** From the middle of the venue to the camera. */
  distance: number;
  /** Where the middle of the venue goes, in pixels from the middle of the picture. */
  x: number;
  y: number;
}

/** Distance along `dir` at which every corner of the box is inside the view. */
export function fitDistance(size: THREE.Vector3, dir: THREE.Vector3, fovDeg: number, aspect: number): number {
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * aspect;
  const forward = dir.clone().normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(forward).normalize();
  const up = forward.clone().cross(right);
  let distance = 1;
  for (const x of [-0.5, 0.5]) {
    for (const y of [-0.5, 0.5]) {
      for (const z of [-0.5, 0.5]) {
        const corner = new THREE.Vector3(x * size.x, y * size.y, z * size.z);
        const near = corner.dot(forward);
        distance = Math.max(
          distance,
          near + Math.abs(corner.dot(right)) / tanH,
          near + Math.abs(corner.dot(up)) / tanV,
        );
      }
    }
  }
  return distance;
}

/** Pixels a table needs around it: its number and the people at it. */
const ROOM = 30;

/** How far to the right the venue has to go, and may go, so that no table lies under a panel. */
function leeway({ tables, direction }: Subject, view: View, distance: number, y: number, panels: Panels): { least: number; most: number } {
  const forward = direction.clone().normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(forward).normalize();
  const up = forward.clone().cross(right);
  const focal = view.height / 2 / Math.tan((view.fov * Math.PI) / 360);
  let least = -Infinity;
  let most = Infinity;
  for (const t of tables) {
    const scale = focal / (distance - t.dot(forward));
    const at = view.width / 2 + t.dot(right) * scale;
    const down = view.height / 2 + y - t.dot(up) * scale;
    least = Math.max(least, ROOM - at);
    most = Math.min(most, view.width - ROOM - at);
    for (const p of panels.left) if (down < p.down + ROOM) least = Math.max(least, p.across + ROOM - at);
    for (const p of panels.right) if (down < p.down + ROOM) most = Math.min(most, view.width - p.across - ROOM - at);
  }
  return { least, most };
}

/**
 * Puts the venue into the part of the picture that `inset` leaves free. Panels
 * in the corners may lie over a wall or the street, never over a table: the
 * venue steps aside for them, and back only when there is no room at the side.
 */
export function frameVenue(subject: Subject, view: View, inset: Edges, margin: number, panels?: Panels): Framing {
  const w = Math.max(1, view.width - inset.left - inset.right);
  const h = Math.max(1, view.height - inset.top - inset.bottom);
  // The free part of the picture sees less than the whole field of view.
  const free = (Math.atan(Math.tan((view.fov * Math.PI) / 360) * (h / view.height)) * 360) / Math.PI;
  const x = (inset.left - inset.right) / 2;
  const y = (inset.top - inset.bottom) / 2;
  let distance = fitDistance(subject.size, subject.direction, free, w / h) * margin;
  if (!panels) return { distance, x, y };
  for (let step = 0; ; step++) {
    const { least, most } = leeway(subject, view, distance, y, panels);
    if (least <= most) return { distance, x: Math.min(most, Math.max(least, x)), y };
    // On a small screen something has to give: a third smaller, no less.
    if (step === 6) return { distance, x: (least + most) / 2, y };
    distance *= 1.05;
  }
}
