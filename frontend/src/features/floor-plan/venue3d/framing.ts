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
  /** Their tables, at the height where their numbers hang, from the middle of the bounds. */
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

/** Tables carry words where a pixel covers fewer metres than this, and only their number from further away. */
export const WORDS_BELOW = 0.025;
/** Pixels a table needs to each side and above it, with what hangs over it and the people at it. Words hang higher, that many metres. */
const NUMBER = { beside: 30, above: 30, lift: 0 };
const WORDS = { beside: 44, above: 38, lift: 0.7 };

const HALVES = [-0.5, 0.5];

/**
 * How far to the right the venue has to go, and may go, so that no table and
 * nothing written over it lies under a panel. `whole`: and so that none of its
 * corners leaves the picture.
 */
function leeway({ size, tables, direction }: Subject, view: View, distance: number, y: number, panels: Panels, whole: boolean): { least: number; most: number } {
  const forward = direction.clone().normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(forward).normalize();
  const up = forward.clone().cross(right);
  const focal = view.height / 2 / Math.tan((view.fov * Math.PI) / 360);
  const { beside, above, lift } = distance / focal < WORDS_BELOW ? WORDS : NUMBER;
  let least = -Infinity;
  let most = Infinity;
  const inside = (at: number, room: number) => {
    least = Math.max(least, room - at);
    most = Math.min(most, view.width - room - at);
  };
  for (const t of tables) {
    const scale = focal / (distance - t.dot(forward));
    const at = view.width / 2 + t.dot(right) * scale;
    const down = view.height / 2 + y - (t.dot(up) + lift * up.y) * scale;
    inside(at, beside);
    for (const p of panels.left) if (down < p.down + above) least = Math.max(least, p.across + beside - at);
    for (const p of panels.right) if (down < p.down + above) most = Math.min(most, view.width - p.across - beside - at);
  }
  if (whole) {
    for (const x of HALVES) for (const h of HALVES) for (const z of HALVES) {
      const corner = new THREE.Vector3(x, h, z).multiply(size);
      inside(view.width / 2 + (corner.dot(right) * focal) / (distance - corner.dot(forward)), 0);
    }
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
  const nearest = fitDistance(subject.size, subject.direction, free, w / h) * margin;
  if (!panels) return { distance: nearest, x, y };
  const stepBack = (steps: number, whole: boolean): Framing | null => {
    for (let step = 0, distance = nearest; ; step++, distance *= 1.05) {
      const { least, most } = leeway(subject, view, distance, y, panels, whole);
      if (least <= most) return { distance, x: Math.min(most, Math.max(least, x)), y };
      if (step === steps) return whole ? null : { distance, x: (least + most) / 2, y };
    }
  };
  // A little smaller, and all of it is in the picture. Where that is not enough the tables count: a third smaller, no less.
  return stepBack(3, true) ?? stepBack(6, false)!;
}
