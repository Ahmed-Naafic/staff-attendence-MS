-- Subjects a section has without a teacher ("None" in Assign Teachers): "sectionId|subjectId".
ALTER TABLE "TimetableSetup" ADD COLUMN "noTeacherKeys" TEXT[] DEFAULT ARRAY[]::TEXT[];
