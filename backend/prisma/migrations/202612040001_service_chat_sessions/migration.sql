CREATE TABLE "ServiceChatSession" (
  "id" UUID NOT NULL,
  "identityType" VARCHAR(20) NOT NULL,
  "displayName" VARCHAR(160) NOT NULL,
  "phone" VARCHAR(40),
  "amphoeCode" VARCHAR(10) NOT NULL,
  "serviceType" VARCHAR(32),
  "consentedAt" TIMESTAMP(3) NOT NULL,
  "sessionTokenHash" VARCHAR(64) NOT NULL,
  "organizationId" UUID,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ServiceChatSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ServiceChatMessage" (
  "id" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "role" VARCHAR(20) NOT NULL,
  "content" TEXT NOT NULL,
  "citations" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ServiceChatMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ServiceChatSession_sessionTokenHash_key" ON "ServiceChatSession"("sessionTokenHash");
CREATE INDEX "ServiceChatSession_organizationId_createdAt_idx" ON "ServiceChatSession"("organizationId", "createdAt");
CREATE INDEX "ServiceChatSession_amphoeCode_createdAt_idx" ON "ServiceChatSession"("amphoeCode", "createdAt");
CREATE INDEX "ServiceChatSession_expiresAt_idx" ON "ServiceChatSession"("expiresAt");
CREATE INDEX "ServiceChatMessage_sessionId_createdAt_idx" ON "ServiceChatMessage"("sessionId", "createdAt");

ALTER TABLE "ServiceChatSession"
  ADD CONSTRAINT "ServiceChatSession_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ServiceChatMessage"
  ADD CONSTRAINT "ServiceChatMessage_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "ServiceChatSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
