import { create } from 'zustand';
import { graphics } from '../floor-plan/venue3d/graphics';

/** Where a venue stands on the map. */
export interface Place {
  name: string;
  /** The restaurant, where it has several branches. */
  of?: string;
  lat: number;
  lng: number;
}

/** A camera flight to a venue; with `from`, it leaves another one first. */
export interface Flight {
  from: Place | null;
  to: Place;
  /** Its place is new: the flight waits until the map of the neighbourhood is ready. */
  fresh?: boolean;
}

interface ArrivalState {
  flight: Flight | null;
  /** The camera is down: the venue below is on its own again. */
  landed: boolean;
  start: (flight: Flight) => void;
  land: () => void;
  end: () => void;
}

/** The flight on screen, if any. `ArrivalHost` plays it over the whole app. */
export const useArrivalStore = create<ArrivalState>()((set) => ({
  flight: null,
  landed: false,
  start: (flight) => set({ flight, landed: false }),
  land: () => set({ landed: true }),
  end: () => set({ flight: null, landed: false }),
}));

const SEEN_KEY = 'arrival.seen';
/** A restaurant that closes at two in the morning is still in the day before. */
const DAY_STARTS_MS = 5 * 3600_000;
const today = () => new Date(Date.now() - DAY_STARTS_MS).toDateString();

/** Has there been no landing since the sign-in, or none yet today? Many stay signed in for weeks. */
export function entryLeft(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) !== today();
  } catch {
    return false;
  }
}

/** One landing per sign-in and day: reloading the page does not fly again. */
export function takeEntry(): boolean {
  if (!entryLeft()) return false;
  try {
    sessionStorage.setItem(SEEN_KEY, today());
    return true;
  } catch {
    return false;
  }
}

/** Called at every sign-in (`authStore`), so that the next dashboard opens with the landing. */
export function resetEntry(): void {
  try {
    sessionStorage.removeItem(SEEN_KEY);
  } catch {
    /* private mode: no landing, nothing else changes */
  }
}

const TIRED_KEY = 'arrival.tired';
const REST_MS = 3 * 24 * 3600_000;
/** Gigabytes; browsers that do not tell are on devices with enough. */
const LEAST_MEMORY = 4;

/** A flight was too much for this device: for a while there is none. */
export function restFromFlying(): void {
  try {
    localStorage.setItem(TIRED_KEY, String(Date.now() + REST_MS));
  } catch {
    /* no storage: the next flight finds out again */
  }
}

/** Is a flight a good idea on this device right now? `asked`: somebody has just pressed the button for it. */
export function canFly(asked = false): boolean {
  if (navigator.onLine === false) return false;
  if (((navigator as { deviceMemory?: number }).deviceMemory ?? LEAST_MEMORY) < LEAST_MEMORY) return false;
  if (asked) return graphics() === 'chip';
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    // Someone who works in 2D, or whose device could not keep up with 3D.
    if (localStorage.getItem('dashboard.venueView') === '2d') return false;
    // Whatever the clock did since: no rest is longer than one.
    const rest = Number(localStorage.getItem(TIRED_KEY)) - Date.now();
    if (rest > 0 && rest <= REST_MS) return false;
  } catch {
    /* no storage: fly */
  }
  return graphics() === 'chip';
}
