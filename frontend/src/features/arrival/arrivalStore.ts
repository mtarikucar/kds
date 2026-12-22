import { create } from 'zustand';

/** Where a venue stands on the map. */
export interface Place {
  name: string;
  lat: number;
  lng: number;
}

/** A camera flight to a venue; with `from`, it leaves another one first. */
export interface Flight {
  from: Place | null;
  to: Place;
}

interface ArrivalState {
  flight: Flight | null;
  /** The camera is down: the venue below may start drawing. */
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

/** One landing per sign-in: reloading the page does not fly again. */
export function takeEntry(): boolean {
  try {
    if (sessionStorage.getItem(SEEN_KEY)) return false;
    sessionStorage.setItem(SEEN_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/** Called at sign-in, so that the next dashboard opens with the landing. */
export function resetEntry(): void {
  try {
    sessionStorage.removeItem(SEEN_KEY);
  } catch {
    /* private mode: no landing, nothing else changes */
  }
}

/** Is a flight a good idea on this device right now? */
export function canFly(): boolean {
  if (navigator.onLine === false) return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    // Someone who works in 2D, or whose device could not keep up with 3D.
    if (localStorage.getItem('dashboard.venueView') === '2d') return false;
  } catch {
    /* no storage: fly */
  }
  return true;
}
