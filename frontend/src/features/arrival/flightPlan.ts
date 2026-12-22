import type { Flight, Place } from './arrivalStore';

/** One camera move. `hold` waits after it, letting the map catch up. */
export interface Shot {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  ms: number;
  hold: number;
  ease: 'glide' | 'snap';
}

const EARTH_CIRCUMFERENCE = 40_075_017;

export function metresBetween(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return (EARTH_CIRCUMFERENCE / Math.PI) * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The zoom from which two places `metres` apart are both well in view. */
export function zoomToSee(metres: number, lat: number): number {
  const span = Math.max(1, metres) * 1.6;
  // A 512 px tile shows the whole Earth at zoom 0; count on 600 px of view.
  const zoom = Math.log2((EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180) * 600) / (512 * span));
  return Math.min(13.5, Math.max(4.5, zoom));
}

const at = (p: Place): [number, number] => [p.lng, p.lat];

/** Where every flight ends: low over the street, looking at the building. */
export const landing = (p: Place): Shot => ({
  center: at(p), zoom: 17.7, pitch: 60, bearing: 24, ms: 2600, hold: 900, ease: 'glide',
});

/** Into the roof, while the city gives way to the venue's own 3D view. */
export const plunge = (p: Place): Shot => ({ ...landing(p), zoom: 19.2, pitch: 48, ms: 1700, hold: 0 });

/**
 * The first shot is where the camera starts (its `ms` is not used).
 *
 * Signing in: from high above the city, in one long dive. Changing branch:
 * straight up in steps, across the map, and down again in steps.
 */
export function planFlight({ from, to }: Flight): Shot[] {
  if (!from) {
    return [
      { center: at(to), zoom: 11.6, pitch: 74, bearing: -50, ms: 0, hold: 500, ease: 'glide' },
      { center: at(to), zoom: 15.4, pitch: 66, bearing: -12, ms: 3000, hold: 0, ease: 'glide' },
      landing(to),
    ];
  }
  const top = zoomToSee(metresBetween(from, to), (from.lat + to.lat) / 2);
  const middle = (top + 16) / 2;
  const above = (p: Place, zoom: number, hold = 260): Shot => ({
    center: at(p), zoom, pitch: 0, bearing: 0, ms: 420, hold, ease: 'snap',
  });
  return [
    { ...landing(from), ms: 0, hold: 350 },
    above(from, 16),
    above(from, middle),
    above(from, top),
    { ...above(to, top), ms: 1300, ease: 'glide' },
    above(to, middle, 420),
    above(to, 16, 420),
    { ...landing(to), ms: 1900 },
  ];
}
