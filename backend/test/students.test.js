/*
 * Student, enrollment and promotion tests (approved rules: docs/business-rules.md → Students; Student
 * enrollment; Academic year promotion). Registration once per student; enrollment per academic year
 * (one per student and year) in a section of the Manager's branch; Bulk Academic Year Enrollment &
 * Promotion with recommendations, Manager decisions, confirmation, chunked idempotent processing,
 * partial failure and retry, and history kept. Runs on the Neon dev branch (`npm test`); everything
 * it creates is removed afterwards.
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import app from '../src/app.js';
import { getPrisma } from '../src/config/prisma.js';
import { hashPassword } from '../src/features/auth/password.js';
import { resetLimiter } from '../src/features/auth/rateLimit.js';
import { branchFor, removeTestBranches } from './support/testBranch.js';

if (process.env.EDUTRACK_DB_BRANCH !== 'dev') throw new Error('Student tests only run against the Neon dev branch (npm test).');

const prisma = getPrisma();
const ORIGIN = 'http://localhost:5173';
const tag = randomBytes(3).toString('hex').toUpperCase();
const lower = tag.toLowerCase();
const cookies = {};
const schools = {};
const branches = {};
const years = {};
const classes = {};
const sections = {};
let server;
let base;

async function call(path, { method = 'GET', body, cookie } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined && { 'content-type': 'application/json' }),
      ...(method !== 'GET' && { origin: ORIGIN }),
      ...(cookie && { cookie }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
const as = (who) => (path, options = {}) => call(path, { ...options, cookie: cookies[who] });
const ownerA = as('OWNER_A');
const managerA1 = as('MANAGER_A1');
const managerA2 = as('MANAGER_A2');

let n = 0;
const profile = (overrides = {}) => {
  n += 1;
  return {
    firstName: `Amina${n}`,
    lastName: `Test${tag}`,
    gender: 'female',
    dateOfBirth: '2014-03-0' + ((n % 9) + 1),
    guardianName: 'Hodan Ali',
    guardianPhone: '+252 61 2345678',
    ...overrides,
  };
};
const register = (body = profile(), who = managerA1) => who(`/api/${who === ownerA ? 'owner' : 'manager'}/students`, { method: 'POST', body });
const enroll = (studentId, sectionId, who = managerA1) => who(`/api/manager/students/${studentId}/enrollments`, { method: 'POST', body: { sectionId } });

/** A registered and enrolled student in A1 for the current year, with a result. */
async function enrolledStudent(sectionKey, result) {
  const student = (await register()).body.student;
  const enrollment = (await enroll(student.id, sections[sectionKey].id)).body.enrollment;
  if (result) await managerA1(`/api/manager/enrollments/${enrollment.id}`, { method: 'PATCH', body: { result } });
  return { student, enrollment };
}

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  resetLimiter();
  for (const key of ['A', 'B']) {
    schools[key] = await prisma.school.create({
      data: { code: `TST${tag}-${key}`, name: `Student Test ${key} ${tag}`, location: 'Mogadishu', phone: '+252 61 1234567', address: 'Test Road 1' },
    });
  }
  const branch = (school, number, name) =>
    prisma.branch.create({ data: { schoolId: schools[school].id, number, code: `TST${tag}-${school}-B00${number}`, name, nameKey: name.toLowerCase(), address: 'Road 1', city: 'Mogadishu' } });
  branches.A1 = await branch('A', 1, 'North');
  branches.A2 = await branch('A', 2, 'South');
  branches.B1 = await branch('B', 1, 'Main');

  const year = (school, name, from, to, status) =>
    prisma.academicYear.create({ data: { schoolId: schools[school].id, name, nameKey: name, startDate: new Date(`${from}T00:00:00Z`), endDate: new Date(`${to}T00:00:00Z`), status } });
  years.closed = await year('A', '2024/2025', '2024-09-01', '2025-06-30', 'CLOSED');
  years.current = await year('A', '2025/2026', '2025-09-01', '2026-06-30', 'CURRENT');
  years.next = await year('A', '2026/2027', '2026-09-01', '2027-06-30', 'PLANNED');

  for (const seq of [6, 7, 8]) {
    classes[seq] = await prisma.schoolClass.create({ data: { schoolId: schools.A.id, name: `Grade ${seq}`, nameKey: `grade ${seq}`, sequence: seq } });
  }
  const section = (key, seq, name, yearKey, branchKey = 'A1') =>
    prisma.section
      .create({ data: { schoolId: schools.A.id, branchId: branches[branchKey].id, classId: classes[seq].id, academicYearId: years[yearKey].id, name, nameKey: name.toLowerCase() } })
      .then((s) => (sections[key] = s));
  // Current year (North): 6A, 6B, 7A, 8A. Next year (North): 6A, 7A, 8A — no 7B (a missing destination).
  await section('6A', 6, 'A', 'current');
  await section('6B', 6, 'B', 'current');
  await section('7A', 7, 'A', 'current');
  await section('8A', 8, 'A', 'current');
  await section('n6A', 6, 'A', 'next');
  await section('n7A', 7, 'A', 'next');
  await section('n8A', 8, 'A', 'next');
  await section('old6A', 6, 'A', 'closed');
  await section('south6A', 6, 'A', 'current', 'A2');

  const people = [
    ['SUPER_ADMIN', 'SUPER_ADMIN'],
    ['OWNER_A', 'OWNER', { school: 'A' }],
    ['OWNER_B', 'OWNER', { school: 'B' }],
    ['MANAGER_A1', 'MANAGER', { branch: 'A1' }],
    ['MANAGER_A2', 'MANAGER', { branch: 'A2' }],
    ['MANAGER_B1', 'MANAGER', { branch: 'B1' }],
    ['STAFF', 'STAFF'],
  ];
  for (const [key, role, link = {}] of people) {
    const password = randomBytes(12).toString('base64url');
    const email = `test-st-${key.toLowerCase().replace('_', '-')}-${lower}@test.edutrack.example`;
    const scope = link.branch ? { branchId: branches[link.branch].id } : await branchFor(role);
    const user = await prisma.user.create({ data: { name: `Test ${key} ${tag}`, email, role, ...scope, passwordHash: await hashPassword(password) } });
    if (link.school) await prisma.school.update({ where: { id: schools[link.school].id }, data: { ownerId: user.id } });
    const res = await call('/api/auth/login', { method: 'POST', body: { email, password } });
    assert.equal(res.status, 200, `${key} sign-in`);
    cookies[key] = res.cookie;
  }
});

after(async () => {
  const schoolIds = Object.values(schools).map((s) => s.id);
  const userIds = (await prisma.user.findMany({ where: { email: { endsWith: `-${lower}@test.edutrack.example` } }, select: { id: true } })).map((u) => u.id);
  const batchIds = (await prisma.promotionBatch.findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })).map((b) => b.id);
  await prisma.auditEvent.deleteMany({ where: { OR: [{ schoolId: { in: schoolIds } }, { actorId: { in: userIds } }] } });
  await prisma.promotionItem.deleteMany({ where: { batchId: { in: batchIds } } });
  await prisma.promotionBatch.deleteMany({ where: { id: { in: batchIds } } });
  const obligationIds = (await prisma.feeObligation.findMany({ where: { schoolId: { in: schoolIds } }, select: { id: true } })).map((o) => o.id);
  await prisma.feeObligationChange.deleteMany({ where: { obligationId: { in: obligationIds } } });
  await prisma.feeObligation.deleteMany({ where: { id: { in: obligationIds } } });
  await prisma.enrollment.updateMany({ where: { schoolId: { in: schoolIds } }, data: { previousEnrollmentId: null } });
  await prisma.enrollment.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.student.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.section.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.schoolClass.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.academicYear.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.school.updateMany({ where: { id: { in: schoolIds } }, data: { ownerId: null } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.branch.deleteMany({ where: { schoolId: { in: schoolIds } } });
  await prisma.school.deleteMany({ where: { id: { in: schoolIds } } });
  await removeTestBranches();
  server.close();
  await prisma.$disconnect();
});

