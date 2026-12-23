import { api } from '../../lib/api';
import type { Place } from './arrivalStore';
import type { TownFile } from './town/map';

/** The real neighbourhoods of the venues, as the server prepares them from open map data. */

/** `TownFile.v` of the maps this app can read. */
const FORMAT = 1;

/** The server is working on it: this long until the next question, and all in all. */
const PAUSE_MS = 900;
const PATIENCE_MS = 14_000;

const kept = new Map<string, Promise<TownFile | null>>();

async function ask(lat: number, lng: number): Promise<TownFile | null> {
  const until = Date.now() + PATIENCE_MS;
  for (;;) {
    // The number of the format is only there for browsers: they keep a file of another one no longer.
    const { status, data } = await api.get<TownFile>('/v1/town-maps', { params: { lat, lng, v: FORMAT } });
    if (status === 200) return data?.v === FORMAT ? data : null;
    if (status !== 202 || Date.now() > until) return null;
    await new Promise((next) => setTimeout(next, PAUSE_MS));
  }
}

/** The one around `place`; `null` when there is none, whatever the reason. Asked for once per visit. */
export function townOf({ lat, lng }: Place): Promise<TownFile | null> {
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  let town = kept.get(key);
  if (!town) {
    town = ask(lat, lng).catch(() => null);
    kept.set(key, town);
    // The next flight asks again.
    void town.then((file) => file || kept.delete(key));
  }
  return town;
}
