import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Goal } from '../../floor-plan/venue3d/world/stage';
import type { TownFile } from './map';
import type { Room } from './path';
import { Voyage, type Signs, type VoyageOptions } from './voyage';

/** Towns without a picture: only what the flight asks them for. The one it goes to is made first. */
const made = vi.hoisted(() => [] as { town: { cleared: unknown[] } | null; ready: boolean; missing: boolean; disposed: boolean }[]);
vi.mock('./quarter', async () => {
  const { Vector3, Group } = await import('three');
  class Quarter {
    stand = new Vector3();
    goal = null;
    age = -1;
    missing = false;
    ready = false;
    disposed = false;
    waits = false;
    radius = 600;
    under = 24;
    middle = new Vector3(5, 0, -3);
    town: unknown = null;
    constructor(file: Promise<unknown>) {
      made.push(this as never);
      void file.then((f) => {
        this.missing = !f;
        this.ready = !!f;
        const cleared: unknown[] = [];
        this.town = f && {
          group: new Group(), roof: 12, grown: 0, cleared, look: { uHaze: { value: { set() {} } } },
          step() {}, clear: (room: unknown) => cleared.push(room),
        };
      });
    }
    get mapped() { return this.ready; }
    get settled() { return this.ready || this.missing || this.disposed; }
    get tip() { return this.stand.clone().setY(13); }
    place(at: THREE.Vector3) { this.stand.copy(at); }
    build() {}
    order() { return null; }
    dispose() {
      this.disposed = true;
      this.ready = false;
      this.town = null;
    }
  }
  return { Quarter };
});

const map = {} as TownFile;
const goal: Goal = {
  center: new THREE.Vector3(2, 1.1, -1), direction: new THREE.Vector3(1, 0.8, 1).normalize(), distance: 60, x: 30, y: -12, left: 0, top: 60, width: 1200, height: 740,
} as Goal;
const gl = { clear() {}, render() {} } as unknown as THREE.WebGLRenderer;
const STEP = 1 / 30;

function start(o: Partial<VoyageOptions> = {}) {
  const screen = document.createElement('div');
  Object.defineProperties(screen, { clientWidth: { value: 1200 }, clientHeight: { value: 800 } });
  const signs: Signs[] = [];
  const last = vi.fn();
  const voyage = new Voyage(screen, { file: Promise.resolve(map), fine: false, tell: (s) => signs.push(s), last, ...o });
  /** `seconds` at most; stops as soon as `until` says so. */
  const fly = (seconds: number, venue: Goal | 'soon' | null, until = () => voyage.over) => {
    let t = 0;
    for (; t < seconds && !until(); t += STEP) {
      voyage.step(gl, STEP, 0, venue);
      voyage.drawn(document.createElement('canvas'));
    }
    return t;
  };
  return { voyage, signs, last, fly };
}
const settled = () => new Promise((done) => setTimeout(done));

