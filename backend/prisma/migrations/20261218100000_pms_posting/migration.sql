-- Room charges posted to a hotel PMS (HotelRunner).
CREATE TABLE "pms_postings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT,
    "orderId" TEXT NOT NULL,
    "paymentId" TEXT,
    "provider" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "reservationRef" TEXT NOT NULL,
    "roomNumber" TEXT,
    "guestName" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "pms_postings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pms_postings_paymentId_key" ON "pms_postings"("paymentId");
CREATE UNIQUE INDEX "pms_postings_transactionId_key" ON "pms_postings"("transactionId");
CREATE INDEX "pms_postings_tenantId_createdAt_idx" ON "pms_postings"("tenantId", "createdAt");
CREATE INDEX "pms_postings_tenantId_orderId_idx" ON "pms_postings"("tenantId", "orderId");
