-- Order controls: per-user permissions, manager approval PIN, cancel reason,
-- complimentary (ikram) lines and the append-only order audit log.
ALTER TABLE "users" ADD COLUMN "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "users" ADD COLUMN "maxDiscountPercent" INTEGER;
ALTER TABLE "users" ADD COLUMN "approvalPinHash" TEXT;

ALTER TABLE "orders" ADD COLUMN "cancelledById" TEXT;
ALTER TABLE "orders" ADD COLUMN "cancelReason" TEXT;

ALTER TABLE "order_items" ADD COLUMN "isComplimentary" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "order_audit_events" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT,
    "orderId" TEXT,
    "orderNumber" TEXT,
    "type" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reason" TEXT,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "actorRole" TEXT,
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_audit_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "order_audit_events_tenantId_createdAt_idx" ON "order_audit_events"("tenantId", "createdAt");
CREATE INDEX "order_audit_events_tenantId_branchId_createdAt_idx" ON "order_audit_events"("tenantId", "branchId", "createdAt");
CREATE INDEX "order_audit_events_orderId_idx" ON "order_audit_events"("orderId");
ALTER TABLE "order_audit_events" ADD CONSTRAINT "order_audit_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Z raporu: günün indirim / iptal / ikram / kalem silme özeti.
ALTER TABLE "z_reports" ADD COLUMN "controlSummary" JSONB;
