import { classifyRings, VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { PMTiles, type Source } from "pmtiles";
import sharp from "sharp";
import type { Point, Ring, Shape } from "./shapes";

/**
 * Open map data around a place: free, and without an account.
 *
 * - Houses, streets, water and green come from Overture Maps (OpenStreetMap,
 *   Microsoft and others; ODbL). Every month it appears on S3 as a few very
 *   big files, of which only the tiles around the place are read. A release
 *   is deleted after two months, so the newest one is looked up each time.
 * - Heights come from the "Terrain Tiles" of the AWS open data programme.
 *
 * Whoever shows something made of it has to name the sources: the web app does
 * so in `arrival/mapCredits.ts`.
 */
const OVERTURE =
  "https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com";
const TERRAIN = "https://elevation-tiles-prod.s3.amazonaws.com/terrarium";

const THEMES = ["buildings", "base", "transportation"];
const WANTED = new Set([
  "building",
  "infrastructure",
  "land",
  "land_use",
  "segment",
  "water",
]);

export interface Place {
  lat: number;
  lng: number;
}

/** One thing on the map: what is said about it, and where it is, in metres from the place. */
export interface Feature {
  is: Record<string, any>;
  points: Point[];
  lines: Ring[];
  shapes: Shape[];
}

/** Features by the name of their layer. */
export type Layers = Record<string, Feature[]>;

/** Heights in metres, `up[row from the north][column from the west]`; `from` and `step` in metres from the place. */
export interface Heights {
  from: number;
  step: number;
  n: number;
  up: number[][];
}

const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** Metres in one degree to the east and to the north; exact enough for a few streets. */
const degree = (lat: number): Point => [111320 * Math.cos(rad(lat)), 110574];

/** Where a place lies on the square map of the world, counted in tiles. */
function tileAt({ lat, lng }: Place, zoom: number): Point {
  const n = 2 ** zoom;
  const north = Math.asinh(Math.tan(rad(lat))) / Math.PI;
  return [((lng + 180) / 360) * n, ((1 - north) / 2) * n];
}

function tilesAround(place: Place, metres: number, zoom: number): Point[] {
  const n = 2 ** zoom;
  const [x, y] = tileAt(place, zoom);
  const reach = metres / ((40075016.7 * Math.cos(rad(place.lat))) / n);
  const span = (v: number) => {
    const [from, to] = [Math.floor(v - reach), Math.floor(v + reach)];
    return Array.from({ length: to - from + 1 }, (_, i) => from + i).filter(
      (i) => i >= 0 && i < n,
    );
  };
  return span(x).flatMap((i) => span(y).map((j): Point => [i, j]));
}

async function ask(url: string, signal: AbortSignal, range?: string) {
  const answer = await fetch(url, {
    signal,
    headers: range ? { Range: range } : {},
  });
  // Without the range the answer would be the whole world.
  if (answer.status === (range ? 206 : 200)) return answer;
  await answer.body?.cancel();
  throw new Error(`${answer.status} from ${url}`);
}

/** Parts of a very big file. */
class Parts implements Source {
  constructor(
    private readonly url: string,
    private readonly signal: AbortSignal,
  ) {}

  getKey = () => this.url;

  async getBytes(offset: number, length: number) {
    const range = `bytes=${offset}-${offset + length - 1}`;
    const answer = await ask(this.url, this.signal, range);
    return { data: await answer.arrayBuffer() };
  }
}

/** What one tile holds within `metres` of the place, added to `layers`. */
export function readTile(
  data: ArrayBuffer,
  [zoom, x, y]: [zoom: number, x: number, y: number],
  place: Place,
  metres: number,
  layers: Layers,
) {
  const n = 2 ** zoom;
  const [east, north] = degree(place.lat);
  const tile = new VectorTile(new PbfReader(new Uint8Array(data)));
  for (const [name, layer] of Object.entries(tile.layers)) {
    if (!WANTED.has(name)) continue;
    const list = (layers[name] ??= []);
    const at = (p: { x: number; y: number }): Point => {
      const [u, v] = [
        (x + p.x / layer.extent) / n,
        (y + p.y / layer.extent) / n,
      ];
      const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) / rad(1);
      return [(u * 360 - 180 - place.lng) * east, (place.lat - lat) * north];
    };
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      const raw = feature.loadGeometry();
      const corners = raw.flat().map(at);
      const beyond = (axis: 0 | 1) =>
        corners.every((p) => p[axis] > metres) ||
        corners.every((p) => p[axis] < -metres);
      if (beyond(0) || beyond(1)) continue;
      list.push({
        is: feature.properties,
        points: feature.type === 1 ? corners : [],
        lines: feature.type === 2 ? raw.map((line) => line.map(at)) : [],
        // Tiles close their rings, shapes do not.
        shapes:
          feature.type === 3
            ? classifyRings(raw).map((s) =>
                s.map((r) => r.slice(0, -1).map(at)),
              )
            : [],
      });
    }
  }
}

