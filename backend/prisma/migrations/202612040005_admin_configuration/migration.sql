CREATE TABLE "SystemIntegration" (
  "key" VARCHAR(80) NOT NULL,
  "ciphertext" TEXT NOT NULL,
  "nonce" VARCHAR(64) NOT NULL,
  "authTag" VARCHAR(64) NOT NULL,
  "updatedById" UUID,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SystemIntegration_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "ServiceFormDefinition" (
  "serviceType" VARCHAR(32) NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "fields" JSONB NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" UUID,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ServiceFormDefinition_pkey" PRIMARY KEY ("serviceType")
);

CREATE TABLE "EmailTemplate" (
  "key" VARCHAR(80) NOT NULL,
  "subject" VARCHAR(300) NOT NULL,
  "body" TEXT NOT NULL,
  "updatedById" UUID,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmailTemplate_pkey" PRIMARY KEY ("key")
);

ALTER TABLE "ServiceReport" ADD COLUMN "formData" JSONB NOT NULL DEFAULT '{}'::jsonb;
