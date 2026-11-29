-- School branding (Super Admin), languages, school domains and the sign-in hand-off (docs/branding/).
-- CreateEnum
CREATE TYPE "Language" AS ENUM ('SO', 'AR', 'EN');

-- CreateEnum
CREATE TYPE "BrandingStatus" AS ENUM ('DEFAULT', 'ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "BrandingAssetKind" AS ENUM ('LOGO_LIGHT', 'LOGO_DARK', 'LOGO_PDF', 'FAVICON', 'APP_ICON');

-- CreateEnum
CREATE TYPE "BrandingAssetStatus" AS ENUM ('PENDING', 'READY', 'REJECTED');

-- CreateEnum
CREATE TYPE "SchoolDomainStatus" AS ENUM ('PENDING', 'VERIFIED', 'ACTIVE', 'FAILED', 'REMOVED');

-- AlterTable
ALTER TABLE "FeeInvoice" ADD COLUMN     "schoolBrandingVersionId" TEXT;

-- AlterTable
ALTER TABLE "FeeReceipt" ADD COLUMN     "schoolBrandingVersionId" TEXT;

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "slug" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "language" "Language";

-- CreateTable
CREATE TABLE "SchoolBranding" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "status" "BrandingStatus" NOT NULL DEFAULT 'DEFAULT',
    "activeVersionId" TEXT,
    "draft" JSONB NOT NULL DEFAULT '{}',
    "draftRevision" INTEGER NOT NULL DEFAULT 0,
    "draftUpdatedAt" TIMESTAMP(3),
    "draftUpdatedById" TEXT,
    "draftUpdatedByName" TEXT,
    "statusChangedAt" TIMESTAMP(3),
    "statusChangedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolBranding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolBrandingVersion" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "logoLightId" TEXT,
    "logoDarkId" TEXT,
    "logoPdfId" TEXT,
    "faviconId" TEXT,
    "appIconId" TEXT,
    "pdfLogo" TEXT,
    "summary" TEXT NOT NULL,
    "restoredFromVersion" INTEGER,
    "publishedById" TEXT,
    "publishedByName" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SchoolBrandingVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrandingAsset" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" "BrandingAssetKind" NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "extension" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "sha256" TEXT,
    "bucket" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "status" "BrandingAssetStatus" NOT NULL DEFAULT 'PENDING',
    "statusReason" TEXT,
    "uploadedById" TEXT,
    "uploadedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "BrandingAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolDomain" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "status" "SchoolDomainStatus" NOT NULL DEFAULT 'PENDING',
    "verificationToken" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "sslStatus" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "hostingAdded" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedByName" TEXT,

    CONSTRAINT "SchoolDomain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginHandoff" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "targetOrigin" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginHandoff_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SchoolBranding_schoolId_key" ON "SchoolBranding"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "SchoolBranding_activeVersionId_key" ON "SchoolBranding"("activeVersionId");

-- CreateIndex
CREATE INDEX "SchoolBrandingVersion_logoLightId_idx" ON "SchoolBrandingVersion"("logoLightId");

-- CreateIndex
CREATE INDEX "SchoolBrandingVersion_logoDarkId_idx" ON "SchoolBrandingVersion"("logoDarkId");

-- CreateIndex
CREATE INDEX "SchoolBrandingVersion_logoPdfId_idx" ON "SchoolBrandingVersion"("logoPdfId");

-- CreateIndex
CREATE INDEX "SchoolBrandingVersion_faviconId_idx" ON "SchoolBrandingVersion"("faviconId");

-- CreateIndex
CREATE INDEX "SchoolBrandingVersion_appIconId_idx" ON "SchoolBrandingVersion"("appIconId");

-- CreateIndex
CREATE UNIQUE INDEX "SchoolBrandingVersion_schoolId_version_key" ON "SchoolBrandingVersion"("schoolId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "BrandingAsset_storageKey_key" ON "BrandingAsset"("storageKey");

-- CreateIndex
CREATE INDEX "BrandingAsset_schoolId_kind_status_idx" ON "BrandingAsset"("schoolId", "kind", "status");

-- CreateIndex
CREATE INDEX "SchoolDomain_schoolId_status_idx" ON "SchoolDomain"("schoolId", "status");

-- CreateIndex
CREATE INDEX "SchoolDomain_hostname_idx" ON "SchoolDomain"("hostname");

-- CreateIndex
CREATE UNIQUE INDEX "LoginHandoff_codeHash_key" ON "LoginHandoff"("codeHash");

-- CreateIndex
CREATE INDEX "LoginHandoff_expiresAt_idx" ON "LoginHandoff"("expiresAt");

-- CreateIndex
CREATE INDEX "LoginHandoff_userId_idx" ON "LoginHandoff"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "School_slug_key" ON "School"("slug");

-- AddForeignKey
ALTER TABLE "FeeReceipt" ADD CONSTRAINT "FeeReceipt_schoolBrandingVersionId_fkey" FOREIGN KEY ("schoolBrandingVersionId") REFERENCES "SchoolBrandingVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeInvoice" ADD CONSTRAINT "FeeInvoice_schoolBrandingVersionId_fkey" FOREIGN KEY ("schoolBrandingVersionId") REFERENCES "SchoolBrandingVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolBranding" ADD CONSTRAINT "SchoolBranding_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolBranding" ADD CONSTRAINT "SchoolBranding_activeVersionId_fkey" FOREIGN KEY ("activeVersionId") REFERENCES "SchoolBrandingVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolBrandingVersion" ADD CONSTRAINT "SchoolBrandingVersion_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolBrandingVersion" ADD CONSTRAINT "SchoolBrandingVersion_logoLightId_fkey" FOREIGN KEY ("logoLightId") REFERENCES "BrandingAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolBrandingVersion" ADD CONSTRAINT "SchoolBrandingVersion_logoDarkId_fkey" FOREIGN KEY ("logoDarkId") REFERENCES "BrandingAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolBrandingVersion" ADD CONSTRAINT "SchoolBrandingVersion_logoPdfId_fkey" FOREIGN KEY ("logoPdfId") REFERENCES "BrandingAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolBrandingVersion" ADD CONSTRAINT "SchoolBrandingVersion_faviconId_fkey" FOREIGN KEY ("faviconId") REFERENCES "BrandingAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolBrandingVersion" ADD CONSTRAINT "SchoolBrandingVersion_appIconId_fkey" FOREIGN KEY ("appIconId") REFERENCES "BrandingAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandingAsset" ADD CONSTRAINT "BrandingAsset_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolDomain" ADD CONSTRAINT "SchoolDomain_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoginHandoff" ADD CONSTRAINT "LoginHandoff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A host name belongs to at most one school while it is not removed; one custom domain per school.
CREATE UNIQUE INDEX "SchoolDomain_hostname_live_key" ON "SchoolDomain"("hostname") WHERE "status" <> 'REMOVED';
CREATE UNIQUE INDEX "SchoolDomain_school_live_key" ON "SchoolDomain"("schoolId") WHERE "status" <> 'REMOVED';
ALTER TABLE "SchoolDomain" ADD CONSTRAINT "SchoolDomain_hostname_check" CHECK ("hostname" = lower("hostname") AND "hostname" ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$');

-- Subdomain slugs: lower-case letters, digits and inner hyphens (reserved words are refused by the API).
ALTER TABLE "School" ADD CONSTRAINT "School_slug_check" CHECK ("slug" IS NULL OR "slug" ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$');

-- Branding objects stay inside their school's prefix.
ALTER TABLE "BrandingAsset" ADD CONSTRAINT "BrandingAsset_key_check" CHECK ("storageKey" LIKE 'schools/' || lower("schoolId") || '/branding/%');

-- Published versions are never changed.
CREATE FUNCTION "school_branding_version_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'A published branding version cannot be changed.';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "SchoolBrandingVersion_no_update" BEFORE UPDATE ON "SchoolBrandingVersion" FOR EACH ROW EXECUTE FUNCTION "school_branding_version_immutable"();