describe('access by role', () => {
  const id = randomUUID();
  const managerEndpoints = [
    ['GET', '/api/manager/students'],
    ['POST', '/api/manager/students', {}],
    ['GET', `/api/manager/students/${id}`],
    ['POST', `/api/manager/students/${id}/enrollments`, { sectionId: id }],
    ['PATCH', `/api/manager/enrollments/${id}`, { result: 'PASSED' }],
    ['POST', `/api/manager/students/${id}/transfer-out`, { reason: 'Moving' }],
    ['POST', `/api/manager/students/${id}/undo-transfer-out`, { reason: 'Mistake' }],
    ['POST', `/api/manager/students/${id}/delete`, { reason: 'Mistake' }],
    ['GET', '/api/manager/promotions'],
    ['POST', '/api/manager/promotions', {}],
    ['POST', `/api/manager/promotions/${id}/confirm`, { confirm: 'PROCESS' }],
    ['POST', `/api/manager/promotions/${id}/process`],
  ];
  test('STAFF and SUPER_ADMIN cannot register, enroll or promote (403)', async () => {
    for (const role of ['STAFF', 'SUPER_ADMIN']) {
      for (const [method, path, body] of [...managerEndpoints, ['GET', '/api/owner/students'], ['POST', '/api/owner/students', {}], ['POST', `/api/owner/students/${id}/undo-transfer-out`, { reason: 'Mistake' }], ['POST', `/api/owner/students/${id}/delete`, { reason: 'Mistake' }]]) {
        assert.equal((await as(role)(path, { method, body })).status, 403, `${role} ${method} ${path}`);
      }
    }
  });
  test('Owners cannot use the Manager endpoints (they have their own)', async () => {
    for (const [method, path, body] of managerEndpoints) assert.equal((await ownerA(path, { method, body })).status, 403, `${method} ${path}`);
  });
});

describe('student registration', () => {
  test('a profile is created once, without a class, with a generated Student ID; audited', async () => {
    const res = await register(profile({ middleName: 'Hassan', firstName: '  Ayaan ' }));
    assert.equal(res.status, 201);
    const s = res.body.student;
    assert.equal(s.status, 'pending_enrollment');
    // Short Student ID: first letter of the school name (Student Test A ...) + four digits.
    assert.match(s.studentNumber, /^S\d{4}$/);
    assert.equal(s.fullName, `Ayaan Hassan Test${tag}`);
    assert.equal(s.branch.id, branches.A1.id);
    const event = await prisma.auditEvent.findFirst({ where: { targetId: s.id } });
    assert.equal(event.action, 'STUDENT_REGISTERED');
  });

  test('required fields, dates and phones are checked; server fields refused', async () => {
    let res = await managerA1('/api/manager/students', { method: 'POST', body: {} });
    assert.equal(res.status, 400);
    for (const field of ['firstName', 'lastName', 'gender', 'dateOfBirth', 'guardianName', 'guardianPhone']) assert.ok(res.body.details[field], field);
    res = await register(profile({ dateOfBirth: '2999-01-01', guardianPhone: '12' }));
    assert.ok(res.body.details.dateOfBirth && res.body.details.guardianPhone);
    res = await register(profile({ studentNumber: 'X-1' }));
    assert.equal(res.status, 400);
    res = await register(profile({ branchId: branches.A2.id }));
    assert.ok(res.body.details.branchId);
  });

  test('a possible duplicate (same full name and date of birth) needs confirmation', async () => {
    const body = profile({ firstName: 'Duplicate', dateOfBirth: '2013-05-05' });
    const first = await register(body);
    assert.equal(first.status, 201);
    const again = await register({ ...body, firstName: 'DUPLICATE' });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'POSSIBLE_DUPLICATE');
    assert.deepEqual(again.body.details.studentNumbers, [first.body.student.studentNumber]);
    const confirmed = await register({ ...body, confirmDuplicate: true });
    assert.equal(confirmed.status, 201);
    assert.notEqual(confirmed.body.student.studentNumber, first.body.student.studentNumber);
  });

  test('Owners register in a branch of their school only; Managers see their branch only', async () => {
    let res = await register({ ...profile(), branchId: branches.A2.id }, ownerA);
    assert.equal(res.status, 201);
    assert.equal(res.body.student.branch.id, branches.A2.id);
    const south = res.body.student;
    res = await register({ ...profile(), branchId: branches.B1.id }, ownerA);
    assert.equal(res.status, 404);
    assert.equal((await managerA1(`/api/manager/students/${south.id}`)).status, 404);
    assert.equal((await managerA2(`/api/manager/students/${south.id}`)).status, 200);
    assert.equal((await as('OWNER_B')(`/api/owner/students/${south.id}`)).status, 404);
  });
});

