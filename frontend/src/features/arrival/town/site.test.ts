import { describe, expect, it } from 'vitest';
import { Neighbours } from './houses';
import { ROAD, unfold, type Point, type TownMap } from './map';
import { little } from './little.fixture';
import { siteOf } from './site';

const map = (o: Partial<TownMap> = {}): TownMap => ({ ...unfold(little), ...o });
const road = (kind: number, ...at: Point[]) => ({ kind, width: 6, bridge: false, oneWay: false, at });
const site = (m: TownMap) => siteOf(m, new Neighbours(m.houses));
/** Which way of the town comes to lie towards +z, where the door is. */
const front = (m: TownMap) => {
  const { turn } = site(m);
  return [-Math.sin(turn), Math.cos(turn)].map((v) => Math.round(v) + 0);
};

describe('siteOf', () => {
  it('turns the door of the venue to the street in front of its house', () => {
    expect(site(map()).venue).toEqual([0, 0]);
    expect(front(map())).toEqual([0, 1]);
    expect(front(map({ roads: [road(ROAD.street, [11, -40], [11, 40])] }))).toEqual([1, 0]);
    expect(front(map({ roads: [road(ROAD.street, [-40, -10], [40, -10])] }))).toEqual([0, -1]);
  });

  it('would rather have a street than a footpath, even if that is a little nearer', () => {
    expect(front(map({ roads: [road(ROAD.foot, [-40, 9], [40, 9]), road(ROAD.street, [-11, -40], [-11, 40])] }))).toEqual([-1, 0]);
  });

  it('has no door where the house next to it stands', () => {
    // There is one to the east of it: the street behind that is of no use.
    const [own, , , next] = unfold(little).houses;
    const near = { ...next, at: [next.at[0].map(([x, z]): Point => [x - 13, z])] };
    const roads = [road(ROAD.street, [22, -40], [22, 40]), road(ROAD.street, [-40, 26], [40, 26])];
    expect(front(map({ roads, houses: [own, next] }))).toEqual([1, 0]);
    expect(front(map({ roads, houses: [own, near] }))).toEqual([0, 1]);
  });

  it('looks at the nearest road where nobody has drawn a house', () => {
    const roads = [road(ROAD.street, [-30, -40], [-30, 40])];
    expect(site(map({ own: -1, roads })).venue).toEqual([0, 0]);
    expect(front(map({ own: -1, roads }))).toEqual([-1, 0]);
    expect(front(map({ own: -1, roads: [] }))).toEqual([0, 1]);
  });
});
