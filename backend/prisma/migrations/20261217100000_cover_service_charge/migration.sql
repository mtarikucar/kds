-- Kuver (cover) and servis ücreti (service charge).
ALTER TABLE "orders" ADD COLUMN "guestCount" INTEGER;
ALTER TABLE "orders" ADD COLUMN "coverCharge" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "serviceCharge" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "pos_settings" ADD COLUMN "coverChargePerGuest" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "pos_settings" ADD COLUMN "serviceChargePercent" DECIMAL(5,2) NOT NULL DEFAULT 0;
ALTER TABLE "pos_settings" ADD COLUMN "chargesTaxRate" INTEGER NOT NULL DEFAULT 10;
