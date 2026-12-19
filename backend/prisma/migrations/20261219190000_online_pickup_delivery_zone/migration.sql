-- Online gel-al, teslimat ücreti / alanı, Google yorum QR'ı (pos_settings)
-- and the per-order delivery fee (orders). Additive columns with defaults.
ALTER TABLE "pos_settings" ADD COLUMN IF NOT EXISTS "enableOnlinePickup" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "onlineDeliveryFee" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "onlineDeliveryFreeOver" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "onlineDeliveryRadiusKm" DECIMAL(6,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "googleReviewUrl" VARCHAR(500);

ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deliveryFee" DECIMAL(14,2) NOT NULL DEFAULT 0;
