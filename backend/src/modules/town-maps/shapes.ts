import ClipperLib from "clipper-lib";

/** Metres from the place: x to the east, y to the south. */
export type Point = [x: number, y: number];
export type Ring = Point[];
/** An outline, and the holes in it. Rings are not closed: the last corner is not the first one again. */
export type Shape = Ring[];

const {
  Clipper,
  ClipperOffset,
  ClipType,
  EndType,
  JoinType,
  JS,
  Paths,
  PolyFillType,
  PolyTree,
  PolyType,
} = ClipperLib;

type Path = { X: number; Y: number }[];

/** Clipper counts in whole numbers: centimetres. */
const CM = 100;
const into = (r: Ring): Path =>
  r.map(([x, y]) => ({ X: Math.round(x * CM), Y: Math.round(y * CM) }));
const back = (p: Path): Ring => p.map(({ X, Y }) => [X / CM, Y / CM]);

const WAYS = {
  union: ClipType.ctUnion,
  difference: ClipType.ctDifference,
  intersection: ClipType.ctIntersection,
};

function run(clipper: any, way: keyof typeof WAYS): Shape[] {
  const tree = new PolyTree();
  const { pftNonZero } = PolyFillType;
  clipper.Execute(WAYS[way], tree, pftNonZero, pftNonZero);
  return JS.PolyTreeToExPolygons(tree).map(
    ({ outer, holes }: { outer: Path; holes: Path[] }) => [
      back(outer),
      ...holes.map(back),
    ],
  );
}

/** Puts shapes together, cuts one lot out of another, or keeps what they share. */
export function combine(
  way: keyof typeof WAYS,
  one: Shape[],
  other: Shape[] = [],
): Shape[] {
  const clipper = new Clipper();
  clipper.StrictlySimple = true;
  // Outlines run one way and holes the other, whatever the source did.
  const put = (shapes: Shape[], type: number) => {
    for (const shape of shapes) {
      const paths = shape.map(into).filter((p) => p.length > 2);
      paths.forEach((p, i) => {
        if (Clipper.Orientation(p) !== (i === 0)) p.reverse();
      });
      clipper.AddPaths(paths, type, true);
    }
  };
  put(one, PolyType.ptSubject);
  put(other, PolyType.ptClip);
  return run(clipper, way);
}

/** Lines as wide as they are in reality, in one piece where they meet. */
export function widen(lines: { at: Ring; width: number }[]): Shape[] {
  const clipper = new Clipper();
  for (const { at, width } of lines) {
    const offset = new ClipperOffset(2, 0.05 * CM);
    offset.AddPath(into(at), JoinType.jtMiter, EndType.etOpenButt);
    const out = new Paths();
    offset.Execute(out, (width / 2) * CM);
    clipper.AddPaths(out, PolyType.ptSubject, true);
  }
  return run(clipper, "union");
}

/** Twice the area; above 0 where the ring runs clockwise on a map. */
export const turning = (r: Ring): number =>
  r.reduce((n, [x, y], i) => {
    const [u, v] = r[(i + 1) % r.length];
    return n + x * v - u * y;
  }, 0);

/** Square metres, without the holes. */
export const areaOf = (s: Shape): number =>
  s.reduce((n, r, i) => n + ((i ? -1 : 1) * Math.abs(turning(r))) / 2, 0);

/** The point a ring would balance on. */
export function middleOf(r: Ring): Point {
  const [ox, oy] = r[0];
  let [a, x, y] = [0, 0, 0];
  r.forEach(([p, q], i) => {
    const [u, v] = r[(i + 1) % r.length];
    const k = (p - ox) * (v - oy) - (u - ox) * (q - oy);
    a += k;
    x += k * (p + u - 2 * ox);
    y += k * (q + v - 2 * oy);
  });
  return Math.abs(a) < 1e-6 ? r[0] : [ox + x / (3 * a), oy + y / (3 * a)];
}

export const far = ([x, y]: Point, [u, v]: Point = [0, 0]): number =>
  Math.hypot(x - u, y - v);

export function inRing([x, y]: Point, r: Ring): boolean {
  let is = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i];
    const [c, d] = r[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) is = !is;
  }
  return is;
}

export const inShape = (p: Point, [outline, ...holes]: Shape): boolean =>
  inRing(p, outline) && !holes.some((hole) => inRing(p, hole));

/** Metres from a point to the line between two others. */
export function toLine([x, y]: Point, [a, b]: Point, [c, d]: Point): number {
  const [u, v] = [c - a, d - b];
  const k = ((x - a) * u + (y - b) * v) / (u * u + v * v || 1);
  const on = Math.max(0, Math.min(1, k));
  return Math.hypot(x - a - u * on, y - b - v * on);
}

/** Metres to the nearest wall; 0 inside. */
export const toRing = (p: Point, r: Ring): number =>
  inRing(p, r)
    ? 0
    : r.reduce(
        (n, q, i) => Math.min(n, toLine(p, q, r[(i + 1) % r.length])),
        Infinity,
      );

/** Leaves out corners that hardly are any: closer than `least` to the line between their neighbours. */
export function tidy(r: Ring, least = 0.25): Ring {
  const out = r.filter(
    (p, i) => far(p, r[(i + r.length - 1) % r.length]) > 0.3,
  );
  for (let i = 0; i < out.length && out.length > 3; ) {
    const before = out[(i + out.length - 1) % out.length];
    const after = out[(i + 1) % out.length];
    if (toLine(out[i], before, after) < least) {
      out.splice(i, 1);
      // The corner before may hardly be one now.
      i = Math.max(0, i - 1);
    } else i++;
  }
  return out;
}

/** A circle around the place. */
export const circle = (radius: number, corners = 180): Ring =>
  Array.from({ length: corners }, (_, i) => {
    const a = (i / corners) * 2 * Math.PI;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });
