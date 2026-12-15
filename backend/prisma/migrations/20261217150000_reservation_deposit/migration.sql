-- Reservation deposit (kapora) taken by staff outside PayTR.
ALTER TABLE "reservations"
  ADD COLUMN "depositAmount" DECIMAL(10,2),
  ADD COLUMN "depositMethod" TEXT,
  ADD COLUMN "depositStatus" TEXT,
  ADD COLUMN "depositTakenAt" TIMESTAMP(3),
  ADD COLUMN "depositTakenById" TEXT,
  ADD COLUMN "depositAppliedAmount" DECIMAL(10,2),
  ADD COLUMN "depositRefundedAmount" DECIMAL(10,2),
  ADD COLUMN "depositSettledAt" TIMESTAMP(3),
  ADD COLUMN "depositOrderId" TEXT;

CREATE INDEX "reservations_tenantId_branchId_depositStatus_idx" ON "reservations"("tenantId", "branchId", "depositStatus");