describe('Voyage', () => {
  beforeEach(() => {
    made.length = 0;
  });

  it('goes around the town first, then down until it stands where the camera of the venue stands', async () => {
    const { voyage, signs, last, fly } = start();
    await settled();
    fly(4, goal);
    expect(voyage.risen).toBe(0);
    expect(signs[signs.length - 1]).toMatchObject({ title: 1, veil: 1, pin: { k: 1 } });
    fly(20, goal);
    expect(voyage.over).toBe(true);
    // Nothing fades away: the last picture of the flight is the first one of the venue.
    expect(last).not.toHaveBeenCalled();
    const { center, direction, distance } = goal;
    expect(voyage.camera.position.distanceTo(center.clone().addScaledVector(direction, distance))).toBeLessThan(1e-6);
    expect(voyage.risen).toBeCloseTo(1, 2);
    expect(signs[signs.length - 1]).toMatchObject({ title: 0, veil: 0, pin: { k: 0 } });
    const { town } = made[0];
    expect((town!.cleared[town!.cleared.length - 1] as Room).open).toBe(1);
  });

  it('waits above the town for a venue that is still to come', async () => {
    const { voyage, fly } = start();
    await settled();
    fly(9, 'soon');
    expect(voyage.over).toBe(false);
    expect(voyage.risen).toBe(0);
    fly(10, goal);
    expect(voyage.over).toBe(true);
    expect(voyage.risen).toBeCloseTo(1, 2);
  });

  it('ends above the house where the page shows no venue', async () => {
    const { voyage, signs, last, fly } = start();
    await settled();
    expect(fly(30, null)).toBeLessThan(15);
    expect(voyage.over).toBe(true);
    expect(last).toHaveBeenCalledTimes(1);
    expect(voyage.risen).toBe(0);
    // The page is behind the picture until that fades away as a whole.
    expect(signs[signs.length - 1].veil).toBe(1);
  });

  it('does not take off where nobody has a map', async () => {
    const { voyage, fly } = start({ file: Promise.resolve(null) });
    await settled();
    expect(fly(5, goal)).toBeLessThan(0.2);
    expect(voyage.over).toBe(true);
  });

  it('gives up on a map that does not come, later if it is just being made', () => {
    const never = new Promise<null>(() => undefined);
    expect(start({ file: never }).fly(60, goal)).toBeCloseTo(5, 0);
    expect(start({ file: never, patient: true }).fly(60, goal)).toBeCloseTo(15, 0);
  });

  it('can be cut short at any time', async () => {
    const { voyage, last, fly } = start();
    await settled();
    fly(6, goal);
    voyage.skip();
    fly(1, goal);
    expect(voyage.over).toBe(true);
    expect(last).toHaveBeenCalledTimes(1);
  });

  describe('to another branch', () => {
    const from = { file: Promise.resolve(map), way: [4.1, 4.2] as [number, number] };

    it('leaves the one venue the way it comes to the other', async () => {
      const { voyage, signs, fly } = start({ from });
      voyage.leave(goal);
      await settled();
      voyage.step(gl, STEP, 0, 'soon');
      // At first nothing has happened yet.
      expect(voyage.holds).toBe(true);
      expect(voyage.risen).toBe(1);
      const { center, direction, distance } = goal;
      expect(voyage.camera.position.distanceTo(center.clone().addScaledVector(direction, distance))).toBeLessThan(0.05);
      expect(signs[0].title).toBe(0);

      fly(4, 'soon', () => !voyage.holds);
      expect(voyage.risen).toBe(0);
      expect(made[1].disposed).toBe(false);
      const [right, left] = made as unknown as { stand: THREE.Vector3 }[];
      // The other town lies to the south east on the table as well, its rim well away from this one.
      const way = right.stand.clone().sub(left.stand);
      expect(Math.atan2(way.x, way.z)).toBeCloseTo(Math.atan2(4.1, 4.2), 1);
      expect(Math.hypot(way.x, way.z)).toBeGreaterThan(1400);

      const next = { ...goal, center: new THREE.Vector3(-4, 1.1, 6) };
      fly(20, next);
      expect(voyage.over).toBe(true);
      expect(voyage.risen).toBeCloseTo(1, 2);
      expect(voyage.camera.position.distanceTo(next.center.clone().addScaledVector(direction, distance))).toBeLessThan(1e-6);
      expect(made.map((q) => q.disposed)).toEqual([false, true]);
    });

    it('goes to the other town at once where nobody has a map of this one', async () => {
      const { voyage, fly } = start({ from: { ...from, file: Promise.resolve(null) } });
      voyage.leave(goal);
      await settled();
      fly(3, 'soon', () => !voyage.holds);
      expect(made.map((q) => q.disposed)).toEqual([false, true]);
      fly(20, goal);
      expect(voyage.over).toBe(true);
      expect(voyage.risen).toBeCloseTo(1, 2);
    });

    it('never shows an empty table: the venue stays until the other town can take its place', async () => {
      let come: (file: TownFile) => void = () => undefined;
      const { voyage, signs, fly } = start({ file: new Promise((done) => (come = done)), from: { ...from, file: Promise.resolve(null) } });
      voyage.leave(goal);
      await settled();
      fly(0.3, 'soon');
      expect(signs[signs.length - 1].title).toBe(0);
      // It says where it goes, and that is all that happens.
      fly(5, 'soon');
      expect(signs[signs.length - 1].title).toBe(1);
      expect(voyage).toMatchObject({ holds: true, risen: 1, over: false });
      come(map);
      await settled();
      expect(fly(3, 'soon', () => !voyage.holds)).toBeLessThan(0.7);
      fly(20, goal);
      expect(voyage.over).toBe(true);
    });
  });

  describe('on a slow device', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['performance'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const frames = (ms: number, n: number, { voyage }: ReturnType<typeof start>) => {
      for (let i = 0; i < n; i++) {
        vi.advanceTimersByTime(ms);
        voyage.step(gl, 0.01, 0, goal);
      }
    };

    it('draws with fewer points first, and gives up only when that does not help', async () => {
      const tired = vi.fn();
      const flight = start({ tired });
      await settled();
      frames(20, 40, flight);
      expect(flight.voyage.dots).toBeGreaterThan(1);
      frames(80, 20, flight);
      expect(flight.voyage.dots).toBe(1);
      expect(tired).not.toHaveBeenCalled();
      frames(80, 20, flight);
      expect(tired).toHaveBeenCalled();
    });

    it('bears with it when fewer points are enough', async () => {
      const tired = vi.fn();
      const flight = start({ tired });
      await settled();
      frames(80, 20, flight);
      frames(40, 100, flight);
      expect(flight.voyage.dots).toBe(1);
      expect(tired).not.toHaveBeenCalled();
    });
  });
});
