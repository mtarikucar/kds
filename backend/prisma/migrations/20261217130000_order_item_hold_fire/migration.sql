-- Course firing (marş / bekletme) on order items.
ALTER TABLE "order_items"
  ADD COLUMN "held" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "course" INTEGER,
  ADD COLUMN "firedAt" TIMESTAMP(3);
