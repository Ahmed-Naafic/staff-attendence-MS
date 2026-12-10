/*
 * Students who share a parent: matched on the guardian phone number. Numbers are typed in different
 * ways ("617234312", "0617234312", "+252 61 7234312", "252-61-723-4312"), so they are compared on
 * their last nine digits (a Somali mobile number without the country code or leading 0). Shorter
 * numbers (7–8 digits) must match in full. Fewer than seven digits never match anyone.
 */

const KEY_DIGITS = 9;
const MIN_DIGITS = 7;

/** The comparison key of a phone number, or null when it has too few digits to link students. */
export function guardianPhoneKey(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < MIN_DIGITS) return null;
  return digits.length > KEY_DIGITS ? digits.slice(-KEY_DIGITS) : digits;
}

/** A search text that is a phone number ("61 723 4312", "+252617234312"): its key, else null. */
export function phoneSearchKey(text) {
  const value = String(text ?? '').trim();
  if (!/^\+?[\d\s-]+$/.test(value)) return null;
  return guardianPhoneKey(value);
}

/**
 * Ids of the school's students whose guardian phone has `key` (optionally one branch only). The
 * same rule as guardianPhoneKey, in SQL, so every way of typing the number matches.
 */
export async function studentIdsByPhoneKey(client, { schoolId, branchId, key }) {
  if (!key) return [];
  const rows = branchId
    ? await client.$queryRaw`
        SELECT "id" FROM (SELECT "id", regexp_replace("guardianPhone", '[^0-9]', '', 'g') AS d FROM "Student" WHERE "schoolId" = ${schoolId} AND "branchId" = ${branchId}) s
        WHERE (CASE WHEN length(d) > 9 THEN right(d, 9) ELSE d END) = ${key}`
    : await client.$queryRaw`
        SELECT "id" FROM (SELECT "id", regexp_replace("guardianPhone", '[^0-9]', '', 'g') AS d FROM "Student" WHERE "schoolId" = ${schoolId}) s
        WHERE (CASE WHEN length(d) > 9 THEN right(d, 9) ELSE d END) = ${key}`;
  return rows.map((r) => r.id);
}
