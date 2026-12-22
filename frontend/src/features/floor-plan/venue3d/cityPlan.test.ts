import { describe, expect, it } from 'vitest';
import { randomFrom } from '../surfacePaint';
import { STREET, Traffic, overlaps, passerAt, planCity, planPassers, type Rect } from './cityPlan';

const venues: Record<string, Rect> = {
  kiosk: { x0: 0, z0: 0, x1: 4, z1: 3 },
  'hall and garden': { x0: 0, z0: 0, x1: 22, z1: 9 },
  'long hall': { x0: 0, z0: 0, x1: 8, z1: 30 },
  'placed elsewhere': { x0: -14, z0: 6, x1: 12, z1: 22 },
};

describe('planCity', () => {
  for (const [name, foot] of Object.entries(venues)) {
    it(`leaves the venue, the streets and the view free: ${name}`, () => {
      const plan = planCity(foot);
      expect(plan.buildings.length).toBeGreaterThan(20);
      const front = { x0: plan.block.x0, x1: plan.block.x1, z0: plan.block.z1, z1: plan.block.z1 + STREET };
      const side = { x0: plan.block.x1, x1: plan.block.x1 + STREET, z0: plan.block.z0, z1: plan.block.z1 };
      for (const b of plan.buildings) {
        expect(b.x1 > b.x0 && b.z1 > b.z0 && b.h > 0).toBe(true);
        expect(overlaps(b, foot)).toBe(false);
        expect(overlaps(b, front)).toBe(false);
        expect(overlaps(b, side)).toBe(false);
        // The camera looks over the park: nothing stands there.
        for (const p of plan.parks) expect(overlaps(b, p)).toBe(false);
      }
      expect(plan.parks).toHaveLength(1);
      expect(plan.parks[0].z0).toBeGreaterThan(foot.z1);
      for (const t of [...plan.trees, ...plan.lamps, ...plan.parked]) {
        expect(t.x > foot.x0 && t.x < foot.x1 && t.z > foot.z0 && t.z < foot.z1, `${t.x},${t.z}`).toBe(false);
      }
    });
  }

  it('is the same town on every visit', () => {
    expect(planCity(venues.kiosk)).toEqual(planCity(venues.kiosk));
  });
});

describe('Traffic', () => {
  const { lanes } = planCity(venues['hall and garden']);

  it('keeps its distance and waits at red', () => {
    const traffic = new Traffic(lanes);
    let waited = 0;
    let moved = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const before = traffic.cars.map((c) => c.at);
      const red = [0, 1].map((s) => !traffic.green(s as 0 | 1));
      traffic.update(1 / 60);
      traffic.cars.forEach((c, k) => {
        moved += (c.at - before[k] + c.lane.length) % c.lane.length;
        const nose = c.lane.stop - (c.at + c.length / 2);
        const was = c.lane.stop - (before[k] + c.length / 2);
        // Nobody drives over the line while it has been red for a while.
        if (red[c.lane.street] && was > 0.9 && nose <= -0.5) throw new Error('drove through red');
        if (red[c.lane.street] && c.speed < 0.2 && nose > -0.5 && nose < 8) waited++;
        for (const o of traffic.cars) {
          if (o === c || o.lane !== c.lane) continue;
          const d = Math.abs(o.at - c.at);
          expect(Math.min(d, c.lane.length - d)).toBeGreaterThan((o.length + c.length) / 2 - 0.05);
        }
      });
    }
    expect(waited).toBeGreaterThan(60);
    expect(moved).toBeGreaterThan(1000);
  });

  it('never gives both streets green', () => {
    const traffic = new Traffic(lanes, 1);
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      traffic.update(0.1);
      seen.add(`${traffic.green(0)}/${traffic.green(1)}`);
    }
    expect(seen).toEqual(new Set(['true/false', 'false/true', 'false/false']));
  });
});

describe('people passing by', () => {
  for (const [name, foot] of Object.entries(venues)) {
    it(`walk round each other, the trees, the houses and the venue: ${name}`, () => {
      const plan = planCity(foot);
      const people = planPassers(plan.strolls, 48, randomFrom(3));
      expect(people).toHaveLength(48);
      const posts = [...plan.trees, ...plan.lamps];
      const solid = [...plan.buildings, foot].map((b) => ({ x0: b.x0 - 0.25, x1: b.x1 + 0.25, z0: b.z0 - 0.25, z1: b.z1 + 0.25 }));
      let nearest = Infinity;
      let post = Infinity;
      for (let time = 0; time < 300; time += 0.7) {
        const now = people.map((p) => passerAt(p, time));
        now.forEach((a, i) => {
          for (const b of now.slice(i + 1)) nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.z - b.z));
          for (const t of posts) post = Math.min(post, Math.hypot(a.x - t.x, a.z - t.z));
          expect(solid.some((b) => a.x > b.x0 && a.x < b.x1 && a.z > b.z0 && a.z < b.z1)).toBe(false);
        });
      }
      expect(nearest).toBeGreaterThan(0.7);
      expect(post).toBeGreaterThan(0.55);
    });
  }

  it('move at a walking pace, without a jump at the corners', () => {
    const [p] = planPassers(planCity(venues['hall and garden']).strolls, 1, randomFrom(3));
    for (let time = 0; time < 200; time += 0.05) {
      const [a, b] = [passerAt(p, time), passerAt(p, time + 0.05)];
      expect(Math.hypot(b.x - a.x, b.z - a.z) / 0.05).toBeLessThan(1.75);
      expect(b.walked - a.walked).toBeGreaterThan(0.03);
    }
  });
});
