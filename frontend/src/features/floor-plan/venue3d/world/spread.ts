/** A label on the screen, in pixels, y downwards. */
export interface Spot {
  left: number;
  right: number;
  top: number;
  foot: number;
  /** It has made way before: then it stays up until there is ample room again. */
  up?: boolean;
  /** How many times its own height it may rise. */
  most?: number;
}

/**
 * How far each label has to rise so that none hides behind a nearer one.
 * `spots`: the nearest first; that one stays where it is.
 */
export function riseApart(spots: Spot[]): number[] {
  const rises: number[] = [];
  spots.forEach((s, i) => {
    const spare = s.up ? -8 : 4;
    const most = (s.most ?? 4) * (s.foot - s.top);
    let rise = 0;
    for (let k = 0; k < i && rise < most; k++) {
      const o = spots[k];
      const [top, foot] = [o.top - rises[k], o.foot - rises[k]];
      if (s.left > o.right - spare || s.right < o.left + spare || s.foot - rise < top + 1 || s.top - rise > foot - 1) continue;
      rise = s.foot - top + 1;
      // Up there it may meet another one.
      k = -1;
    }
    rises.push(rise);
  });
  return rises;
}

/** A panel in an upper corner of the picture: it hides everything above `foot` that lies beyond `edge`; to the right of it there is room (`way` 1), or to the left (-1). */
export interface Cover {
  edge: number;
  foot: number;
  way: 1 | -1;
}
/** Pixels between a label and a panel. */
const GAP = 6;

/** How far to the side a label has to go so that no panel lies over it: half its width at most, or it would not belong to its table any more. */
export function stepAside({ left, right, top }: Spot, covers: Cover[]): number {
  let by = 0;
  for (const { edge, foot, way } of covers) {
    const under = way > 0 ? edge + GAP - left : right + GAP - edge;
    if (top < foot + GAP && under > Math.abs(by)) by = way * Math.min(under, (right - left) / 2);
  }
  return by;
}

/** As small as this they are no more than a colour. */
const LEAST = 0.3;

/**
 * How much smaller labels have to be to find room where they are, `ground`
 * being the point they grow from: 1 as they are. One in five may still have to
 * make way; two tables pushed together do not shrink a whole venue.
 */
export function shrinkToFit(spots: (Spot & { ground: number })[]): number {
  const room = spots.map((s, i) => {
    let least = 1;
    spots.forEach((o, k) => {
      if (k === i) return;
      const aside = Math.abs(s.left + s.right - o.left - o.right) / (s.right - s.left + o.right - o.left - 8);
      const above = Math.abs(s.ground - o.ground) / (Math.max(s.foot - s.top, o.foot - o.top) + 1);
      least = Math.min(least, Math.max(aside, above));
    });
    return least;
  }).sort((a, b) => a - b);
  return Math.max(LEAST, room[Math.floor(room.length / 5)] ?? 1);
}
