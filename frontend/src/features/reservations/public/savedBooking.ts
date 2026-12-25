/**
 * The guest's last booking, kept on their own phone so "my reservation" opens
 * without typing the number again. Storage may be blocked; then they type it.
 */
export interface SavedBooking {
  reservationNumber: string;
  contact: string;
}

const keyOf = (tenantId: string) => `reservation:${tenantId}`;

export function saveBooking(tenantId: string, booking: SavedBooking): void {
  try {
    localStorage.setItem(keyOf(tenantId), JSON.stringify(booking));
  } catch {
    /* private mode */
  }
}

export function readBooking(tenantId: string): SavedBooking | null {
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(tenantId)) ?? 'null');
    return saved?.reservationNumber && saved?.contact ? saved : null;
  } catch {
    return null;
  }
}

export function forgetBooking(tenantId: string): void {
  try {
    localStorage.removeItem(keyOf(tenantId));
  } catch {
    /* private mode */
  }
}
