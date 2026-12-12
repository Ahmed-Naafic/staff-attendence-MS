/*
 * Class teachers' daily attendance (docs/business-rules.md → Student attendance → Class teachers):
 * a teacher who is the class teacher of a section takes its daily (half-day) attendance on the
 * mobile app while it is open, present/absent/late only, never over a Manager's mark, when the
 * school's setting allows it. Also: the students of a teacher's classes, and student counts in My
 * classes. Runs on the Neon dev branch (`npm test`); everything it creates is removed afterwards.
 *
 * The section has one lesson a day from 00:01 to 23:58 (no main break: one whole-day session), so
 * today's daily attendance is always open and three days ago is past its deadline.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import app from '../src/app.js';
import { getPrisma } from '../src/config/prisma.js';
import { calendarToday } from '../src/features/academic-calendar/calendar.service.js';
import { addDays, asDbDay } from '../src/features/academic-calendar/schoolDays.js';
import { hashPassword } from '../src/features/auth/password.js';
import { resetLimiter } from '../src/features/auth/rateLimit.js';

if (process.env.EDUTRACK_DB_BRANCH !== 'dev') throw new Error('Class teacher attendance tests only run against the Neon dev branch (npm test).');

const prisma = getPrisma();
const ORIGIN = 'http://localhost:5173';
const tag = randomBytes(3).toString('hex').toUpperCase();
const lower = tag.toLowerCase();
const ALL = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const tokens = {};
const staff = {};
const students = {};
let managerCookie;
let school;
let branch;
let year;
let section;
let server;
let base;
let today;

async function call(path, { method = 'GET', body, token, cookie } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(method !== 'GET' && !token && { origin: ORIGIN }), ...(token && { authorization: `Bearer ${token}` }), ...(cookie && { cookie }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
const as = (key) => (path, options = {}) => call(path, { ...options, token: tokens[key] });
const open = (key, date = today) => as(key)('/api/teacher/class-attendance/sessions', { method: 'POST', body: { section: section.id, date, half: 'whole_day' } });
const mark = (key, id, marks) => as(key)(`/api/teacher/class-attendance/sessions/${id}/marks`, { method: 'PUT', body: { marks: marks.map(([s, status]) => ({ student: students[s].id, status })) } });
const studentOf = (view, key) => view.students.find((s) => s.student.id === students[key].id);

async function makeTeacher(key, n) {
  const phone = `+998${parseInt(randomBytes(4).toString('hex'), 16)}`;
  const password = randomBytes(12).toString('base64url');
  staff[key] = await prisma.user.create({
    data: { name: `${key} ${tag}`, email: `test-ct-${key.toLowerCase()}-${lower}@test.edutrack.example`, role: 'STAFF', branchId: branch.id, staffId: `${branch.code}-ST${String(n).padStart(3, '0')}`, jobTitle: 'Teacher', phone, phoneKey: phone, passwordHash: await hashPassword(password) },
  });
  const res = await call('/api/auth/login', { method: 'POST', body: { identifier: phone, password, client: 'mobile' } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  tokens[key] = res.body.token;
}

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  resetLimiter();
  today = await calendarToday();
  school = await prisma.school.create({ data: { code: `CTA${tag}`, name: `Class Teacher ${tag}`, location: 'Mogadishu', phone: '+252 61 1234567', address: 'Road 1', studentAttendanceEnabled: true } });
  branch = await prisma.branch.create({ data: { schoolId: school.id, number: 1, code: `CTA${tag}-B001`, name: 'Main', nameKey: `main ${lower}`, address: 'Road', city: 'Mogadishu' } });
  const start = asDbDay(addDays(today, -30));
  year = await prisma.academicYear.create({ data: { schoolId: school.id, name: `Y ${tag}`, nameKey: `y ${lower}`, startDate: start, endDate: asDbDay(addDays(today, 200)), status: 'CURRENT', startedAt: new Date() } });
  await prisma.academicWeekdays.create({ data: { schoolId: school.id, academicYearId: year.id, days: ALL, effectiveFrom: start } });
  const cls = await prisma.schoolClass.create({ data: { schoolId: school.id, name: 'Grade 1', nameKey: 'grade 1', sequence: 1 } });
  section = await prisma.section.create({ data: { schoolId: school.id, branchId: branch.id, classId: cls.id, academicYearId: year.id, name: 'A', nameKey: 'a' } });
  const maths = await prisma.subject.create({ data: { schoolId: school.id, name: 'Maths', nameKey: 'maths' } });
  const bell = await prisma.bellSchedule.create({ data: { schoolId: school.id, name: 'All day', nameKey: 'all day' } });
  await prisma.bellScheduleVersion.create({ data: { bellScheduleId: bell.id, effectiveFrom: start, periods: { create: [{ kind: 'LESSON', number: 1, days: ALL, startMinute: 1, endMinute: 1438 }] } } });
  await prisma.timetableVersion.create({ data: { schoolId: school.id, academicYearId: year.id, branchId: branch.id, sectionId: section.id, bellScheduleId: bell.id, effectiveFrom: start, slots: { create: ALL.map((weekday) => ({ weekday, periodNumber: 1, subjectId: maths.id })) } } });
  await makeTeacher('CT', 1);
  await makeTeacher('SUB', 2);
  await makeTeacher('NONE', 3);
  const base_ = { schoolId: school.id, academicYearId: year.id, branchId: branch.id, sectionId: section.id, startDate: start };
  await prisma.teachingAssignment.create({ data: { ...base_, teacherId: staff.CT.id, role: 'CLASS_TEACHER' } });
  await prisma.teachingAssignment.create({ data: { ...base_, teacherId: staff.SUB.id, role: 'SUBJECT_TEACHER', subjectId: maths.id } });
  for (const [n, key] of ['Abdi', 'Bilan'].entries()) {
    students[key] = await prisma.student.create({
      data: { schoolId: school.id, branchId: branch.id, studentNumber: `CT${tag}-${n}`, firstName: key, lastName: 'Student', nameKey: `${key.toLowerCase()} student`, gender: 'FEMALE', dateOfBirth: new Date('2014-01-01'), guardianName: 'G', guardianPhone: '+252 61 2345678', status: 'ENROLLED' },
    });
    await prisma.enrollment.create({ data: { schoolId: school.id, branchId: branch.id, studentId: students[key].id, academicYearId: year.id, sectionId: section.id } });
  }
  const password = randomBytes(12).toString('base64url');
  const email = `test-ct-manager-${lower}@test.edutrack.example`;
  await prisma.user.create({ data: { name: `Manager ${tag}`, email, role: 'MANAGER', branchId: branch.id, passwordHash: await hashPassword(password) } });
  managerCookie = (await call('/api/auth/login', { method: 'POST', body: { email, password } })).cookie;
});

after(async () => {
  const userIds = (await prisma.user.findMany({ where: { email: { endsWith: `-${lower}@test.edutrack.example` } }, select: { id: true } })).map((u) => u.id);
  const w = { schoolId: school.id };
  await prisma.studentAttendanceChange.deleteMany({ where: { session: w } });
  await prisma.studentAttendanceEntry.deleteMany({ where: w });
  await prisma.studentAttendanceSession.deleteMany({ where: w });
  await prisma.studentAttendanceSettings.deleteMany({ where: w });
  await prisma.enrollment.deleteMany({ where: w });
  await prisma.student.deleteMany({ where: w });
  await prisma.timetableSlot.deleteMany({ where: { version: w } });
  await prisma.timetableVersion.deleteMany({ where: w });
  await prisma.bellPeriod.deleteMany({ where: { version: { bellSchedule: w } } });
  await prisma.bellScheduleVersion.deleteMany({ where: { bellSchedule: w } });
  await prisma.bellSchedule.deleteMany({ where: w });
  await prisma.teachingAssignment.deleteMany({ where: w });
  await prisma.subject.deleteMany({ where: w });
  await prisma.academicWeekdays.deleteMany({ where: w });
  await prisma.section.deleteMany({ where: w });
  await prisma.schoolClass.deleteMany({ where: w });
  await prisma.auditEvent.deleteMany({ where: { OR: [w, { actorId: { in: userIds } }] } });
  await prisma.academicYear.deleteMany({ where: w });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.branch.deleteMany({ where: w });
  await prisma.school.delete({ where: { id: school.id } });
  server.close();
  await prisma.$disconnect();
});

describe('the class teacher’s day', () => {
  test('their class with its daily session; other teachers have none', async () => {
    const day = await as('CT')('/api/teacher/class-attendance');
    assert.equal(day.status, 200, JSON.stringify(day.body));
    assert.equal(day.body.items.length, 1);
    const [item] = day.body.items;
    assert.equal(item.section.id, section.id);
    assert.equal(item.students, 2);
    assert.equal(item.allowed, true);
    assert.deepEqual(item.halves.map((h) => [h.half, h.state, h.canTake]), [['whole_day', 'open', true]]);
    assert.equal((await as('SUB')('/api/teacher/class-attendance')).body.items.length, 0, 'a subject teacher is not the class teacher');
  });
});

describe('taking it', () => {
  let id;
  test('only the class teacher opens it; the class list comes with it', async () => {
    assert.equal((await open('SUB')).status, 404);
    const res = await open('CT');
    assert.equal(res.status, 201, JSON.stringify(res.body));
    id = res.body.session.id;
    assert.equal(res.body.canMark, true);
    assert.deepEqual(res.body.statuses, ['present', 'absent', 'late']);
    assert.deepEqual(res.body.students.map((s) => s.student.name), ['Abdi Student', 'Bilan Student']);
    assert.equal((await open('CT')).status, 200, 'opening again returns it');
    assert.equal((await as('SUB')(`/api/teacher/class-attendance/sessions/${id}`)).status, 404);
  });

  test('present, absent and late; not excused; recorded as the teacher’s mobile marks', async () => {
    const excused = await mark('CT', id, [['Abdi', 'excused']]);
    assert.equal(excused.status, 400);
    assert.ok(excused.body.details['marks.0.status'] || excused.body.details['marks.0.reason']);
    const res = await mark('CT', id, [['Abdi', 'present'], ['Bilan', 'late']]);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(studentOf(res.body, 'Abdi').status, 'present');
    assert.equal(studentOf(res.body, 'Bilan').status, 'late');
    assert.equal(res.body.counts.notMarked, 0);
    const entry = await prisma.studentAttendanceEntry.findFirst({ where: { sessionId: id, studentId: students.Bilan.id } });
    assert.equal(entry.source, 'MOBILE');
    assert.equal(entry.markedByRole, 'STAFF');
    assert.equal(entry.markedById, staff.CT.id);
  });

  test('a Manager’s mark is not changed by the teacher', async () => {
    const m = await call(`/api/manager/student-attendance/sessions/${id}/marks`, { method: 'PUT', cookie: managerCookie, body: { marks: [{ student: students.Bilan.id, status: 'absent' }] } });
    assert.equal(m.status, 200, JSON.stringify(m.body));
    const view = await as('CT')(`/api/teacher/class-attendance/sessions/${id}`);
    assert.equal(studentOf(view.body, 'Bilan').lockedByManager, true);
    assert.equal(studentOf(view.body, 'Abdi').lockedByManager, false);
    const res = await mark('CT', id, [['Bilan', 'present']]);
    assert.equal(res.status, 400);
    assert.match(res.body.details['marks.0.student'], /Manager/);
  });

  test('past its deadline: the Manager’s', async () => {
    const res = await open('CT', addDays(today, -3));
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'DEADLINE_PASSED');
  });

  test('the school setting turns it off', async () => {
    await prisma.studentAttendanceSettings.create({ data: { schoolId: school.id, classTeacherDaily: false } });
    const day = await as('CT')('/api/teacher/class-attendance');
    assert.equal(day.body.items[0].allowed, false);
    assert.equal(day.body.items[0].halves[0].canTake, false);
    assert.equal((await open('CT')).status, 403);
    assert.equal((await as('CT')(`/api/teacher/class-attendance/sessions/${id}`)).status, 403);
    await prisma.studentAttendanceSettings.deleteMany({ where: { schoolId: school.id } });
  });
});

describe('my classes', () => {
  test('students of a class the teacher teaches; counts in My classes', async () => {
    const list = await as('SUB')(`/api/teacher/sections/${section.id}/students`);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.students.map((s) => [s.name, s.gender]), [['Abdi Student', 'female'], ['Bilan Student', 'female']]);
    assert.equal((await as('NONE')(`/api/teacher/sections/${section.id}/students`)).status, 404);
    const teaching = await as('CT')('/api/teacher/teaching');
    assert.equal(teaching.body.items[0].students, 2);
  });
});
