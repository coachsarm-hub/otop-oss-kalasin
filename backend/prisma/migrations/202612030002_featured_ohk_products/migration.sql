ALTER TABLE "OhkShopLink"
  ADD COLUMN "description" VARCHAR(500),
  ADD COLUMN "imageUrl" VARCHAR(2048),
  ADD COLUMN "featured" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "published" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "OhkShopLink_organizationId_published_featured_sortOrder_idx"
  ON "OhkShopLink"("organizationId", "published", "featured", "sortOrder");
