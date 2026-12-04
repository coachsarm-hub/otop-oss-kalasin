CREATE TABLE "DataImportBatch" (
  "id" UUID NOT NULL,
  "kind" VARCHAR(40) NOT NULL,
  "sourceName" VARCHAR(255) NOT NULL,
  "createdById" UUID NOT NULL,
  "status" VARCHAR(24) NOT NULL,
  "totalRows" INTEGER NOT NULL,
  "createdCount" INTEGER NOT NULL DEFAULT 0,
  "updatedCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DataImportBatch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DataImportBatch_kind_createdAt_idx" ON "DataImportBatch"("kind", "createdAt");
CREATE INDEX "DataImportBatch_createdById_createdAt_idx" ON "DataImportBatch"("createdById", "createdAt");
CREATE INDEX "Organization_otopRegistrationRef_idx" ON "Organization"("otopRegistrationRef");
