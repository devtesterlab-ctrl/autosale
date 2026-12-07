-- AlterTable
ALTER TABLE "vehicles" ADD COLUMN     "instagramPostId" TEXT,
ADD COLUMN     "instagramPublishedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "social_integrations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "instagramAccountId" TEXT,
    "instagramUsername" TEXT,
    "metaAccessToken" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "social_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "social_integrations_tenantId_key" ON "social_integrations"("tenantId");

-- AddForeignKey
ALTER TABLE "social_integrations" ADD CONSTRAINT "social_integrations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
