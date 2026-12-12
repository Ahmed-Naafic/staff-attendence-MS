import { badRequest, conflict, forbidden, notFound } from '../../common/httpError.js';
import { isUuid } from '../../common/validate.js';
import { getPrisma } from '../../config/prisma.js';
import { asDbDay, toDay } from '../academic-calendar/schoolDays.js';
import { operatingState } from '../branches/branches.service.js';
import { loadAttendanceDays } from './attendanceDays.js';
import { getSession, noSchoolText, openSession, saveMarks, toSection } from './halfDay.service.js';
import { effectiveSettings } from './settings.js';

/*
 * The class teacher's daily attendance (docs/business-rules.md → Student attendance → Class
 * teachers): a teacher who is the class teacher of a section on a date takes that section's daily
 * attendance (the Manager's half-day sessions: before and after the main break, or once a day) on
 * the mobile app, when the branch's setting `classTeacherDaily` is on (default on).
 *
 * The same sessions, rules and audit as the Manager's (halfDay.service.js), with these limits:
 *   - only their own class (an assignment as class teacher covering the date, not cancelled);
 *   - only while the session is open (from its opening time to its deadline); late entries and
 *     corrections after the deadline are the Manager's;
 *   - present, absent and late only (excused needs an excuse, recorded by a Manager);
 *   - a mark a Manager or the School Owner made is not changed by the teacher.
 * Marks are recorded as MOBILE marks by the teacher (role STAFF). Online only.
 */

const TEACHER_DAILY_STATUSES = ['present', 'absent', 'late'];
const OFF = () => forbidden('Your school has not let class teachers take daily attendance. Your Manager takes it.');
const NOT_YOURS = () => notFound('Attendance session not found.');

const scopeOf = (teacher, branch) => ({ school: teacher.school, branch: { id: branch.id, name: branch.name, code: branch.code, status: branch.status } });
const userOf = (teacher) => ({ id: teacher.id, name: teacher.name, role: 'STAFF' });

/** The sections the teacher is class teacher of on `date`: [{ sectionId, branchId }]. */
async function classesOn(client, teacher, date) {
  const day = asDbDay(date);
  const rows = await client.teachingAssignment.findMany({
    where: { teacherId: teacher.id, schoolId: teacher.school.id, role: 'CLASS_TEACHER', cancelledAt: null, startDate: { lte: day }, OR: [{ endDate: null }, { endDate: { gte: day } }] },
    select: { sectionId: true, branchId: true },
  });
  return rows;
}

/** The class teacher's sections on a date with their daily sessions (each with `canTake`). */
export async function classTeacherDay(teacher, { date }) {
  const prisma = getPrisma();
  const mine = await classesOn(prisma, teacher, date);
  if (!mine.length) return { date, items: [] };
  const branchIds = [...new Set(mine.map((m) => m.branchId))];
  const sectionIds = new Set(mine.map((m) => m.sectionId));
  const { rows } = await loadAttendanceDays(teacher.school.id, branchIds, date, date, { client: prisma });
  const items = rows
    .filter((row) => sectionIds.has(row.section.id))
    .map((row) => {
      const allowed = row.settings.classTeacherDaily !== false;
      const operating = operatingState(row.section.branch, teacher.school).operating && row.section.academicYear.status !== 'CLOSED';
      return {
        section: toSection(row.section),
        students: row.students,
        allowed,
        schoolDay: row.day.schoolDay,
        reasonText: row.day.schoolDay ? null : noSchoolText(row.day),
        halves: row.halves.map((h) => ({ ...h, canTake: allowed && operating && h.state === 'open' })),
      };
    });
  return { date, items };
}

/** The teacher's class (section with branch) on `date`, or 404; and the branch's settings (403 when off). */
async function myClass(client, teacher, sectionId, date) {
  if (!isUuid(sectionId)) throw notFound('Section not found.');
  const mine = (await classesOn(client, teacher, date)).find((m) => m.sectionId === sectionId);
  if (!mine) throw notFound('You are not the class teacher of this section on that day.');
  const branch = await client.branch.findUnique({ where: { id: mine.branchId }, select: { id: true, name: true, code: true, status: true } });
  const settings = await effectiveSettings({ id: branch.id, schoolId: teacher.school.id }, client);
  if (settings.classTeacherDaily === false) throw OFF();
  return { branch, settings };
}

