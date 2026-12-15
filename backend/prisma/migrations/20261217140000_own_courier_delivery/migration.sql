-- Own-courier delivery (paket servis): address, courier and delivery leg on orders.
ALTER TABLE "orders"
  ADD COLUMN "deliveryAddress" TEXT,
  ADD COLUMN "deliveryStatus" TEXT,
  ADD COLUMN "courierId" TEXT,
  ADD COLUMN "courierAssignedAt" TIMESTAMP(3),
  ADD COLUMN "dispatchedAt" TIMESTAMP(3),
  ADD COLUMN "deliveredAt" TIMESTAMP(3);

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "orders_tenantId_courierId_deliveryStatus_idx" ON "orders"("tenantId", "courierId", "deliveryStatus");

-- Last delivery address per customer, for phone-order prefill.
ALTER TABLE "customers" ADD COLUMN "address" TEXT;