describe('enrollment', () => {
  test('enrolls in a section of the branch; one enrollment per student and year', async () => {
    const student = (await register()).body.student;
    const res = await enroll(student.id, sections['6A'].id);
    assert.equal(res.status, 201);
    assert.equal(res.body.enrollment.section.displayName, 'Grade 6A');
    assert.equal(res.body.enrollment.academicYear.id, years.current.id);
    assert.equal((await managerA1(`/api/manager/students/${student.id}`)).body.student.status, 'enrolled');
    const dup = await enroll(student.id, sections['6B'].id);
    assert.equal(dup.status, 409);
    assert.equal(dup.body.code, 'ALREADY_ENROLLED');
    // Simultaneous enrollments in another year: exactly one succeeds.
    const results = await Promise.all([enroll(student.id, sections.n6A.id), enroll(student.id, sections.n7A.id)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  });

  test('the same name already in the class (any date of birth): a warning to confirm, and the possible-duplicates list', async () => {
    const name = { firstName: `Twin${tag}`, middleName: 'Ali', lastName: `Dup${tag}` };
    const first = (await register(profile({ ...name, dateOfBirth: '2014-01-01' }))).body.student;
    const second = (await register(profile({ ...name, dateOfBirth: '2015-02-02' }))).body.student;
    assert.equal((await enroll(first.id, sections['6A'].id)).status, 201);
    // Another section of the same class: still the same class.
    const warned = await enroll(second.id, sections['6B'].id);
    assert.equal(warned.status, 409);
    assert.equal(warned.body.code, 'POSSIBLE_DUPLICATE');
    assert.deepEqual(warned.body.details.studentNumbers, [first.studentNumber]);
    assert.equal(await prisma.enrollment.count({ where: { studentId: second.id } }), 0);
    // Confirmed (two real students can share a name): enrolled anyway.
    const confirmed = await managerA1(`/api/manager/students/${second.id}/enrollments`, { method: 'POST', body: { sectionId: sections['6B'].id, confirmDuplicate: true } });
    assert.equal(confirmed.status, 201);
    assert.equal((await managerA1(`/api/manager/students/${second.id}/enrollments`, { method: 'POST', body: { sectionId: sections['6B'].id, confirmDuplicate: 'yes' } })).status, 400);

    for (const [who, path] of [[managerA1, '/api/manager'], [ownerA, '/api/owner']]) {
      const list = await who(`${path}/students/duplicates`);
      assert.equal(list.status, 200);
      const group = list.body.groups.find((g) => g.name === `Twin${tag} Ali Dup${tag}`);
      assert.ok(group, path);
      assert.deepEqual(group.students.map((x) => x.studentNumber).sort(), [first.studentNumber, second.studentNumber].sort());
      assert.deepEqual(group.students.map((x) => x.dateOfBirth).sort(), ['2014-01-01', '2015-02-02']);
    }
    // Branch A2's Manager and another school do not see them; unknown filters are refused.
    assert.ok(!(await managerA2('/api/manager/students/duplicates')).body.groups.some((g) => g.name.includes(`Twin${tag}`)));
    assert.ok(!(await as('OWNER_B')('/api/owner/students/duplicates')).body.groups.some((g) => g.name.includes(`Twin${tag}`)));
    assert.equal((await ownerA('/api/owner/students/duplicates?other=1')).status, 400);
    assert.equal((await managerA1(`/api/manager/students/duplicates?branch=${branches.A2.id}`)).status, 400, 'a Manager has no branch filter');

    // Bulk registration into the class: the same name (another date of birth) is a possible duplicate.
    const preview = await ownerA('/api/owner/students/bulk/preview', { method: 'POST', body: { branchId: branches.A1.id, sectionId: sections['6A'].id, rows: [profile({ ...name, dateOfBirth: '2016-03-03' })] } });
    assert.deepEqual(preview.body.rows[0].duplicates.sort(), [first.studentNumber, second.studentNumber].sort());

    // Deleting the extra registration clears the group.
    assert.equal((await managerA1(`/api/manager/students/${second.id}/delete`, { method: 'POST', body: { reason: 'Registered twice by mistake' } })).status, 200);
    assert.ok(!(await managerA1('/api/manager/students/duplicates')).body.groups.some((g) => g.name.includes(`Twin${tag}`)));
  });

  test('possible duplicates → keep one: the others go with what only they have; money never; a warning and a reason first', async () => {
    const name = { firstName: `Keep${tag}`, lastName: `Twin${tag}` };
    const keep = (await register(profile({ ...name, dateOfBirth: '2014-04-04' }))).body.student;
    const extra = (await register(profile({ ...name, dateOfBirth: '2014-05-05' }))).body.student;
    const paid = (await register(profile({ ...name, dateOfBirth: '2014-06-06' }))).body.student;
    const other = (await register(profile())).body.student;
    await enroll(keep.id, sections['6A'].id);
    for (const s of [extra, paid]) await managerA1(`/api/manager/students/${s.id}/enrollments`, { method: 'POST', body: { sectionId: sections['6B'].id, confirmDuplicate: true } });
    await enroll(other.id, sections['6A'].id);
    // Something recorded only for the extra copy (removed with it) and money for the third (never removed).
    await prisma.studentExcuse.create({ data: { schoolId: schools.A.id, branchId: branches.A1.id, studentId: extra.id, startDate: new Date('2026-10-01'), endDate: new Date('2026-10-02'), reason: 'Sick', createdByName: 'Test' } });
    const payment = await prisma.feePayment.create({ data: { schoolId: schools.A.id, branchId: branches.A1.id, studentId: paid.id, amount: 1000, receivedAt: new Date(), recordedById: (await prisma.user.findFirst({ where: { email: `test-st-manager-a1-${lower}@test.edutrack.example` } })).id, recordedByName: 'Test', recordedByRole: 'MANAGER' } });

    const group = (await managerA1('/api/manager/students/duplicates')).body.groups.find((g) => g.name === `Keep${tag} Twin${tag}`);
    assert.equal(group.students.length, 3);
    const records = Object.fromEntries(group.students.map((x) => [x.id, x.records]));
    assert.equal(records[extra.id].attendance, 1);
    assert.equal(records[paid.id].payments, 1);

    const keepOne = (remove, body = {}) => managerA1(`/api/manager/students/${keep.id}/keep-duplicate`, { method: 'POST', body: { remove, reason: 'Registered twice by mistake', confirm: 'REMOVE', ...body } });
    assert.equal((await keepOne([extra.id], { confirm: undefined })).status, 400, 'the confirmation word');
    assert.equal((await keepOne([extra.id], { reason: 'x' })).status, 400, 'a reason');
    assert.equal((await keepOne([keep.id])).status, 400, 'not itself');
    const notTwin = await keepOne([other.id]);
    assert.equal(notTwin.body.code, 'NOT_DUPLICATES');
    // Money: nothing is removed, not even the copy without payments (all or none).
    const blocked = await keepOne([extra.id, paid.id]);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.code, 'DUPLICATE_HAS_PAYMENTS');
    assert.deepEqual(blocked.body.details.studentNumbers, [paid.studentNumber]);
    assert.ok(await prisma.student.findUnique({ where: { id: extra.id } }));
    assert.equal((await as('MANAGER_A2')(`/api/manager/students/${keep.id}/keep-duplicate`, { method: 'POST', body: { remove: [extra.id], reason: 'Twice', confirm: 'REMOVE' } })).status, 404, 'another branch');

    const done = await keepOne([extra.id]);
    assert.equal(done.status, 200);
    assert.deepEqual(done.body.removed, [extra.studentNumber]);
    assert.equal(await prisma.student.count({ where: { id: extra.id } }), 0);
    assert.equal(await prisma.studentExcuse.count({ where: { studentId: extra.id } }), 0);
    assert.equal(await prisma.enrollment.count({ where: { studentId: keep.id, status: 'ACTIVE' } }), 1, 'the kept registration is untouched');
    const audit = await prisma.auditEvent.findFirst({ where: { action: 'STUDENT_DELETED', targetId: extra.id } });
    assert.match(audit.description, new RegExp(`keeping ${keep.studentNumber}`));
    await prisma.feePayment.delete({ where: { id: payment.id } });
  });

  test('possible duplicates → merge: the same child (same parent phone) keeps its payments and fees on the kept registration', async () => {
    const name = { firstName: `Merge${tag}`, lastName: `Twin${tag}` };
    const keep = (await register(profile({ ...name, dateOfBirth: '2014-07-07' }))).body.student;
    const copy = (await register(profile({ ...name, dateOfBirth: '2014-07-17' }))).body.student;
    const stranger = (await register(profile({ ...name, dateOfBirth: '2014-08-08', guardianPhone: '+252 61 9999999' }))).body.student;
    await enroll(keep.id, sections['6A'].id);
    for (const s of [copy, stranger]) await managerA1(`/api/manager/students/${s.id}/enrollments`, { method: 'POST', body: { sectionId: sections['6B'].id, confirmDuplicate: true } });
    const userId = (await prisma.user.findFirst({ where: { email: `test-st-manager-a1-${lower}@test.edutrack.example` } })).id;
    const fee = (studentId, month, paid = 0) =>
      prisma.feeObligation.create({
        data: { schoolId: schools.A.id, branchId: branches.A1.id, studentId, academicYearId: years.current.id, kind: 'MONTHLY', billingMonth: new Date(`${month}-01`), title: `Monthly fee ${month}`, standardAmount: 1000, amount: 1000, netAmount: 1000, paidAmount: paid, status: paid ? 'PAID' : 'OPEN', dueDate: new Date(`${month}-10`), source: 'MANUAL' },
      });
    // October: unpaid on the kept registration, paid on the copy. November: unpaid on both. December: only on the copy.
    const keptOct = await fee(keep.id, '2025-10');
    const keptNov = await fee(keep.id, '2025-11');
    const copyOct = await fee(copy.id, '2025-10', 1000);
    const copyNov = await fee(copy.id, '2025-11');
    const copyDec = await fee(copy.id, '2025-12');
    const payment = await prisma.feePayment.create({ data: { schoolId: schools.A.id, branchId: branches.A1.id, studentId: copy.id, amount: 1000, receivedAt: new Date(), recordedById: userId, recordedByName: 'Test', recordedByRole: 'MANAGER', allocations: { create: { obligationId: copyOct.id, amount: 1000 } } } });
    await prisma.studentExcuse.create({ data: { schoolId: schools.A.id, branchId: branches.A1.id, studentId: copy.id, startDate: new Date('2025-10-01'), endDate: new Date('2025-10-02'), reason: 'Sick', createdByName: 'Test' } });
    try {
      const keepOne = (remove, body = {}) => managerA1(`/api/manager/students/${keep.id}/keep-duplicate`, { method: 'POST', body: { remove, reason: 'Registered twice by mistake', confirm: 'REMOVE', ...body } });
      // Without merge: money blocks; merge must be true or false; another parent is not the same child.
      assert.equal((await keepOne([copy.id])).body.code, 'DUPLICATE_HAS_PAYMENTS');
      assert.equal((await keepOne([copy.id], { merge: 'yes' })).status, 400);
      const notSame = await keepOne([copy.id, stranger.id], { merge: true });
      assert.equal(notSame.body.code, 'NOT_SAME_CHILD');
      assert.deepEqual(notSame.body.details.studentNumbers, [stranger.studentNumber]);
      assert.ok(await prisma.student.findUnique({ where: { id: copy.id } }), 'nothing changed');

      const done = await keepOne([copy.id], { merge: true });
      assert.equal(done.status, 200, JSON.stringify(done.body));
      assert.equal(done.body.merged, true);
      assert.equal(await prisma.student.count({ where: { id: copy.id } }), 0);
      assert.equal((await prisma.feePayment.findUnique({ where: { id: payment.id } })).studentId, keep.id, 'the payment moved');
      const fees = await prisma.feeObligation.findMany({ where: { studentId: keep.id }, orderBy: { billingMonth: 'asc' } });
      assert.deepEqual(fees.map((f) => f.id), [copyOct.id, keptNov.id, copyDec.id], 'October: the paid one; November: the kept one; December moved');
      assert.equal(await prisma.feeObligation.count({ where: { id: { in: [keptOct.id, copyNov.id] } } }), 0);
      assert.equal(await prisma.studentExcuse.count({ where: { studentId: keep.id } }), 1, 'the excuse moved');
      const audit = await prisma.auditEvent.findFirst({ where: { action: 'STUDENT_DELETED', targetId: copy.id } });
      assert.match(audit.description, new RegExp(`merged into ${keep.studentNumber}: 1 payments`));

      // Paid twice for the same month: a real double payment, refused.
      const third = (await register(profile({ ...name, dateOfBirth: '2014-07-27' }))).body.student;
      await managerA1(`/api/manager/students/${third.id}/enrollments`, { method: 'POST', body: { sectionId: sections['6B'].id, confirmDuplicate: true } });
      const thirdOct = await fee(third.id, '2025-10', 1000);
      const double = await keepOne([third.id], { merge: true });
      assert.equal(double.body.code, 'DOUBLE_PAYMENT');
      await prisma.feeObligation.delete({ where: { id: thirdOct.id } });
    } finally {
      await prisma.feeAllocation.deleteMany({ where: { paymentId: payment.id } });
      await prisma.feePayment.delete({ where: { id: payment.id } });
      await prisma.studentExcuse.deleteMany({ where: { studentId: { in: [keep.id, copy.id] } } });
    }
  });

  test('invalid year, branch, school or section are refused', async () => {
    const student = (await register()).body.student;
    assert.equal((await enroll(student.id, sections.old6A.id)).body.code, 'YEAR_CLOSED');
    assert.equal((await enroll(student.id, sections.south6A.id)).status, 404);
    assert.equal((await enroll(student.id, randomUUID())).status, 404);
    assert.equal((await managerA1(`/api/manager/students/${student.id}/enrollments`, { method: 'POST', body: { sectionId: sections['6A'].id, academicYearId: years.next.id } })).status, 400);
    assert.equal((await as('MANAGER_B1')(`/api/manager/students/${student.id}/enrollments`, { method: 'POST', body: { sectionId: sections['6A'].id } })).status, 404);
  });

  test('a section change stays in the same academic year; results are recorded', async () => {
    const { enrollment } = await enrolledStudent('6A');
    let res = await managerA1(`/api/manager/enrollments/${enrollment.id}`, { method: 'PATCH', body: { sectionId: sections.n6A.id } });
    assert.equal(res.body.code, 'WRONG_YEAR');
    res = await managerA1(`/api/manager/enrollments/${enrollment.id}`, { method: 'PATCH', body: { sectionId: sections['6B'].id, result: 'passed' } });
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.enrollment.section.displayName, res.body.enrollment.result], ['Grade 6B', 'passed']);
  });

  test('bulk registration: every row checked, duplicates confirmed, all or none, optionally enrolled', async () => {
    const existing = (await register()).body.student;
    const twin = { firstName: existing.firstName, lastName: existing.lastName, gender: 'female', dateOfBirth: existing.dateOfBirth, guardianName: 'Hodan Ali', guardianPhone: '+252 61 2345678' };
    const a = profile();
    const b = profile();
    const rows = [a, b, { ...profile(), guardianPhone: '' }, twin, { ...a }];
    const bulk = (who, path, body) => as(who)(`/api/${who.startsWith('OWNER') ? 'owner' : 'manager'}/students/bulk${path}`, { method: 'POST', body });
    const where = { branchId: branches.A1.id, sectionId: sections['6A'].id };

    // Preview: nothing saved; each row's problem and possible duplicates.
    const preview = await bulk('OWNER_A', '/preview', { rows, ...where });
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.body.summary, { total: 5, invalid: 1, duplicates: 2 });
    assert.ok(preview.body.rows[2].errors.guardianPhone);
    assert.deepEqual(preview.body.rows[3].duplicates, [existing.studentNumber]);
    assert.equal(preview.body.rows[4].sameAs, 1);
    assert.equal(preview.body.section.displayName, 'Grade 6A');
    assert.equal((await bulk('OWNER_B', '/preview', { rows, ...where })).status, 404, 'another school’s branch');
    assert.equal((await bulk('MANAGER_A1', '/preview', { rows, ...where })).status, 400, 'a Manager’s branch comes from the account');

    // All or none: an invalid row or an unconfirmed duplicate registers nobody.
    const before = await prisma.student.count({ where: { schoolId: schools.A.id } });
    const invalid = await bulk('OWNER_A', '', { rows, ...where });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.details.rows[0].row, 3);
    const valid = [a, b, twin];
    const unconfirmed = await bulk('OWNER_A', '', { rows: valid, ...where });
    assert.equal(unconfirmed.body.code, 'POSSIBLE_DUPLICATE');
    assert.equal(await prisma.student.count({ where: { schoolId: schools.A.id } }), before);

    const done = await bulk('OWNER_A', '', { rows: valid, ...where, confirm: [3] });
    assert.equal(done.status, 201);
    assert.equal(done.body.students.length, 3);
    const numbers = done.body.students.map((x) => Number(x.studentNumber.slice(1)));
    assert.deepEqual(numbers, [numbers[0], numbers[0] + 1, numbers[0] + 2], 'Student IDs in row order');
    const made = await prisma.student.findMany({ where: { id: { in: done.body.students.map((x) => x.id) } }, include: { enrollments: true } });
    assert.ok(made.every((m) => m.status === 'ENROLLED' && m.branchId === branches.A1.id && m.enrollments[0]?.sectionId === sections['6A'].id));
    assert.ok(await prisma.auditEvent.findFirst({ where: { schoolId: schools.A.id, action: 'STUDENTS_BULK_REGISTERED', actorRole: 'OWNER' } }));

    // A Manager registers in their own branch, pending enrollment without a section.
    const mine = await bulk('MANAGER_A1', '', { rows: [profile()] });
    assert.equal(mine.status, 201);
    assert.equal((await prisma.student.findUnique({ where: { id: mine.body.students[0].id } })).status, 'PENDING_ENROLLMENT');
  });

  test('the School Owner enrolls a student in a section of their own branch', async () => {
    const student = (await register()).body.student;
    const enrollAs = (who, sectionId) => as(who)(`/api/owner/students/${student.id}/enrollments`, { method: 'POST', body: { sectionId } });
    // Another branch's section, another school: refused.
    assert.equal((await enrollAs('OWNER_A', sections.south6A.id)).status, 404);
    assert.equal((await enrollAs('OWNER_B', sections['6A'].id)).status, 404);
    const res = await enrollAs('OWNER_A', sections['6A'].id);
    assert.equal(res.status, 201);
    assert.deepEqual([res.body.enrollment.section.displayName, res.body.enrollment.branch.id, res.body.enrollment.studentId], ['Grade 6A', branches.A1.id, student.id]);
    assert.equal((await enrollAs('OWNER_A', sections['6B'].id)).body.code, 'ALREADY_ENROLLED');
    assert.equal((await ownerA(`/api/owner/students/${student.id}`)).body.student.status, 'enrolled');
  });

  test('the School Owner transfers a student out; the enrollment ends and everything is kept', async () => {
    const { student, enrollment } = await enrolledStudent('6A');
    const out = (who, body) => as(who)(`/api/owner/students/${student.id}/transfer-out`, { method: 'POST', body });
    assert.equal((await out('OWNER_A', {})).status, 400);
    assert.equal((await out('OWNER_B', { reason: 'Moved city' })).status, 404);
    const res = await out('OWNER_A', { reason: 'Moved city' });
    assert.equal(res.status, 200);
    assert.equal(res.body.student.status, 'transferred_out');
    assert.equal((await prisma.enrollment.findUnique({ where: { id: enrollment.id } })).status, 'TRANSFERRED_OUT');
    assert.equal((await out('OWNER_A', { reason: 'Again' })).body.code, 'INVALID_STATUS');
  });

  test('the School Owner updates an enrollment of any branch: section within its branch and year, result', async () => {
    const { enrollment } = await enrolledStudent('6A');
    const patch = (who, body) => as(who)(`/api/owner/enrollments/${enrollment.id}`, { method: 'PATCH', body });
    // Another branch's section, another year's section, another school: refused.
    assert.equal((await patch('OWNER_A', { sectionId: sections.south6A.id })).status, 404);
    assert.equal((await patch('OWNER_A', { sectionId: sections.n6A.id })).body.code, 'WRONG_YEAR');
    assert.equal((await patch('OWNER_B', { result: 'passed' })).status, 404);
    const res = await patch('OWNER_A', { sectionId: sections['6B'].id, result: 'failed' });
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.enrollment.section.displayName, res.body.enrollment.result, res.body.enrollment.studentId], ['Grade 6B', 'failed', enrollment.studentId ?? res.body.enrollment.studentId]);
    const audit = await prisma.auditEvent.findFirst({ where: { action: 'ENROLLMENT_UPDATED', targetId: res.body.enrollment.studentId }, orderBy: { occurredAt: 'desc' } });
    assert.equal(audit.actorRole, 'OWNER');
  });

  test('directory: year, class, section and enrollment filters, with "Grade 6A" labels', async () => {
    const res = await managerA1(`/api/manager/students?academicYear=${years.current.id}&section=${sections['6A'].id}&pageSize=100`);
    assert.equal(res.status, 200);
    assert.ok(res.body.items.length > 0 && res.body.items.every((s) => s.enrollment.section.displayName === 'Grade 6A'));
    const pending = (await managerA1(`/api/manager/students?academicYear=${years.current.id}&enrollment=not_enrolled&pageSize=100`)).body.items;
    assert.ok(pending.every((s) => s.enrollment === null));
    const owner = (await ownerA(`/api/owner/students?branch=${branches.A2.id}&pageSize=100`)).body.items;
    assert.ok(owner.length > 0 && owner.every((s) => s.branch.id === branches.A2.id));
    assert.equal((await managerA1(`/api/manager/students?branch=${branches.A2.id}`)).status, 400);
  });
});

