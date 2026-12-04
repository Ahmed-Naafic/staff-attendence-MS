-- Fee levels (docs/business-rules.md -> Fee Management -> Fee structures): a monthly fee can be set
-- for a class (FeeStructureRate, as before), a section or a family (FeeLevelFee, new), or a student
-- (StudentFeeAdjustment, as before). The most specific one applies. Only new objects are added:
-- existing rows are not changed (FeeObligation.feeLevel stays null on fees charged before; it is read
-- as STUDENT when adjustmentId is set, else CLASS).

-- CreateEnum
CREATE TYPE "FeeLevel" AS ENUM ('CLASS', 'SECTION', 'FAMILY', 'STUDENT');

-- CreateEnum
CREATE TYPE "FamilyFeeMode" AS ENUM ('TOTAL', 'EACH');

-- AlterTable
ALTER TABLE "FeeObligation" ADD COLUMN     "feeLevel" "FeeLevel",
ADD COLUMN     "levelFeeId" TEXT;

-- CreateTable
CREATE TABLE "FeeLevelFee" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "academicYearId" TEXT NOT NULL,
    "level" "FeeLevel" NOT NULL,
    "sectionId" TEXT,
    "familyKey" TEXT,
    "familyPhone" TEXT,
    "familyName" TEXT,
    "familyMode" "FamilyFeeMode",
    "freeStudentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "amount" INTEGER NOT NULL,
    "fromMonth" DATE NOT NULL,
    "toMonth" DATE,
    "reason" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdByRole" "Role",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endedByName" TEXT,
    "endReason" TEXT,

    CONSTRAINT "FeeLevelFee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FeeLevelFee_schoolId_academicYearId_level_idx" ON "FeeLevelFee"("schoolId", "academicYearId", "level");

-- CreateIndex
CREATE INDEX "FeeLevelFee_sectionId_idx" ON "FeeLevelFee"("sectionId");

-- CreateIndex
CREATE INDEX "FeeLevelFee_schoolId_familyKey_idx" ON "FeeLevelFee"("schoolId", "familyKey");

-- CreateIndex
CREATE INDEX "FeeObligation_levelFeeId_billingMonth_idx" ON "FeeObligation"("levelFeeId", "billingMonth");

-- AddForeignKey
ALTER TABLE "FeeLevelFee" ADD CONSTRAINT "FeeLevelFee_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeLevelFee" ADD CONSTRAINT "FeeLevelFee_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeLevelFee" ADD CONSTRAINT "FeeLevelFee_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeObligation" ADD CONSTRAINT "FeeObligation_levelFeeId_fkey" FOREIGN KEY ("levelFeeId") REFERENCES "FeeLevelFee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A section fee names its section; a family fee its family key and mode; amounts are never negative.
ALTER TABLE "FeeLevelFee" ADD CONSTRAINT "FeeLevelFee_level_check" CHECK (
  ("level" = 'SECTION' AND "sectionId" IS NOT NULL AND "familyKey" IS NULL AND "familyMode" IS NULL)
  OR ("level" = 'FAMILY' AND "sectionId" IS NULL AND "familyKey" IS NOT NULL AND "familyMode" IS NOT NULL)
);
ALTER TABLE "FeeLevelFee" ADD CONSTRAINT "FeeLevelFee_amount_check" CHECK ("amount" >= 0);
ALTER TABLE "FeeLevelFee" ADD CONSTRAINT "FeeLevelFee_months_check" CHECK ("toMonth" IS NULL OR "toMonth" >= "fromMonth");
