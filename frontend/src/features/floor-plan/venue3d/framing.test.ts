import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WORDS_BELOW, frameVenue, type Panels } from './framing';

const FOV = 34;
const direction = new THREE.Vector3(0.52, 0.82, 1);
const inset = { top: 44, right: 0, bottom: 84, left: 0 };
const panels: Panels = {
  left: [{ across: 392, down: 147 }, { across: 276, down: 300 }],
  right: [{ across: 290, down: 56 }, { across: 132, down: 284 }],
};

/** A venue full of tables, right up to its walls. */
function venue(width: number, depth: number, storeys = 1) {
  const height = storeys * 1.8 + (storeys - 1) * 4;
  const tables: THREE.Vector3[] = [];
  for (let s = 0; s < storeys; s++) {
    for (let x = 1.2; x < width - 1; x += 1.9) {
      for (let z = 1.2; z < depth - 1; z += 1.9) tables.push(new THREE.Vector3(x - width / 2, 1 + s * 5.8 - height / 2, z - depth / 2));
    }
  }
  return { size: new THREE.Vector3(width, height, depth), tables, direction };
}

const venues = { 'hall and garden': venue(22, 9), 'storeys apart': venue(22, 9, 2), 'deep hall': venue(9, 20), 'small place': venue(6, 5) };
const stages = {
  'big monitor': [1564, 860],
  'laptop, menu open': [1110, 628],
  'small laptop': [1024, 580],
  'tablet across': [960, 628],
} as const;

/** Where the tables come to lie, through a real camera; or what is `lift` metres above them. */
function seen(of: ReturnType<typeof venue>, width: number, height: number, lift = 0) {
  const { distance, x, y } = frameVenue(of, { width, height, fov: FOV }, inset, 0.98, panels);
  const camera = new THREE.PerspectiveCamera(FOV, width / height, 0.5, 500);
  camera.position.copy(direction).setLength(distance);
  camera.lookAt(0, 0, 0);
  camera.setViewOffset(width, height, -x, -y, width, height);
  camera.updateMatrixWorld();
  return of.tables.map((t) => {
    const v = t.clone().setY(t.y + lift).project(camera);
    return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height];
  });
}

describe('frameVenue', () => {
  for (const [stage, [width, height]] of Object.entries(stages)) {
    for (const [name, of] of Object.entries(venues)) {
      it(`leaves no table under a panel: ${name}, ${stage}`, () => {
        const spots = seen(of, width, height);
        const hidden = spots.filter(
          ([x, y]) =>
            panels.left.some((p) => x < p.across + 20 && y < p.down + 20) ||
            panels.right.some((p) => x > width - p.across - 20 && y < p.down + 20) ||
            x < 20 || x > width - 20 || y < 20 || y > height - inset.bottom,
        );
        expect(hidden).toEqual([]);
      });
    }
  }

  it('keeps words over the tables clear of the panels as well, wherever tables carry any', () => {
    let read = 0;
    for (const [stage, [width, height]] of Object.entries(stages)) {
      for (const [name, of] of Object.entries(venues)) {
        const { distance } = frameVenue(of, { width, height, fov: FOV }, inset, 0.98, panels);
        if ((distance * 2 * Math.tan((FOV * Math.PI) / 360)) / height >= WORDS_BELOW) continue;
        read++;
        const hidden = seen(of, width, height, 0.7).filter(
          ([x, y]) =>
            panels.left.some((p) => x < p.across + 40 && y < p.down + 34) ||
            panels.right.some((p) => x > width - p.across - 40 && y < p.down + 34),
        );
        expect(hidden, `${name}, ${stage}`).toEqual([]);
      }
    }
    expect(read).toBeGreaterThan(4);
  });

  it('leaves the venue in the middle, as large as it gets, when nothing is in its way', () => {
    const big = { width: 1900, height: 1000, fov: FOV };
    const alone = frameVenue(venues['hall and garden'], big, inset, 0.98);
    expect(alone.x).toBe(0);
    const small = { left: [{ across: 300, down: 90 }], right: [{ across: 200, down: 60 }] };
    expect(frameVenue(venues['hall and garden'], big, inset, 0.98, small)).toEqual(alone);
  });

  it('steps aside before it steps back', () => {
    const view = { width: 1184, height: 700, fov: FOV };
    const some = { ...venues['hall and garden'], tables: venues['hall and garden'].tables.filter((t) => t.x < 6) };
    const beside = frameVenue(some, view, inset, 0.98, panels);
    expect(beside.x).toBeGreaterThan(20);
    expect(beside.distance).toBe(frameVenue(some, view, inset, 0.98).distance);
  });

  it('gets a little smaller before a corner of it leaves the picture', () => {
    const hall = venue(12.3, 8.3);
    // No tables where the kitchen is.
    const cafe = { ...hall, tables: hall.tables.filter((t) => t.x < 3), direction: new THREE.Vector3(0.624, 0.469, 0.624) };
    const view = { width: 768, height: 675, fov: 11 };
    const room = { ...inset, bottom: 148 };
    const beside = { left: [{ across: 302, down: 127 }, { across: 182, down: 179 }], right: [{ across: 377, down: 56 }] };
    const { distance, x, y } = frameVenue(cafe, view, room, 1.03, beside);
    expect(distance).toBeLessThan(frameVenue(cafe, view, room, 1.03).distance * 1.2);
    const camera = new THREE.PerspectiveCamera(view.fov, view.width / view.height, 0.5, 500);
    camera.position.copy(cafe.direction).setLength(distance);
    camera.lookAt(0, 0, 0);
    camera.setViewOffset(view.width, view.height, -x, -y, view.width, view.height);
    camera.updateMatrixWorld();
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const corner = new THREE.Vector3(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5).multiply(cafe.size).project(camera);
      expect(Math.abs(corner.x)).toBeLessThanOrEqual(1.0001);
    }
  });

  it('gives up a third of its size at most', () => {
    const view = { width: 700, height: 400, fov: FOV };
    const alone = frameVenue(venues['hall and garden'], view, inset, 0.98).distance;
    expect(frameVenue(venues['hall and garden'], view, inset, 0.98, panels).distance).toBeLessThan(alone * 1.35);
  });

  it('frames a venue without tables', () => {
    const view = { width: 1184, height: 700, fov: FOV };
    const empty = { ...venues['hall and garden'], tables: [] };
    expect(frameVenue(empty, view, inset, 0.98, panels)).toEqual(frameVenue(empty, view, inset, 0.98));
  });
});
