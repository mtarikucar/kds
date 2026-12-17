ALTER TABLE "pos_settings" ADD COLUMN "enableOnlineDelivery" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "onlineDeliveryMinOrder" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN "onlineDeliveryNote" VARCHAR(200),
ADD COLUMN "whatsappOrderNumber" VARCHAR(20);
