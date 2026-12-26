-- Picking a table in 3D on the reservation page. Additive only.
ALTER TABLE "tables" ADD COLUMN "viewPhotoUrl" TEXT;
ALTER TABLE "reservation_settings" ADD COLUMN "tablePicker3d" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "venue_scans" (
    "id" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "splats" INTEGER NOT NULL,
    "flipped" BOOLEAN NOT NULL DEFAULT false,
    "start" JSONB,
    "spots" JSONB NOT NULL DEFAULT '[]',
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "venue_scans_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "venue_scans_branchId_key" ON "venue_scans"("branchId");
CREATE INDEX "venue_scans_tenantId_branchId_idx" ON "venue_scans"("tenantId", "branchId");

ALTER TABLE "venue_scans" ADD CONSTRAINT "venue_scans_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "venue_scans" ADD CONSTRAINT "venue_scans_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
