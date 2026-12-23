import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PAVEMENT } from '../life';
import { Outside } from './outside';
import { planStreet, type Site } from './street';
import { Traffic, type Fleet } from './traffic';
import { VEHICLES } from './vehicles';

const paint = { tint: '#b98a5a' };
const finish = { wood: paint, dark: paint, leg: paint, chair: paint, bench: paint, front: paint } as Site['finish'];
const foot = { x0: 0, z0: 0, x1: 14, z1: 9 };
const site = (doors: number[], x1 = foot.x1): Site => ({ foot: { ...foot, x1 }, doors, finish });
/** All of it, however many pieces that takes. */
function whole<T>(steps: Generator<undefined, T>): T {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}
const plan = whole(planStreet(site([7])));
/** Everything the street needs of the cars that the graphics chip would draw. */
const fleet = { one: () => ({ group: new THREE.Group(), x: 0, z: 0 }) } as unknown as Fleet;
/** Who brings food rides on the road. */
const walkers = (t: Traffic) => t.figures.filter((f) => !f.rides);

describe('planStreet', () => {
  it('puts pavement round the building and a road in front of it', () => {
    const { edge, lanes, paths } = plan;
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

  it('keeps the way in free of the seller, and the seller out of the way', () => {
    for (const door of [2, 7, 12]) {
      const { seller, paths } = whole(planStreet(site([door])));
      if (!seller) continue;
      expect(Math.abs(seller[0] - door)).toBeGreaterThan(1);
      for (const z of paths) expect(seller[1] - z).toBeGreaterThan(0.5);
    }
  });

  it('fits a kiosk as well as a hall, with and without a door', () => {
    for (const [wide, doors] of [[3, [1.5]], [9, []], [60, [10, 30, 50]]] as const) {
      const { body, delays, lamps } = whole(planStreet(site([...doors], wide)));
      expect(lamps.some((l) => !l.unseen)).toBe(true);
      expect(delays.every((d) => d >= 0 && d < 1)).toBe(true);
      expect(body.index.length).toBeGreaterThan(0);
      expect(body.position.every(Number.isFinite)).toBe(true);
    }
  });

  // A corner that faces nowhere has no light: not a number, and that is what the picture shows.
  it('knows for every corner which way it faces', () => {
    for (const { normal } of [plan.body, ...VEHICLES.map((v) => v.make())]) {
      let lost = 0;
      for (let i = 0; i < normal.length; i += 4) if (Math.hypot(normal[i], normal[i + 1], normal[i + 2]) < 120) lost++;
      expect(lost).toBe(0);
    }
  });
});

describe('Traffic', () => {
  it('keeps walkers on the pavement and lets them appear and vanish at the edge', () => {
    const traffic = new Traffic(plan, fleet);
    for (let i = 0; i < 60 * 30; i++) {
      traffic.update(1 / 30);
      for (const f of walkers(traffic)) {
        expect(f.floor).toBe(PAVEMENT);
        expect(f.x).toBeGreaterThan(plan.edge.x0 - 0.1);
        expect(f.x).toBeLessThan(plan.edge.x1 + 0.1);
        expect(f.z).toBeGreaterThan(foot.z1);
        expect(f.z).toBeLessThan(Math.min(...plan.lanes));
        if (f.x < plan.edge.x0 + 0.02 || f.x > plan.edge.x1 - 0.02) expect(f.grown).toBeLessThan(0.05);
      }
    }
  });

  it('sends cars both ways without letting one drive into another', () => {
    const traffic = new Traffic(plan, fleet);
    let most = 0;
    const ways = new Set<boolean>();
    for (let i = 0; i < 180 * 30; i++) {
      traffic.update(1 / 30);
      most = Math.max(most, traffic.drivers.length);
      for (const right of [true, false]) {
        const xs = traffic.drivers.filter((d) => d.right === right).map((d) => d.x).sort((a, b) => a - b);
        if (xs.length) ways.add(right);
        for (let k = 1; k < xs.length; k++) expect(xs[k] - xs[k - 1]).toBeGreaterThan(1.8);
      }
    }
    expect(ways.size).toBe(2);
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThan(8);
  });

  it('gives every courier a seat on the scooter', () => {
    const traffic = new Traffic(plan, fleet);
    let rides = 0;
    for (let i = 0; i < 120 * 30; i++) {
      traffic.update(1 / 30);
      for (const { rider, x } of traffic.drivers) {
        if (!rider) continue;
        rides++;
        expect(Math.abs(rider.x - x)).toBeLessThan(0.6);
        expect(traffic.figures).toContain(rider);
      }
      expect(traffic.figures.filter((f) => f.rides)).toHaveLength(traffic.drivers.filter((d) => d.rider).length);
    }
    expect(rides).toBeGreaterThan(0);
  });
});

describe('Outside', () => {
  const build = () => whole(Outside.build(site([7])));

  it('slides out from under the rooms, then come trees, lamps and people, and all of it goes again', () => {
    const outside = build();
    expect([outside.gone, outside.group.visible, outside.passers.length]).toEqual([true, false, 0]);
    const { edge } = outside.plan;
    const reach = () => outside.group.position.x + edge.x1 * outside.group.scale.x;
    outside.step(0.01, true);
    // At first it hides in what the rooms stand on.
    expect(reach()).toBeLessThan(foot.x1);
    let last = reach();
    for (let t = 0; t < 1.2; t += 0.05) {
      outside.step(0.05, true);
      expect(reach()).toBeGreaterThanOrEqual(last - 1e-9);
      last = reach();
    }
    expect(last).toBeCloseTo(edge.x1);
    expect([outside.laid, outside.passers.length, outside.there]).toEqual([1, 0, false]);
    while (outside.step(0.05, true));
    expect(outside.there).toBe(true);
    expect(outside.passers.length).toBeGreaterThan(2);

    outside.wanted = false;
    for (let t = 0; t < 1; t += 0.05) outside.step(0.05, true);
    expect([outside.gone, outside.group.visible, outside.passers.length]).toEqual([true, false, 0]);
    outside.dispose();
  });

  it('is there at once and without passers-by where nothing moves', () => {
    const outside = build();
    outside.step(0.01, false);
    expect([outside.there, outside.passers.length]).toEqual([true, 0]);
    outside.dispose();
  });
});
