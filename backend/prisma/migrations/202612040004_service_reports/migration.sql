CREATE TABLE "ServiceReport" (
  "id" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "actorId" UUID NOT NULL,
  "amphoeCode" VARCHAR(10) NOT NULL,
  "serviceType" VARCHAR(32),
  "outcome" VARCHAR(32) NOT NULL,
  "actionFlags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "notes" VARCHAR(2000) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ServiceReport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ServiceReport_amphoeCode_createdAt_idx" ON "ServiceReport"("amphoeCode", "createdAt");
CREATE INDEX "ServiceReport_sessionId_createdAt_idx" ON "ServiceReport"("sessionId", "createdAt");
CREATE INDEX "ServiceReport_actorId_createdAt_idx" ON "ServiceReport"("actorId", "createdAt");

ALTER TABLE "ServiceReport" ADD CONSTRAINT "ServiceReport_sessionId_fkey"
FOREIGN KEY ("sessionId") REFERENCES "ServiceChatSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServiceReport" ADD CONSTRAINT "ServiceReport_actorId_fkey"
FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