describe('bulk academic year enrollment and promotion', () => {
  const people = {};
  let batch;
  const promotion = (path = '', options) => managerA1(`/api/manager/promotions${path}`, options);
  const item = (key) => batch.items.find((i) => i.student.id === people[key].student.id);

  before(async () => {
    // Fresh students for this scenario (earlier tests' students stay pending in the review).
    await prisma.enrollment.updateMany({ where: { branchId: branches.A1.id, academicYearId: years.current.id }, data: { status: 'COMPLETED' } });
    people.passed6A = await enrolledStudent('6A', 'PASSED');
    people.failed6A = await enrolledStudent('6A', 'FAILED');
    people.passed6B = await enrolledStudent('6B', 'PASSED');
    people.passed8A = await enrolledStudent('8A', 'PASSED');
    people.unknown7A = await enrolledStudent('7A');
    people.leaving7A = await enrolledStudent('7A', 'PASSED');
    people.gone = await enrolledStudent('7A', 'PASSED');
    const res = await managerA1(`/api/manager/students/${people.gone.student.id}/transfer-out`, { method: 'POST', body: { reason: 'Family moved' } });
    assert.equal(res.body.student.status, 'transferred_out');
  });

  test('validation: years in order, new year not closed', async () => {
    assert.equal((await promotion('', { method: 'POST', body: { fromYearId: years.next.id, toYearId: years.current.id } })).body.code, 'WRONG_ORDER');
    assert.equal((await promotion('', { method: 'POST', body: { fromYearId: years.closed.id, toYearId: years.closed.id } })).status, 400);
  });

  test('the School Owner promotes a branch they choose; the steps are the same as a Manager’s', async () => {
    const start = (who, body) => as(who)('/api/owner/promotions', { method: 'POST', body });
    const years2 = { fromYearId: years.current.id, toYearId: years.next.id };
    assert.equal((await start('OWNER_A', years2)).status, 400, 'the branch is required');
    assert.equal((await start('OWNER_A', { ...years2, branchId: branches.B1.id })).status, 404, 'another school’s branch');
    const res = await start('OWNER_A', { ...years2, branchId: branches.A2.id });
    assert.equal(res.status, 200);
    assert.equal(res.body.batch.branch.id, branches.A2.id);
    assert.equal(res.body.batch.status, 'draft');
    assert.equal((await ownerA(`/api/owner/promotions/${res.body.batch.id}/refresh`, { method: 'POST' })).status, 200);
    assert.ok((await ownerA('/api/owner/promotions')).body.items.some((b) => b.id === res.body.batch.id));
    // The North Manager does not see the South branch’s promotion.
    assert.equal((await managerA1(`/api/manager/promotions/${res.body.batch.id}`)).status, 404);
    assert.equal((await as('OWNER_B')(`/api/owner/promotions/${res.body.batch.id}`)).status, 404);
  });

  test('recommendations: promote with the same section, repeat, graduate, review; missing destinations flagged', async () => {
    const res = await promotion('', { method: 'POST', body: { fromYearId: years.current.id, toYearId: years.next.id } });
    assert.equal(res.status, 200);
    batch = res.body;
    assert.equal(batch.batch.status, 'draft');
    // Transferred-out students are not candidates.
    assert.equal(item('gone'), undefined);
    assert.deepEqual([item('passed6A').decision, item('passed6A').target.displayName], ['PROMOTE', 'Grade 7A']);
    assert.deepEqual([item('failed6A').decision, item('failed6A').target.displayName], ['REPEAT', 'Grade 6A']);
    assert.deepEqual([item('passed6B').decision, item('passed6B').target, item('passed6B').missingTarget], ['PROMOTE', null, true]);
    assert.match(item('passed6B').recommendationNote, /Grade 7B does not exist/);
    assert.equal(item('passed8A').decision, 'GRADUATE');
    assert.equal(item('unknown7A').decision, 'PENDING');
    assert.equal(batch.summary.missingTargets, 1);
    assert.ok(batch.groups.find((g) => g.displayName === 'Grade 6A').students >= 2);
    // Starting again resumes the same batch.
    const again = await promotion('', { method: 'POST', body: { fromYearId: years.current.id, toYearId: years.next.id } });
    assert.equal(again.body.batch.id, batch.batch.id);
  });

  test('confirmation needs every destination, a typed confirmation, and the right Manager', async () => {
    const id = batch.batch.id;
    assert.equal((await promotion(`/${id}/confirm`, { method: 'POST', body: { confirm: 'PROCESS' } })).body.code, 'MISSING_TARGETS');
    // The Manager creates Grade 7B for the new year; a refresh fills the destination.
    const created = await managerA1('/api/manager/sections', { method: 'POST', body: { classId: classes[7].id, academicYearId: years.next.id, name: 'B' } });
    assert.equal(created.status, 201);
    batch = (await promotion(`/${id}/refresh`, { method: 'POST' })).body;
    assert.equal(item('passed6B').target.displayName, 'Grade 7B');
    // Manager decisions: transfer one student out; an invalid destination is refused.
    const bad = await promotion(`/${id}/items`, { method: 'PATCH', body: { items: [{ id: item('failed6A').id, decision: 'REPEAT', targetSectionId: sections.n7A.id }] } });
    assert.equal(bad.body.code, 'INVALID_TARGET');
    batch = (await promotion(`/${id}/items`, { method: 'PATCH', body: { items: [{ id: item('leaving7A').id, decision: 'TRANSFER_OUT' }] } })).body;
    assert.equal(item('leaving7A').decision, 'TRANSFER_OUT');

    assert.equal((await promotion(`/${id}/confirm`, { method: 'POST', body: {} })).status, 400);
    assert.equal((await managerA2(`/api/manager/promotions/${id}/confirm`, { method: 'POST', body: { confirm: 'PROCESS' } })).status, 404);
    assert.equal((await ownerA(`/api/owner/promotions/${id}`)).status, 200);
    assert.equal((await promotion(`/${id}/process`, { method: 'POST' })).body.code, 'NOT_CONFIRMED');
  });

  test('processing: a failure is reported per student, retried, and nothing is enrolled twice', async () => {
    const id = batch.batch.id;
    // The repeating student's destination becomes inactive before processing: that student fails.
    await prisma.section.update({ where: { id: sections.n6A.id }, data: { status: 'INACTIVE' } });
    batch = (await promotion(`/${id}/confirm`, { method: 'POST', body: { confirm: 'PROCESS' } })).body;
    assert.equal(batch.batch.status, 'processing');
    assert.equal(item('unknown7A').status, 'excluded');

    batch = (await promotion(`/${id}/process`, { method: 'POST' })).body;
    assert.equal(batch.batch.status, 'completed');
    assert.equal(item('failed6A').status, 'failed');
    assert.match(item('failed6A').error, /no longer active/);
    assert.equal(item('passed6A').status, 'done');
    assert.equal(item('passed6A').result, 'Grade 7A');

    await prisma.section.update({ where: { id: sections.n6A.id }, data: { status: 'ACTIVE' } });
    batch = (await promotion(`/${id}/retry`, { method: 'POST' })).body;
    assert.equal(batch.batch.status, 'processing');
    // Two simultaneous process calls: each student is processed once.
    const [a, b] = await Promise.all([promotion(`/${id}/process`, { method: 'POST' }), promotion(`/${id}/process`, { method: 'POST' })]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    batch = (await promotion(`/${id}`)).body;
    assert.equal(item('failed6A').status, 'done');
    assert.equal(batch.summary.status.failed, 0);
    const nextYear = await prisma.enrollment.count({ where: { academicYearId: years.next.id, branchId: branches.A1.id } });
    // Processing again changes nothing.
    await promotion(`/${id}/process`, { method: 'POST' });
    assert.equal(await prisma.enrollment.count({ where: { academicYearId: years.next.id, branchId: branches.A1.id } }), nextYear);
    assert.ok(await prisma.auditEvent.findFirst({ where: { targetId: id, action: 'PROMOTION_PROCESSED' } }));
  });

  test('outcomes and history: promoted, repeating, graduated, transferred, pending', async () => {
    const view = async (key) => (await managerA1(`/api/manager/students/${people[key].student.id}`)).body.student;
    const promoted = await view('passed6A');
    assert.deepEqual(
      promoted.enrollments.map((e) => [e.academicYear.name, e.section.displayName, e.status, e.entry]),
      [
        ['2025/2026', 'Grade 6A', 'completed', 'new'],
        ['2026/2027', 'Grade 7A', 'active', 'promoted'],
      ],
    );
    assert.equal(promoted.enrollments[1].previousEnrollmentId, promoted.enrollments[0].id);
    assert.equal(promoted.enrollments[0].decision.decision, 'promote');
    assert.equal(promoted.studentNumber, people.passed6A.student.studentNumber, 'the Student ID survives promotion');

    const repeating = await view('failed6A');
    assert.deepEqual(repeating.enrollments.map((e) => [e.class.name, e.entry]), [['Grade 6', 'new'], ['Grade 6', 'repeated']]);

    const graduate = await view('passed8A');
    assert.equal(graduate.status, 'graduated');
    assert.deepEqual(graduate.enrollments.map((e) => e.status), ['graduated']);
    assert.equal((await enroll(graduate.id, sections.n8A.id)).body.code, 'STUDENT_GRADUATED');

    const leaving = await view('leaving7A');
    assert.equal(leaving.status, 'transferred_out');
    assert.deepEqual(leaving.enrollments.map((e) => e.status), ['transferred_out']);

    const pending = await view('unknown7A');
    assert.equal(pending.status, 'enrolled');
    assert.deepEqual(pending.enrollments.map((e) => [e.academicYear.name, e.status]), [['2025/2026', 'active']]);
  });

  test('a confirmed promotion cannot be changed', async () => {
    const id = batch.batch.id;
    assert.equal((await promotion(`/${id}/items`, { method: 'PATCH', body: { items: [{ id: item('unknown7A').id, decision: 'PROMOTE' }] } })).body.code, 'NOT_DRAFT');
    assert.equal((await promotion(`/${id}/confirm`, { method: 'POST', body: { confirm: 'PROCESS' } })).body.code, 'NOT_DRAFT');
  });
});

describe('correcting mistakes: undo a transfer out, delete a registration', () => {
  // A fee of next month (always cancelled by a withdrawal), written directly: fees are off for the test school.
  const nextMonth = () => {
    const d = new Date();
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  };
  const fee = (student, enrollment, values = {}) =>
    prisma.feeObligation.create({
      data: {
        schoolId: schools.A.id,
        branchId: branches.A1.id,
        studentId: student.id,
        enrollmentId: enrollment?.id ?? null,
        academicYearId: years.current.id,
        kind: 'MONTHLY',
        billingMonth: nextMonth(),
        title: `Monthly fee ${randomBytes(2).toString('hex')}`,
        standardAmount: 1000,
        amount: 1000,
        netAmount: 1000,
        dueDate: nextMonth(),
        source: 'GENERATED',
        ...values,
      },
    });
  const undo = (studentId, body = { reason: 'Transferred out by mistake' }, who = managerA1) =>
    who(`/api/${who === ownerA ? 'owner' : 'manager'}/students/${studentId}/undo-transfer-out`, { method: 'POST', body });
  const remove = (studentId, body = { reason: 'Registered by mistake' }, who = managerA1) =>
    who(`/api/${who === ownerA ? 'owner' : 'manager'}/students/${studentId}/delete`, { method: 'POST', body });
  const transfer = (studentId) => managerA1(`/api/manager/students/${studentId}/transfer-out`, { method: 'POST', body: { reason: 'Family moved' } });

  test('undo: the same enrollment is active again, the student enrolled, the fees the withdrawal cancelled are back; audited', async () => {
    const { student, enrollment } = await enrolledStudent('6B');
    const charged = await fee(student, enrollment);
    // Cancelled by a person before: stays cancelled.
    const byHand = await fee(student, enrollment, { kind: 'OTHER', billingMonth: null, status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'Waived', cancelledByName: 'Hodan' });
    assert.equal((await transfer(student.id)).status, 200);
    assert.equal((await prisma.feeObligation.findUnique({ where: { id: charged.id } })).status, 'CANCELLED');

    assert.equal((await undo(student.id, {})).status, 400, 'a reason is required');
    assert.equal((await undo(student.id, undefined, managerA2)).status, 404, 'another branch’s Manager');
    const res = await undo(student.id);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.student.status, 'enrolled');
    const back = await prisma.enrollment.findUnique({ where: { id: enrollment.id } });
    assert.equal(back.status, 'ACTIVE');
    assert.equal(back.endedAt, null);
    assert.equal(back.sectionId, sections['6B'].id);
    const stored = await prisma.student.findUnique({ where: { id: student.id } });
    assert.equal(stored.statusReason, null);
    const restored = await prisma.feeObligation.findUnique({ where: { id: charged.id }, include: { changes: true } });
    assert.equal(restored.status, 'OPEN');
    assert.equal(restored.cancelReason, null);
    assert.ok(restored.changes.some((c) => c.type === 'REINSTATED' && c.reason === 'The transfer out was undone.'));
    assert.equal((await prisma.feeObligation.findUnique({ where: { id: byHand.id } })).status, 'CANCELLED');
    const event = await prisma.auditEvent.findFirst({ where: { targetId: student.id, action: 'STUDENT_TRANSFER_OUT_UNDONE' } });
    assert.match(event.description, /Transfer out undone \(back in Grade 6B, 2025\/2026\)/);
    assert.match(event.description, /Reason: Transferred out by mistake/);

    const again = await undo(student.id);
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'NOT_TRANSFERRED_OUT');
  });

  test('undo by the School Owner; a student transferred out before enrolling goes back to pending enrollment', async () => {
    const student = (await register()).body.student;
    assert.equal((await transfer(student.id)).status, 200);
    const res = await undo(student.id, undefined, ownerA);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.student.status, 'pending_enrollment');
  });

  test('undo is refused when the academic year of that enrollment is closed', async () => {
    const student = (await register()).body.student;
    const at = new Date();
    await prisma.enrollment.create({
      data: { schoolId: schools.A.id, branchId: branches.A1.id, studentId: student.id, academicYearId: years.closed.id, sectionId: sections.old6A.id, entry: 'NEW', status: 'TRANSFERRED_OUT', endedAt: at },
    });
    await prisma.student.update({ where: { id: student.id }, data: { status: 'TRANSFERRED_OUT', statusReason: 'Left', statusChangedAt: at } });
    const res = await undo(student.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'YEAR_CLOSED');
    assert.equal((await prisma.student.findUnique({ where: { id: student.id } })).status, 'TRANSFERRED_OUT', 'nothing changed');
  });

  test('delete: a registration made by mistake is removed with its enrollment and untouched fees; audited by name and Student ID', async () => {
    const pending = (await register()).body.student;
    assert.equal((await remove(pending.id, {})).status, 400, 'a reason is required');
    assert.equal((await remove(pending.id, undefined, managerA2)).status, 404, 'another branch’s Manager');
    let res = await remove(pending.id);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(await prisma.student.findUnique({ where: { id: pending.id } }), null);
    const event = await prisma.auditEvent.findFirst({ where: { targetId: pending.id, action: 'STUDENT_DELETED' } });
    assert.equal(event.targetName, `${pending.fullName} (${pending.studentNumber})`);
    assert.match(event.description, /Reason: Registered by mistake/);
    assert.equal((await managerA1(`/api/manager/students/${pending.id}`)).status, 404);

    const { student, enrollment } = await enrolledStudent('6A');
    const untouched = await fee(student, enrollment);
    res = await remove(student.id, undefined, ownerA);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(await prisma.enrollment.findUnique({ where: { id: enrollment.id } }), null);
    assert.equal(await prisma.feeObligation.findUnique({ where: { id: untouched.id } }), null);
  });

  test('delete is refused once something is recorded for the student (a paid fee); nothing is removed', async () => {
    const { student, enrollment } = await enrolledStudent('6A');
    await fee(student, enrollment, { paidAmount: 500 });
    const res = await remove(student.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'STUDENT_HAS_RECORDS');
    assert.deepEqual(res.body.details.records, ['fees']);
    assert.match(res.body.error, /Transfer the student out instead/);
    assert.ok(await prisma.student.findUnique({ where: { id: student.id } }));
    assert.ok(await prisma.enrollment.findUnique({ where: { id: enrollment.id } }));
  });
});

