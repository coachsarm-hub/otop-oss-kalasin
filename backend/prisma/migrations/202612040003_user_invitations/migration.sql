CREATE TABLE "UserInvitation" (
  "id" UUID NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "displayName" VARCHAR(160) NOT NULL,
  "role" "UserRole" NOT NULL,
  "amphoeCode" VARCHAR(10),
  "isPasswordReset" BOOLEAN NOT NULL DEFAULT false,
  "tokenHash" VARCHAR(64) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserInvitation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserInvitation_tokenHash_key" ON "UserInvitation"("tokenHash");
CREATE INDEX "UserInvitation_email_createdAt_idx" ON "UserInvitation"("email", "createdAt");
CREATE INDEX "UserInvitation_expiresAt_usedAt_idx" ON "UserInvitation"("expiresAt", "usedAt");
