-- Class teachers take their class's daily attendance on the mobile app (null: the level above applies).
ALTER TABLE "StudentAttendanceSettings" ADD COLUMN "classTeacherDaily" BOOLEAN;
