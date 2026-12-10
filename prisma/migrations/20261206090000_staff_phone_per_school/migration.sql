-- A teacher may work in two schools (docs/business-rules.md -> Staff -> Phone number): a staff phone
-- number is now unique within a school instead of on the whole platform. Each school keeps its own
-- staff account (Staff ID, branch, attendance); signing in with a phone used in several schools asks
-- which school (POST /api/auth/login -> 409 CHOOSE_SCHOOL). No existing row is changed.

-- The platform-wide rule goes; a plain index keeps sign-in by phone fast.
DROP INDEX IF EXISTS "User_staff_phoneKey_key";
CREATE INDEX "User_staff_phoneKey_idx" ON "User"("phoneKey") WHERE "role" = 'STAFF';

-- One staff phone per school: checked for every new or changed staff row. The school comes from the
-- staff member's branch. A per-school-and-phone advisory lock serialises simultaneous creations, and the
-- check (a new snapshot after the lock) then sees a row the other transaction committed.
CREATE FUNCTION "staff_phone_unique_per_school"() RETURNS trigger AS $$
DECLARE
  school TEXT;
BEGIN
  IF NEW."role" <> 'STAFF' OR NEW."phoneKey" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT "schoolId" INTO school FROM "Branch" WHERE "id" = NEW."branchId";
  PERFORM pg_advisory_xact_lock(hashtext('staff-phone:' || COALESCE(school, '') || ':' || NEW."phoneKey"));
  IF EXISTS (
    SELECT 1 FROM "User" u JOIN "Branch" b ON b."id" = u."branchId"
    WHERE u."role" = 'STAFF' AND u."phoneKey" = NEW."phoneKey" AND u."id" <> NEW."id" AND b."schoolId" = school
  ) THEN
    RAISE EXCEPTION 'A staff account with this phone number already exists in this school (User_staff_phoneKey_school).'
      USING ERRCODE = '23505', CONSTRAINT = 'User_staff_phoneKey_school';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER "User_staff_phoneKey_school"
  BEFORE INSERT OR UPDATE OF "phoneKey", "branchId", "role" ON "User"
  FOR EACH ROW EXECUTE FUNCTION "staff_phone_unique_per_school"();
