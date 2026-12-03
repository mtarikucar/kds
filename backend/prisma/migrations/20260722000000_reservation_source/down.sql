-- Rollback for 20260722000000_reservation_source: drops exactly the column
-- the up added. Safe no-op when already reverted; touches no other column
-- or data.

ALTER TABLE "reservations"
  DROP COLUMN IF EXISTS "source";
