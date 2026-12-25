-- The phone app: which devices to notify, and when a refresh token was
-- replaced by a newer one (so a phone that lost the answer may ask again).
ALTER TABLE "refresh_tokens" ADD COLUMN "replacedAt" TIMESTAMP(3);

CREATE TABLE "mobile_devices" (
    "id" TEXT NOT NULL,
    "token" VARCHAR(500) NOT NULL,
    "platform" VARCHAR(10) NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "locale" VARCHAR(8),
    "appVersion" VARCHAR(20),
    "muted" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mobile_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mobile_devices_token_key" ON "mobile_devices"("token");
CREATE INDEX "mobile_devices_tenantId_idx" ON "mobile_devices"("tenantId");
CREATE INDEX "mobile_devices_userId_idx" ON "mobile_devices"("userId");

ALTER TABLE "mobile_devices" ADD CONSTRAINT "mobile_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "mobile_devices" ADD CONSTRAINT "mobile_devices_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