describe('larger batches are processed in chunks', () => {
  test('120 students across several calls, each once', async () => {
    const yearA = await prisma.academicYear.create({ data: { schoolId: schools.A.id, name: '2030/2031', nameKey: '2030/2031', startDate: new Date('2030-09-01'), endDate: new Date('2031-06-30'), status: 'PLANNED' } });
    const yearB = await prisma.academicYear.create({ data: { schoolId: schools.A.id, name: '2031/2032', nameKey: '2031/2032', startDate: new Date('2031-09-01'), endDate: new Date('2032-06-30'), status: 'PLANNED' } });
    const from = await prisma.section.create({ data: { schoolId: schools.A.id, branchId: branches.A2.id, classId: classes[6].id, academicYearId: yearA.id, name: 'A', nameKey: 'a' } });
    await prisma.section.create({ data: { schoolId: schools.A.id, branchId: branches.A2.id, classId: classes[7].id, academicYearId: yearB.id, name: 'A', nameKey: 'a' } });
    const rows = Array.from({ length: 120 }, (_, i) => ({
      id: randomUUID(),
      schoolId: schools.A.id,
      branchId: branches.A2.id,
      studentNumber: `BULK${tag}-${i}`,
      firstName: `Bulk${i}`,
      lastName: 'Student',
      nameKey: `bulk${i} student`,
      gender: 'MALE',
      dateOfBirth: new Date('2014-01-01'),
      guardianName: 'Guardian',
      guardianPhone: '+252 61 2345678',
      status: 'ENROLLED',
    }));
    await prisma.student.createMany({ data: rows });
    await prisma.enrollment.createMany({
      data: rows.map((s) => ({ schoolId: schools.A.id, branchId: branches.A2.id, studentId: s.id, academicYearId: yearA.id, sectionId: from.id, result: 'PASSED' })),
    });

    let res = await managerA2('/api/manager/promotions', { method: 'POST', body: { fromYearId: yearA.id, toYearId: yearB.id } });
    assert.equal(res.body.summary.decisions.PROMOTE, 120);
    const id = res.body.batch.id;
    res = await managerA2(`/api/manager/promotions/${id}/confirm`, { method: 'POST', body: { confirm: 'PROCESS' } });
    let calls = 0;
    do {
      res = await managerA2(`/api/manager/promotions/${id}/process`, { method: 'POST' });
      calls += 1;
    } while (res.body.batch.status === 'processing' && calls < 20);
    assert.equal(res.body.batch.status, 'completed');
    assert.equal(res.body.summary.status.done, 120);
    assert.equal(await prisma.enrollment.count({ where: { academicYearId: yearB.id } }), 120);
  });
});

