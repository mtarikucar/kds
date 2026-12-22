import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Patches } from './marks';
import { PAVEMENT, buildIsland, type Rect } from './street';
import { Traffic, type Fleet } from './traffic';

const finish = { wood: '#d8bb93', seat: '#a65f4b', metal: '#2f2d2c', panel: '#b98a5a', china: '#ffffff' } as unknown as Parameters<typeof buildIsland>[2];
const foot: Rect = { x0: 0, z0: 0, x1: 14, z1: 9 };
const island = buildIsland(foot, [7], finish);
/** Everything the street needs of the cars that the graphics chip would draw. */
const fleet = { ready: true, mesh: () => ({ mesh: new THREE.Mesh(), offset: 0 }) } as unknown as Fleet;
const shade = { set: () => undefined } as unknown as Patches;

describe('buildIsland', () => {
  it('puts pavement round the building and a road in front of it', () => {
    const { edge, lanes, paths } = island;
    expect(edge.x0).toBeLessThan(foot.x0);
    expect(edge.x1).toBeGreaterThan(foot.x1);
    expect(edge.z0).toBeLessThan(foot.z0);
    for (const z of paths) {
      expect(z).toBeGreaterThan(foot.z1);
      expect(z).toBeLessThan(Math.min(...lanes));
    }
    for (const z of lanes) expect(z).toBeLessThan(edge.z1);
    // Cars keep to their right: those that go to the right of the picture drive further away from the house.
    expect(lanes[0]).toBeGreaterThan(lanes[1]);
  });

  it('keeps the way in free of the seller', () => {
    for (const door of [2, 7, 12]) {
      const { seller } = buildIsland(foot, [door], finish);
      if (seller) expect(Math.abs(seller[0] - door)).toBeGreaterThan(1);
    }
  });
});

describe('Traffic', () => {
  it('keeps walkers on the pavement and lets them appear and vanish at the edge', () => {
    const traffic = new Traffic(island, fleet, shade);
    for (let i = 0; i < 60 * 30; i++) {
      traffic.update(1 / 30);
      for (const f of traffic.figures) {
        // Who brings food rides on the road.
        if (f.look.hat === 'helmet') continue;
        expect(Math.abs(f.y - PAVEMENT)).toBeLessThan(0.05);
        expect(f.x).toBeGreaterThan(island.edge.x0 - 0.1);
        expect(f.x).toBeLessThan(island.edge.x1 + 0.1);
        expect(f.z).toBeGreaterThan(foot.z1);
        expect(f.z).toBeLessThan(Math.min(...island.lanes));
        if (f.x < island.edge.x0 + 0.02 || f.x > island.edge.x1 - 0.02) expect(f.grown).toBeLessThan(0.05);
      }
    }
  });

  it('sends cars both ways without letting one drive into another', () => {
    const traffic = new Traffic(island, fleet, shade);
    let most = 0;
    for (let i = 0; i < 180 * 30; i++) {
      traffic.update(1 / 30);
      const cars = traffic.group.children;
      most = Math.max(most, cars.length);
      for (const lane of island.lanes) {
        const xs = cars.filter((c) => c.position.z === lane && c.visible).map((c) => c.position.x).sort((a, b) => a - b);
        for (let k = 1; k < xs.length; k++) expect(xs[k] - xs[k - 1]).toBeGreaterThan(1.8);
      }
    }
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThan(8);
  });
});
