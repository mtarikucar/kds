/**
 * Origin channel of a reservation row (Reservation.source, TEXT column).
 * ONLINE — public booking widget (the only pre-source write path; column
 * default backfills legacy rows). PHONE / WALKIN — staff-entered via
 * POST /reservations.
 */
export enum ReservationSource {
  ONLINE = "ONLINE",
  PHONE = "PHONE",
  WALKIN = "WALKIN",
}
