import { COVER, HOUSE, ROAD, type Ring, type TownFile } from './map';

/** A town of a few houses at the water, the way the server hands one out. */

/** In metres, as steps of tenths of a metre. */
const packed = (r: Ring) => {
  let [x, z] = [0, 0];
  return r.flatMap(([u, v]) => {
    const step = [Math.round(u * 10) - x, Math.round(v * 10) - z];
    x += step[0];
    z += step[1];
    return step;
  });
};
const box = (x: number, z: number, w: number, d: number): Ring => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
const inwards = (r: Ring): Ring => [...r].reverse();
const RADIUS = 100;
/** The part of the rim between two angles, from +x towards +z. */
const rim = (from: number, to: number): Ring => Array.from({ length: 33 }, (_, i) => {
  const a = from + ((to - from) * i) / 32;
  return [Math.cos(a) * RADIUS, Math.sin(a) * RADIUS];
});
/** The water begins 70 metres to the south. */
const SHORE = Math.asin(0.7);

export const little: TownFile = {
  v: 1,
  radius: RADIUS,
  sea: 5,
  ground: { from: -120, step: 120, size: 3, up: [40, 40, 40, 30, 30, 30, 20, 20, 20] },
  land: [[packed(rim(Math.PI - SHORE, 2 * Math.PI + SHORE))]],
  water: [[packed(rim(SHORE, Math.PI - SHORE))]],
  decks: [[packed(box(20, 72, 8, 12))]],
  bridges: [[packed(box(-30, 80, 9, 30))]],
  covers: [[COVER.park, packed(box(60, 30, 30, 20))]],
  roads: [
    [ROAD.street, 60, 2, packed([[-60, 12], [60, 12]])],
    [ROAD.foot, 20, 0, packed([[-8, -60], [-8, 12]])],
    [ROAD.main, 90, 1, packed([[-30, 60], [-30, 97]])],
  ],
  routes: [packed([[20, 82], [50, 84]])],
  crossings: [[0, 120, 90, 60]],
  lights: [[100, 160]],
  trees: [[550, 300], [620, 320]],
  minarets: [[-300, -300]],
  own: 0,
  houses: [
    [HOUSE.house, 124, 1, packed(box(0, 0, 10, 8))],
    [HOUSE.large, 180, 0, packed(box(40, -30, 20, 20)), packed(inwards(box(40, -30, 6, 6)))],
    [HOUSE.mosque, 150, 0, packed(box(-40, -40, 20, 20))],
    [HOUSE.house, 90, 0, packed([[20, -4], [34, -4], [34, 6], [28, 6], [28, 2], [20, 2]])],
    [HOUSE.shed, 30, 0, packed(box(-20, 30, 5, 4))],
  ],
};
