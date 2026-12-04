-- CreateIndex
CREATE INDEX "Organization_createdAt_id_idx" ON "Organization"("createdAt", "id");

-- CreateIndex
CREATE INDEX "ServiceRequest_createdAt_idx" ON "ServiceRequest"("createdAt");

-- CreateIndex
CREATE INDEX "OhkShopLink_published_featured_sortOrder_createdAt_idx" ON "OhkShopLink"("published", "featured", "sortOrder", "createdAt");