async function readRelease(
  release: string,
  place: Place,
  metres: number,
  signal: AbortSignal,
): Promise<Layers> {
  const layers: Layers = {};
  await Promise.all(
    THEMES.map(async (theme) => {
      const url = `${OVERTURE}/tiles/${release}/${theme}.pmtiles`;
      const archive = new PMTiles(new Parts(url, signal));
      const { maxZoom } = await archive.getHeader();
      await Promise.all(
        tilesAround(place, metres, maxZoom).map(async ([x, y]) => {
          const tile = await archive.getZxy(maxZoom, x, y);
          if (tile) readTile(tile.data, [maxZoom, x, y], place, metres, layers);
        }),
      );
    }),
  );
  return layers;
}

/** Everything on the map within `metres` of a place, from the newest release that can be read. */
export async function mapAround(
  place: Place,
  metres: number,
  signal: AbortSignal,
): Promise<{ release: string; layers: Layers }> {
  const url = `${OVERTURE}/?list-type=2&prefix=tiles/&delimiter=/`;
  const list = await (await ask(url, signal)).text();
  const releases = [...list.matchAll(/<Prefix>tiles\/(\d[\d.-]*)\/<\/Prefix>/g)]
    .map(([, name]) => name)
    .sort();
  const [newest, before] = releases.reverse();
  if (!newest) throw new Error("no release of the open map found");
  const read = async (release: string) => ({
    release,
    layers: await readRelease(release, place, metres, signal),
  });
  // A new release appears file by file: until it is complete, the one before will do.
  return read(newest).catch((e) => {
    if (!before || signal.aborted) throw e;
    return read(before);
  });
}

/** Heights of the land within `metres` of a place, as measured from space, some 30 metres apart. */
export async function heightsAround(
  place: Place,
  metres: number,
  signal: AbortSignal,
): Promise<Heights> {
  const zoom = 14;
  const size = 256;
  const step = 7.5;
  const tiles = new Map<string, Buffer>();
  await Promise.all(
    tilesAround(place, metres + 2 * step, zoom).map(async ([x, y]) => {
      const answer = await ask(`${TERRAIN}/${zoom}/${x}/${y}.png`, signal);
      const png = Buffer.from(await answer.arrayBuffer());
      tiles.set(`${x},${y}`, await sharp(png).removeAlpha().raw().toBuffer());
    }),
  );
  /** A height is written into the three colours of a point. */
  const point = (u: number, v: number) => {
    const [i, j] = [Math.floor(u / size), Math.floor(v / size)];
    const tile = tiles.get(`${i},${j}`);
    if (!tile) return 0;
    const k = ((v - j * size) * size + (u - i * size)) * 3;
    return tile[k] * 256 + tile[k + 1] + tile[k + 2] / 256 - 32768;
  };
  const [east, north] = degree(place.lat);
  const n = Math.floor((2 * metres) / step) + 1;
  const up = Array.from({ length: n }, (_, row) =>
    Array.from({ length: n }, (_, column) => {
      const [x, y] = [-metres + column * step, -metres + row * step];
      const there = { lat: place.lat - y / north, lng: place.lng + x / east };
      const [u, v] = tileAt(there, zoom).map((t) => t * size - 0.5);
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [a, b] = [u - i, v - j];
      return (
        (point(i, j) * (1 - a) + point(i + 1, j) * a) * (1 - b) +
        (point(i, j + 1) * (1 - a) + point(i + 1, j + 1) * a) * b
      );
    }),
  );
  return { from: -metres, step, n, up };
}