/** The session of the teacher's class (HALF_DAY only), checked; → { scope, row }. */
async function mySession(client, teacher, id) {
  const row = isUuid(id) ? await client.studentAttendanceSession.findFirst({ where: { id, schoolId: teacher.school.id, kind: 'HALF_DAY' }, select: { id: true, sectionId: true, date: true } }) : null;
  if (!row) throw NOT_YOURS();
  let found;
  try {
    found = await myClass(client, teacher, row.sectionId, toDay(row.date));
  } catch (e) {
    if (e.status === 404) throw NOT_YOURS();
    throw e;
  }
  return { scope: scopeOf(teacher, found.branch), row };
}

const byManager = (s) => s.markedByRole === 'manager' || s.markedByRole === 'owner';

/** A session as the class teacher sees it: canMark only while open; marks by a Manager are locked. */
function asTeacher(view) {
  const open = view.session.state === 'open';
  return {
    ...view,
    canMark: view.canMark && open,
    students: view.students.map((s) => ({ ...s, lockedByManager: byManager(s) })),
    statuses: TEACHER_DAILY_STATUSES,
  };
}

/** Opens (or returns) a daily session of the teacher's class: only while it is open. */
export async function openClassTeacherSession(teacher, { sectionId, date, half }, req) {
  const prisma = getPrisma();
  const { branch } = await myClass(prisma, teacher, sectionId, date);
  const day = (await classTeacherDay(teacher, { date })).items.find((i) => i.section.id === sectionId);
  const item = day?.halves.find((h) => h.half === half);
  if (!item) throw conflict('HALF_NOT_AVAILABLE', 'This class has no such attendance on that day.');
  if (!item.session && !item.canTake) {
    if (item.state === 'upcoming') throw conflict('SESSION_NOT_OPEN_YET', 'This attendance cannot be taken yet.', { opensAt: item.opensAt });
    throw conflict('DEADLINE_PASSED', 'This attendance is past its deadline. Your Manager takes or corrects it now.');
  }
  const result = await openSession(scopeOf(teacher, branch), { sectionId, date, half }, userOf(teacher), req);
  return asTeacher(result);
}

export async function classTeacherSession(teacher, id) {
  const { scope, row } = await mySession(getPrisma(), teacher, id);
  return asTeacher(await getSession(scope, row.id));
}

/**
 * Saves the class teacher's marks: present, absent or late; only while the session is open; never
 * over a Manager's mark (400 with the student's field). Stale versions: 409 STALE_MARKS as usual.
 */
export async function saveClassTeacherMarks(teacher, id, { marks }, req) {
  const { scope, row } = await mySession(getPrisma(), teacher, id);
  const current = asTeacher(await getSession(scope, row.id));
  if (!current.canMark) {
    if (current.session.state === 'upcoming') throw conflict('SESSION_NOT_OPEN_YET', 'This attendance cannot be taken yet.');
    throw conflict('DEADLINE_PASSED', 'This attendance is past its deadline. Your Manager takes or corrects it now.');
  }
  const locked = new Set(current.students.filter((s) => s.lockedByManager).map((s) => s.student.id));
  const errors = {};
  for (const m of marks) {
    if (!TEACHER_DAILY_STATUSES.includes(m.status)) errors[`marks.${m.index}.status`] = 'Class teachers mark present, absent or late. Excuses are recorded by a Manager.';
    else if (locked.has(m.studentId)) errors[`marks.${m.index}.student`] = 'A Manager marked this student. Ask them to change it.';
  }
  if (Object.keys(errors).length) throw badRequest('Check the highlighted marks.', errors);
  return asTeacher(await saveMarks(scope, row.id, { marks }, userOf(teacher), req, { source: 'MOBILE' }));
}
