/*
 * Read-only check of Student IDs (changes nothing). Run before and after the short Student ID
 * migration (20261201090000_short_student_ids):
 *   node --env-file=.env.dev scripts/check-student-ids.mjs
 * Per school: students, the ID letter (same rule as studentNumber.js and the migration), whether the
 * school can be converted (a letter, at most 9999 students), how many IDs are already short, the
 * sequence, and duplicates of the new format. Exits 1 when anything blocks or looks wrong.
 */
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const LETTER = (col) => `upper(substring(normalize(${col}, NFKD) from '[A-Za-z]'))`;

try {
  const columns = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'School' AND column_name = 'studentSequence'`;
  const migrated = columns.length > 0;
  const rows = await prisma.$queryRawUnsafe(`
    SELECT sc."code", sc."name", COALESCE(${LETTER('sc."name"')}, ${LETTER('sc."code"')}) AS "letter",
           ${migrated ? 'sc."studentSequence"' : 'NULL'}::int AS "sequence",
           COUNT(s."id")::int AS "students",
           COUNT(s."id") FILTER (WHERE s."studentNumber" ~ '^[A-Z][0-9]{4}$')::int AS "short"
    FROM "School" sc LEFT JOIN "Student" s ON s."schoolId" = sc."id"
    GROUP BY sc."id" HAVING COUNT(s."id") > 0 ORDER BY sc."code"`);
  const dupes = await prisma.$queryRaw`SELECT "schoolId", "studentNumber", COUNT(*)::int AS n FROM "Student" GROUP BY 1, 2 HAVING COUNT(*) > 1`;
  const changes = migrated ? (await prisma.$queryRaw`SELECT COUNT(*)::int AS n FROM "StudentNumberChange"`)[0].n : null;
  let problems = 0;
  console.log(`Migration applied: ${migrated ? 'yes' : 'no'}${migrated ? ` · ID changes recorded: ${changes}` : ''}`);
  console.table(rows.map((r) => {
    const issue = !r.letter ? 'NO LETTER' : r.students > 9999 ? 'OVER 9999' : migrated && r.short !== r.students ? 'NOT ALL SHORT' : migrated && r.sequence < r.students ? 'SEQUENCE LOW' : '';
    if (issue) problems += 1;
    return { school: r.code, name: r.name, letter: r.letter ?? '—', students: r.students, shortIds: r.short, sequence: r.sequence ?? '—', issue };
  }));
  if (dupes.length) {
    problems += dupes.length;
    console.log('Duplicate Student IDs within a school:', dupes);
  }
  console.log(problems ? `${problems} problem(s).` : 'No problems.');
  process.exitCode = problems ? 1 : 0;
} finally {
  await prisma.$disconnect();
}