describe('Student IDs (one letter + four digits, one sequence per school)', () => {
  const sequenceOf = async (key) => (await prisma.school.findUnique({ where: { id: schools[key].id }, select: { studentSequence: true } })).studentSequence;
  const idFor = (n) => `S${String(n).padStart(4, '0')}`;
  const ownerB = as('OWNER_B');

  test('consecutive across the branches of a school: one shared sequence', async () => {
    const start = await sequenceOf('A');
    const a = (await register(profile(), managerA1)).body.student;
    const b = (await register(profile(), managerA2)).body.student;
    const c = (await register({ ...profile(), branchId: branches.A2.id }, ownerA)).body.student;
    assert.deepEqual([a.studentNumber, b.studentNumber, c.studentNumber], [idFor(start + 1), idFor(start + 2), idFor(start + 3)]);
    assert.deepEqual([a.branch.id, b.branch.id, c.branch.id], [branches.A1.id, branches.A2.id, branches.A2.id]);
    assert.equal(await sequenceOf('A'), start + 3);
  });

  test('each school has its own sequence: the same ID can exist in two schools', async () => {
    const startB = await sequenceOf('B');
    const s = (await ownerB('/api/owner/students', { method: 'POST', body: { ...profile(), branchId: branches.B1.id } })).body.student;
    assert.equal(s.studentNumber, idFor(startB + 1));
    // School A (also "Student Test …") already has that number: unique per school, not across schools.
    assert.ok(await prisma.student.findFirst({ where: { schoolId: schools.A.id, studentNumber: s.studentNumber } }));
  });

  test('concurrent registrations in different branches get distinct, consecutive IDs', async () => {
    const start = await sequenceOf('A');
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => register(profile(), i % 2 ? managerA2 : managerA1)));
    assert.deepEqual(results.map((r) => r.status), Array(8).fill(201));
    const ids = results.map((r) => r.body.student.studentNumber).sort();
    assert.deepEqual(ids, Array.from({ length: 8 }, (_, i) => idFor(start + i + 1)));
    assert.equal(await sequenceOf('A'), start + 8);
  });

  test('the database refuses a duplicate ID within a school', async () => {
    const existing = await prisma.student.findFirst({ where: { schoolId: schools.A.id, studentNumber: { startsWith: 'S' } } });
    await assert.rejects(
      prisma.student.create({ data: { schoolId: schools.A.id, branchId: branches.A1.id, studentNumber: existing.studentNumber, firstName: 'Dup', lastName: 'Licate', nameKey: `dup licate ${lower}`, gender: 'MALE', dateOfBirth: new Date('2014-01-01'), guardianName: 'G', guardianPhone: '+252 61 2345678' } }),
      (error) => error.code === 'P2002',
    );
  });

  test('after S9999 registration is refused (409), nothing is created and no number is used', async () => {
    const saved = await sequenceOf('A');
    await prisma.school.update({ where: { id: schools.A.id }, data: { studentSequence: 9999 } });
    try {
      const before = await prisma.student.count({ where: { schoolId: schools.A.id } });
      const res = await register(profile(), managerA1);
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'STUDENT_ID_LIMIT');
      assert.equal(await sequenceOf('A'), 9999);
      assert.equal(await prisma.student.count({ where: { schoolId: schools.A.id } }), before);
    } finally {
      await prisma.school.update({ where: { id: schools.A.id }, data: { studentSequence: saved } });
    }
  });

  test('a school name without a Latin letter uses the School Code letter', async () => {
    const name = schools.B.name;
    await prisma.school.update({ where: { id: schools.B.id }, data: { name: 'مدرسة الاختبار' } });
    try {
      const n = (await sequenceOf('B')) + 1;
      const s = (await ownerB('/api/owner/students', { method: 'POST', body: { ...profile(), branchId: branches.B1.id } })).body.student;
      assert.equal(s.studentNumber, `T${String(n).padStart(4, '0')}`, 'School Code TST… gives T');
    } finally {
      await prisma.school.update({ where: { id: schools.B.id }, data: { name } });
    }
  });

  test('the Student ID stays the same when the student moves to another branch', async () => {
    const { student } = await enrolledStudent('6A');
    const res = await ownerA(`/api/owner/students/${student.id}/transfer-branch`, { method: 'POST', body: { sectionId: sections.south6A.id, reason: 'Closer to home' } });
    assert.equal(res.status, 200);
    const after = await prisma.student.findUnique({ where: { id: student.id } });
    assert.equal(after.branchId, branches.A2.id);
    assert.equal(after.studentNumber, student.studentNumber);
  });

  test('a former Student ID typed in full still finds the student; partial old IDs do not', async () => {
    const s = (await register(profile(), managerA1)).body.student;
    const old = `TST${tag}-A-B001-S0042`;
    await prisma.studentNumberChange.create({ data: { schoolId: schools.A.id, studentId: s.id, oldNumber: old, newNumber: s.studentNumber, reason: 'Test' } });
    let res = await managerA1(`/api/manager/students?q=${encodeURIComponent(old.toLowerCase())}`);
    assert.deepEqual(res.body.items.map((i) => i.id), [s.id]);
    res = await managerA1(`/api/manager/students?q=${encodeURIComponent(s.studentNumber)}`);
    assert.ok(res.body.items.some((i) => i.id === s.id));
    res = await managerA1('/api/manager/students?q=S0042');
    assert.ok(!res.body.items.some((i) => i.id === s.id) || s.studentNumber === 'S0042');
  });
});

describe('converted Student IDs (migration 20261201090000_short_student_ids)', () => {
  test('every recorded conversion: the student still exists with the new ID, one conversion per student', async () => {
    const rows = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE s."id" IS NULL OR s."studentNumber" <> c."newNumber" OR s."schoolId" <> c."schoolId")::int AS broken,
             COUNT(*) FILTER (WHERE c."newNumber" !~ '^[A-Z][0-9]{4}$')::int AS invalid,
             (COUNT(*) - COUNT(DISTINCT c."studentId"))::int AS repeated
      FROM "StudentNumberChange" c LEFT JOIN "Student" s ON s."id" = c."studentId"
      WHERE c."reason" = 'Converted to the short Student ID format'`;
    assert.equal(rows[0].broken, 0);
    assert.equal(rows[0].invalid, 0);
    assert.equal(rows[0].repeated, 0);
    const dupes = await prisma.$queryRaw`SELECT 1 FROM "Student" GROUP BY "schoolId", "studentNumber" HAVING COUNT(*) > 1`;
    assert.equal(dupes.length, 0);
  });
});
