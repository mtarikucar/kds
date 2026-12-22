import { useEffect, useRef } from 'react';
import { Map as CityMap, Marker, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Flight, Place } from './arrivalStore';
import { FACADES, cityStyle } from './cityStyle';
import { FACADE_SCALE, drawFacade } from './facade';
import { landing, planFlight, plunge, type Shot } from './flightPlan';
import { venueBuilding } from './venueBuilding';

setWorkerUrl(workerUrl);

/** No city after this long: skip the flight, never hold anybody up. */
const START_LIMIT = 7000;
/** The longest a waypoint waits for its streets to load. */
const CATCH_UP = 1500;

const EASE: Record<Shot['ease'], (t: number) => number> = {
  glide: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  snap: (t) => 1 - (1 - t) ** 4,
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Resolves when everything in view is drawn, or after `limit`. */
const settled = (map: CityMap, limit: number) =>
  new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => done(false), limit);
    const onIdle = () => done(true);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      map.off('idle', onIdle);
      resolve(ok);
    };
    map.on('idle', onIdle);
    map.triggerRepaint();
  });

const camera = ({ center, zoom, pitch, bearing }: Shot) => ({ center, zoom, pitch, bearing });

/** Name sign over the building. */
function sign(name: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'pointer-events-none flex flex-col items-center';
  const label = document.createElement('div');
  label.className = 'rounded-full bg-orange-500 px-4 py-1.5 text-sm font-bold text-white shadow-xl ring-2 ring-white';
  label.textContent = name;
  const stem = document.createElement('div');
  stem.className = 'h-24 w-0.5 bg-white shadow';
  el.append(label, stem);
  return el;
}

/** Lights up the venue's own building and stands its sign on it. */
function markVenue(map: CityMap, place: Place, marker?: Marker) {
  const pin: [number, number] = [place.lng, place.lat];
  map.getSource<GeoJSONSource>('pin')?.setData({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: pin } });
  const building = venueBuilding(map.querySourceFeatures('city', { sourceLayer: 'building' }), pin);
  if (!building) return;
  map.getSource<GeoJSONSource>('venue')?.setData(building);
  const ring = building.geometry.coordinates[0].slice(1);
  marker?.setLngLat([ring.reduce((n, p) => n + p[0], 0) / ring.length, ring.reduce((n, p) => n + p[1], 0) / ring.length]);
}

interface Props {
  flight: Flight;
  /** The city is on screen and the camera is about to move. */
  onStart: () => void;
  onLand: () => void;
  /** No map on this device or connection. */
  onFail: () => void;
}

/** Plays one flight over the real city. Loaded on demand: use `ArrivalHost`. */
export default function FlightMap({ flight, onStart, onLand, onFail }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onStart, onLand, onFail });
  handlers.current = { onStart, onLand, onFail };

  useEffect(() => {
    let over = false;
    let map: CityMap;
    try {
      map = new CityMap({
        container: host.current!,
        style: cityStyle,
        ...camera(planFlight(flight)[0]),
        interactive: false,
        attributionControl: false,
        maxPitch: 80,
        fadeDuration: 0,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      });
    } catch {
      handlers.current.onFail();
      return;
    }

    map.on('style.load', () => {
      for (const f of FACADES) map.addImage(f.id, drawFacade(f.wall, f.glass), { pixelRatio: FACADE_SCALE });
    });

    // Any piece of the city arrived. Tiles that fail later only leave gaps.
    let city = false;
    map.on('sourcedata', (e) => {
      if (e.sourceId === 'city' && e.tile) city = true;
    });

    const fly = async () => {
      const shots = planFlight(flight);
      const loaded = await Promise.race([
        new Promise<boolean>((resolve) => map.once('load', () => resolve(true))),
        wait(START_LIMIT).then(() => false),
      ]);
      if (over) return;
      if (!loaded) return handlers.current.onFail();
      const stand = (p: Place) => new Marker({ element: sign(p.name), anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map);
      const there = stand(flight.to);
      if (!flight.from) {
        // Fetch the ground first, behind the clouds, so that the dive never
        // outruns its own streets.
        map.jumpTo(camera(landing(flight.to)));
        await settled(map, 3500);
        if (over) return;
        markVenue(map, flight.to, there);
        map.jumpTo(camera(shots[0]));
        await settled(map, 2500);
        if (over) return;
      }
      if (flight.from) {
        await settled(map, 3000);
        if (over) return;
        markVenue(map, flight.from, stand(flight.from));
      }
      if (!city) return handlers.current.onFail();
      handlers.current.onStart();
      await wait(shots[0].hold);
      for (const shot of shots.slice(1)) {
        if (over) return;
        map.easeTo({ ...camera(shot), duration: shot.ms, easing: EASE[shot.ease], essential: true });
        await wait(shot.ms);
        if (over) return;
        const [caughtUp] = await Promise.all([shot.hold ? settled(map, CATCH_UP) : true, wait(shot.hold)]);
        if (caughtUp && shot.zoom >= 14 && shot.center[0] === flight.to.lng && shot.center[1] === flight.to.lat) markVenue(map, flight.to, there);
      }
      if (over) return;
      handlers.current.onLand();
      const last = plunge(flight.to);
      map.easeTo({ ...camera(last), duration: last.ms, easing: (t) => t * t, essential: true });
    };
    void fly();

    const lost = () => handlers.current.onFail();
    map.on('webglcontextlost', lost);
    return () => {
      over = true;
      map.off('webglcontextlost', lost);
      map.remove();
    };
  }, [flight]);

  return <div ref={host} className="h-full w-full" />;
}
