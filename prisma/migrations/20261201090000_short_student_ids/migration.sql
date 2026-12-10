-- Short Student IDs (docs/business-rules.md -> Students -> Student ID): one letter (the first A-Z
-- letter of the school name, else of the School Code) + the school's student number in four digits,
-- e.g. C0001. One sequence per school, shared by all branches.
--
-- Existing students are renumbered in place, per school, in registration order (registeredAt, then
-- createdAt, then the old ID). Only "Student"."studentNumber" changes: primary keys, foreign keys,
-- enrollments and all other records are untouched. Every old -> new ID is kept in
-- "StudentNumberChange". Runs in one transaction (Prisma migrate): if a school cannot be converted
-- (no letter, or more than 9999 students) the whole migration stops and nothing is changed.

-- 1. Per-school sequence.
ALTER TABLE "School" ADD COLUMN "studentSequence" INTEGER NOT NULL DEFAULT 0;

-- 2. Old -> new ID mapping.
CREATE TABLE "StudentNumberChange" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "oldNumber" TEXT NOT NULL,
    "newNumber" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentNumberChange_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StudentNumberChange_schoolId_oldNumber_idx" ON "StudentNumberChange"("schoolId", "oldNumber");
CREATE INDEX "StudentNumberChange_studentId_idx" ON "StudentNumberChange"("studentId");
ALTER TABLE "StudentNumberChange" ADD CONSTRAINT "StudentNumberChange_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. Refuse to convert a school that cannot get valid IDs (never an invalid or five-digit ID).
DO $$
DECLARE bad RECORD;
BEGIN
  FOR bad IN
    SELECT sc."code", sc."name", COUNT(s."id") AS n,
           COALESCE(upper(substring(normalize(sc."name", NFKD) from '[A-Za-z]')), upper(substring(normalize(sc."code", NFKD) from '[A-Za-z]'))) AS letter
    FROM "School" sc JOIN "Student" s ON s."schoolId" = sc."id"
    GROUP BY sc."id"
  LOOP
    IF bad.letter IS NULL THEN
      RAISE EXCEPTION 'School % (%) has no A-Z letter in its name or code: Student IDs cannot be generated. Correct the school name first.', bad."code", bad."name";
    END IF;
    IF bad.n > 9999 THEN
      RAISE EXCEPTION 'School % has % students: more than the 9999 a four-digit Student ID allows.', bad."code", bad.n;
    END IF;
  END LOOP;
END $$;

-- 4. Old IDs were unique across all schools; new ones are unique within a school (C0001 can exist in
--    two schools whose names start with C). Drop the old index before renumbering.
DROP INDEX "Student_studentNumber_key";

-- 5. Renumber, keeping the mapping.
CREATE TEMP TABLE "_student_id_map" ON COMMIT DROP AS
SELECT s."id" AS "studentId", s."schoolId", s."studentNumber" AS "oldNumber",
       COALESCE(upper(substring(normalize(sc."name", NFKD) from '[A-Za-z]')), upper(substring(normalize(sc."code", NFKD) from '[A-Za-z]')))
         || lpad((row_number() OVER (PARTITION BY s."schoolId" ORDER BY s."registeredAt", s."createdAt", s."studentNumber", s."id"))::text, 4, '0') AS "newNumber"
FROM "Student" s JOIN "School" sc ON sc."id" = s."schoolId";

INSERT INTO "StudentNumberChange" ("id", "schoolId", "studentId", "oldNumber", "newNumber", "reason")
SELECT gen_random_uuid()::text, "schoolId", "studentId", "oldNumber", "newNumber", 'Converted to the short Student ID format'
FROM "_student_id_map" WHERE "oldNumber" <> "newNumber";

UPDATE "Student" s SET "studentNumber" = m."newNumber"
FROM "_student_id_map" m WHERE m."studentId" = s."id" AND s."studentNumber" <> m."newNumber";

-- 6. Each school continues after its last number (the sequence is never reset).
UPDATE "School" sc SET "studentSequence" = c.n
FROM (SELECT "schoolId", COUNT(*)::int AS n FROM "Student" GROUP BY "schoolId") c
WHERE c."schoolId" = sc."id";

-- 7. Unique within the school (also guards concurrent registrations).
CREATE UNIQUE INDEX "Student_schoolId_studentNumber_key" ON "Student"("schoolId", "studentNumber");
