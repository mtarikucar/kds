-- AI assistant connections (MCP, OAuth 2.1). New tables only.
-- CreateTable
CREATE TABLE "assistant_clients" (
    "id" TEXT NOT NULL,
    "clientId" VARCHAR(2048) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "redirectUris" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistant_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_access_requests" (
    "id" TEXT NOT NULL,
    "clientRef" TEXT NOT NULL,
    "redirectUri" VARCHAR(2048) NOT NULL,
    "state" TEXT,
    "codeChallenge" VARCHAR(128) NOT NULL,
    "access" VARCHAR(10) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "userId" TEXT,
    "codeHash" TEXT,
    "codeExpiresAt" TIMESTAMP(3),
    "codeUsedAt" TIMESTAMP(3),
    "connectionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_access_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_connections" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientRef" TEXT NOT NULL,
    "access" VARCHAR(10) NOT NULL,
    "tokenVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "assistant_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_tokens" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assistant_clients_clientId_key" ON "assistant_clients"("clientId");

-- CreateIndex
CREATE INDEX "assistant_clients_createdAt_idx" ON "assistant_clients"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_access_requests_codeHash_key" ON "assistant_access_requests"("codeHash");

-- CreateIndex
CREATE INDEX "assistant_access_requests_expiresAt_idx" ON "assistant_access_requests"("expiresAt");

-- CreateIndex
CREATE INDEX "assistant_connections_tenantId_revokedAt_idx" ON "assistant_connections"("tenantId", "revokedAt");

-- CreateIndex
CREATE INDEX "assistant_connections_userId_idx" ON "assistant_connections"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_tokens_tokenHash_key" ON "assistant_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "assistant_tokens_connectionId_idx" ON "assistant_tokens"("connectionId");

-- CreateIndex
CREATE INDEX "assistant_tokens_expiresAt_idx" ON "assistant_tokens"("expiresAt");

-- AddForeignKey
ALTER TABLE "assistant_access_requests" ADD CONSTRAINT "assistant_access_requests_clientRef_fkey" FOREIGN KEY ("clientRef") REFERENCES "assistant_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_connections" ADD CONSTRAINT "assistant_connections_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_connections" ADD CONSTRAINT "assistant_connections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_connections" ADD CONSTRAINT "assistant_connections_clientRef_fkey" FOREIGN KEY ("clientRef") REFERENCES "assistant_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_tokens" ADD CONSTRAINT "assistant_tokens_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "assistant_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

