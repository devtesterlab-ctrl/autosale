-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "adminNotes" TEXT,
ADD COLUMN     "planExpiresAt" TIMESTAMP(3);
