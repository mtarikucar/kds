-- Reservation origin channel: ONLINE (public widget), PHONE (staff-entered
-- call-in), WALKIN (staff-entered walk-in). Every pre-existing row was
-- created through the public flow, so the default backfills them as ONLINE.
-- Idempotent (IF NOT EXISTS); reversible (down.sql drops exactly this column).

ALTER TABLE "reservations"
  ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'ONLINE';
