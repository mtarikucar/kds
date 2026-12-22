import type { Feature, Polygon, Position } from 'geojson';

type BuildingFeature = { geometry: GeoJSON.Geometry; properties: Record<string, unknown> | null };

const inRing = ([x, y]: Position, ring: Position[]): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/** Metres from a point to the nearest edge of a ring. */
function edgeDistance([x, y]: Position, ring: Position[]): number {
  const perLat = 111_320;
  const perLng = perLat * Math.cos((y * Math.PI) / 180);
  let best = Infinity;
  for (let i = 1; i < ring.length; i++) {
    const ax = (ring[i - 1][0] - x) * perLng;
    const ay = (ring[i - 1][1] - y) * perLat;
    const dx = (ring[i][0] - x) * perLng - ax;
    const dy = (ring[i][1] - y) * perLat - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** How far from the pin a building may stand and still be the venue's. */
const REACH = 25;

/**
 * The real building of a venue: the one its pin stands in, or the closest one
 * beside it (pins often land on the pavement). Slightly enlarged, so that it
 * can be drawn over the city's own copy.
 */
export function venueBuilding(features: BuildingFeature[], pin: Position): Feature<Polygon, { height: number; base: number }> | null {
  let best: { ring: Position[]; distance: number; feature: BuildingFeature } | null = null;
  for (const feature of features) {
    const { geometry } = feature;
    const outlines =
      geometry.type === 'Polygon' ? [geometry.coordinates[0]] : geometry.type === 'MultiPolygon' ? geometry.coordinates.map((p) => p[0]) : [];
    for (const ring of outlines) {
      if (!ring || ring.length < 4) continue;
      const distance = inRing(pin, ring) ? 0 : edgeDistance(pin, ring);
      if (distance <= REACH && (!best || distance < best.distance)) best = { ring, distance, feature };
    }
  }
  if (!best) return null;
  const { ring, feature } = best;
  const cx = ring.reduce((n, p) => n + p[0], 0) / ring.length;
  const cy = ring.reduce((n, p) => n + p[1], 0) / ring.length;
  const grown = ring.map(([x, y]) => [cx + (x - cx) * 1.03, cy + (y - cy) * 1.03]);
  const number = (key: string, or: number) => {
    const n = Number(feature.properties?.[key]);
    return Number.isFinite(n) && n > 0 ? n : or;
  };
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [grown] },
    properties: { height: number('render_height', 6) + 0.4, base: number('render_min_height', 0) },
  };
}
