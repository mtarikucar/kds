import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TownFile } from './map';
import { little } from './little.fixture';
import { Town } from './town';

// There is no canvas to paint on in the tests.
vi.mock('./paint', () => {
  const canvas = () => document.createElement('canvas');
  return { paintGround: canvas, paintGlow: canvas };
});

function built(file: TownFile) {
  const steps = Town.build(file, { fine: false });
  for (let pieces = 1; ; pieces++) {
    const { done, value } = steps.next();
    if (done) return { town: value, pieces };
  }
}
const meshes = (town: Town) => town.group.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh);

describe('Town', () => {
  it('is built a piece at a time from what the server knows', () => {
    const { town, pieces } = built(little);
    expect(pieces).toBeGreaterThan(8);
    expect(town.info.houses!.triangles).toBeGreaterThan(100);
    expect(town.info.land!.triangles).toBeGreaterThan(30);
    expect(town.info.water!.triangles).toBeGreaterThan(20);
    for (const m of meshes(town)) for (const v of m.geometry.attributes.position.array) expect(Number.isFinite(v)).toBe(true);
  });

  it('has the ground under the venue where the venue stands', () => {
    const { town } = built(little);
    const at = new THREE.Vector3(3, -0.22, 7);
    town.stand(at);
    const { venue: [x, z] } = town.site;
    const there = new THREE.Vector3(x, town.relief(x, z), z).applyMatrix4(town.group.matrixWorld);
    expect(there.distanceTo(at)).toBeLessThan(1e-6);
    // The disc is as far below as the town is thick.
    expect(town.under).toBeGreaterThan(16);
    expect(town.roof).toBeCloseTo(12.4);
  });

  it('makes room for the venue, and closes again', () => {
    const { town } = built(little);
    const seen = () => meshes(town).filter((m) => m.visible).length;
    const all = seen();
    town.clear({ sunk: 40, gone: 0, open: 0.5 });
    expect(seen()).toBe(all);
    // Its own house is down, and the table no longer to be seen through the hole.
    town.clear({ sunk: 120, gone: 100, open: 1 });
    expect(seen()).toBe(all - 2);
    town.clear(null);
    expect(seen()).toBe(all);
  });

  it('does without a sea, a house of its own, or any house at all', () => {
    for (const file of [
      { ...little, sea: null, water: [], decks: [], bridges: [], routes: [], roads: little.roads.slice(0, 2) },
      { ...little, own: -1 },
      { ...little, own: -1, houses: [], minarets: [], trees: [], lights: [], crossings: [], roads: [], routes: [], covers: [] },
    ] satisfies TownFile[]) {
      const { town } = built(file);
      town.step(0.1);
      expect(town.info.land!.triangles).toBeGreaterThan(30);
      town.dispose();
    }
  });
});
