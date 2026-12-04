/*
 * Fee Management (docs/business-rules.md → Fee Management), end to end through the API: the module
 * switch, accountant accounts, fee structures and monthly generation (enrollment month, duplicates,
 * failures and retries, structure changes), individual adjustments, cash payments with exact
 * allocation (part payments, repeated submissions), receipts, reversals, discounts and their
 * combination, invoices (single, bulk, status), examination fees (assignment, withdrawal, cancellation),
 * clearance and exceptions, branch transfers, independent cash closing (shortage, correction), reports,
 * audit records, permissions and school isolation.
 * Runs on the Neon dev branch (`npm test`); everything it creates is removed afterwards.
 */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import app from '../src/app.js';
import { getPrisma } from '../src/config/prisma.js';
import { calendarToday } from '../src/features/academic-calendar/calendar.service.js';
import { hashPassword } from '../src/features/auth/password.js';
import { resetLimiter } from '../src/features/auth/rateLimit.js';
import { setGenerationFault } from '../src/features/fees/feeGeneration.service.js';
import { addDays, addMonths, monthOf } from '../src/features/fees/feeRules.js';

if (process.env.EDUTRACK_DB_BRANCH !== 'dev') throw new Error('Fee tests only run against the Neon dev branch (npm test).');

const prisma = getPrisma();
const ORIGIN = 'http://localhost:5173';
const tag = randomBytes(3).toString('hex').toUpperCase();
const lower = tag.toLowerCase();
const PASSWORD = `Fee-${randomBytes(9).toString('base64url')}-9a`;
const cookies = {};
const ctx = {};
const S = {};
let server;
let base;
let today;
let month;

async function call(path, { method = 'GET', body, as } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(method !== 'GET' && { origin: ORIGIN }), ...(as && { cookie: cookies[as] }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const type = response.headers.get('content-type') ?? '';
  if (!type.includes('json')) return { status: response.status, type, buffer: Buffer.from(await response.arrayBuffer()) };
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const api = (as, prefix) => (path, o = {}) => call(`/api/${prefix}/fees${path}`, { ...o, as });
const owner = api('OWNER', 'owner');
const manager = api('MANAGER', 'manager');
const manager2 = api('MANAGER2', 'manager');
const accountant = api('ACCOUNTANT', 'accountant');
const owner2 = api('OWNER2', 'owner');
const ok = (res, status = 200) => assert.equal(res.status, status, JSON.stringify(res.body ?? res.type));

async function login(key, email) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: JSON.stringify({ email, password: PASSWORD }) });
  assert.equal(res.status, 200, `login ${key}`);
  cookies[key] = res.headers.get('set-cookie')?.split(';')[0];
}
const userEmail = (key) => `test-fees-${key}-${lower}@test.edutrack.example`;
async function makeUser(key, role, branchId) {
  return prisma.user.create({ data: { name: `${key} ${tag}`, email: userEmail(key), role, ...(branchId && { branchId }), passwordHash: await hashPassword(PASSWORD) } });
}
const obligationsOf = (studentId, where = {}) => prisma.feeObligation.findMany({ where: { studentId, ...where }, orderBy: [{ billingMonth: 'asc' }, { createdAt: 'asc' }] });

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  resetLimiter();
  today = await calendarToday();
  month = monthOf(today);
  const yearStart = addMonths(month, -2);
  const school = await prisma.school.create({ data: { code: `TFEE${tag}`, name: `Fees ${tag}`, location: 'Mogadishu', phone: '+252 61 1234567', address: 'Road 1', examinationsEnabled: true } });
  ctx.school = school;
  ctx.b1 = await prisma.branch.create({ data: { schoolId: school.id, number: 1, code: `TFEE${tag}-B001`, name: 'Main', nameKey: `main ${lower}`, address: 'Road', city: 'Mogadishu' } });
  ctx.b2 = await prisma.branch.create({ data: { schoolId: school.id, number: 2, code: `TFEE${tag}-B002`, name: 'North', nameKey: `north ${lower}`, address: 'Road', city: 'Mogadishu' } });
  ctx.year = await prisma.academicYear.create({ data: { schoolId: school.id, name: `Y ${tag}`, nameKey: `y ${lower}`, startDate: new Date(`${yearStart}T00:00:00Z`), endDate: new Date(`${addDays(addMonths(month, 8), -1)}T00:00:00Z`), status: 'CURRENT', startedAt: new Date() } });
  await prisma.academicWeekdays.create({ data: { schoolId: school.id, academicYearId: ctx.year.id, days: ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI'], effectiveFrom: new Date(`${yearStart}T00:00:00Z`) } });
  ctx.class = await prisma.schoolClass.create({ data: { schoolId: school.id, name: 'Grade 7', nameKey: 'grade 7', sequence: 1 } });
  ctx.subject = await prisma.subject.create({ data: { schoolId: school.id, name: 'Math', nameKey: 'math' } });
  await prisma.classSubject.create({ data: { schoolId: school.id, classId: ctx.class.id, subjectId: ctx.subject.id } });
  ctx.examType = await prisma.examType.create({ data: { schoolId: school.id, name: 'Mid-Term', nameKey: 'mid-term', defaultMaxMarks: 50, stopsLessons: false } });
  const scale = await prisma.gradingScale.create({ data: { schoolId: school.id, name: 'Letters', nameKey: 'letters', isDefault: true } });
  await prisma.gradeBand.create({ data: { scaleId: scale.id, label: 'A', minPercent: 0, maxPercent: 100, passes: true } });
  ctx.secA = await prisma.section.create({ data: { schoolId: school.id, branchId: ctx.b1.id, classId: ctx.class.id, academicYearId: ctx.year.id, name: 'A', nameKey: 'a' } });
  ctx.secN = await prisma.section.create({ data: { schoolId: school.id, branchId: ctx.b2.id, classId: ctx.class.id, academicYearId: ctx.year.id, name: 'N', nameKey: 'n' } });
  const student = async (key, branch, section, enrolledAt) => {
    const s = await prisma.student.create({
      data: { schoolId: school.id, branchId: branch.id, studentNumber: `TFEE${tag}-${key}`, firstName: key, lastName: 'Test', nameKey: `${key} ${lower}`, gender: 'MALE', dateOfBirth: new Date('2012-01-01T00:00:00Z'), guardianName: 'Guardian', guardianPhone: '+252 61 7654321', status: 'ENROLLED' },
    });
    await prisma.enrollment.create({ data: { schoolId: school.id, branchId: branch.id, studentId: s.id, academicYearId: ctx.year.id, sectionId: section.id, enrolledAt } });
    S[key] = s;
  };
  await student('s1', ctx.b1, ctx.secA, new Date(`${yearStart}T08:00:00Z`));
  await student('s2', ctx.b1, ctx.secA, new Date());
  await student('s3', ctx.b1, ctx.secA, new Date(`${yearStart}T08:00:00Z`));
  await student('s4', ctx.b2, ctx.secN, new Date(`${yearStart}T08:00:00Z`));
  const o = await makeUser('owner', 'OWNER');
  await prisma.school.update({ where: { id: school.id }, data: { ownerId: o.id } });
  await makeUser('manager', 'MANAGER', ctx.b1.id);
  await makeUser('manager2', 'MANAGER', ctx.b2.id);
  await login('OWNER', userEmail('owner'));
  await login('MANAGER', userEmail('manager'));
  await login('MANAGER2', userEmail('manager2'));
  // Another school, to check isolation.
  ctx.school2 = await prisma.school.create({ data: { code: `TFEX${tag}`, name: `Other ${tag}`, location: 'Hargeisa', feesEnabled: true } });
  const o2 = await makeUser('owner2', 'OWNER');
  await prisma.school.update({ where: { id: ctx.school2.id }, data: { ownerId: o2.id } });
  await login('OWNER2', userEmail('owner2'));
});

after(async () => {
  setGenerationFault(null);
  const schoolIds = [ctx.school.id, ctx.school2.id];
  const where = { schoolId: { in: schoolIds } };
  const userIds = (await prisma.user.findMany({ where: { email: { endsWith: `-${lower}@test.edutrack.example` } }, select: { id: true } })).map((u) => u.id);
  await prisma.pushMessage.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.notification.deleteMany({ where: { recipientId: { in: userIds } } });
  await prisma.feeAllocation.deleteMany({ where: { payment: where } });
  await prisma.feeReceipt.deleteMany({ where });
  await prisma.feePayment.deleteMany({ where });
  await prisma.cashClosingRevision.deleteMany({ where: { closing: where } });
  await prisma.cashClosing.deleteMany({ where });
  await prisma.feeInvoiceLine.deleteMany({ where: { invoice: where } });
  await prisma.feeInvoice.deleteMany({ where });
  await prisma.feeObligationDiscount.deleteMany({ where: { obligation: where } });
  await prisma.feeObligationChange.deleteMany({ where: { obligation: where } });
  await prisma.feeObligation.deleteMany({ where });
  await prisma.feeLevelFee.deleteMany({ where });
  await prisma.studentDiscount.deleteMany({ where });
  await prisma.feeDiscountPolicy.deleteMany({ where });
  await prisma.studentFeeAdjustment.deleteMany({ where });
  await prisma.feeStructureRate.deleteMany({ where: { structure: where } });
  await prisma.feeStructure.deleteMany({ where });
  await prisma.examFeeRate.deleteMany({ where });
  await prisma.feeClearanceException.deleteMany({ where });
  await prisma.feeReminderLog.deleteMany({ where });
  await prisma.feeGenerationRun.deleteMany({ where });
  await prisma.feeCounter.deleteMany({ where });
  await prisma.feeBranding.deleteMany({ where });
  await prisma.feeSettings.deleteMany({ where });
  await prisma.examPaper.deleteMany({ where });
  await prisma.examinationClass.deleteMany({ where: { examination: where } });
  await prisma.examination.deleteMany({ where });
  await prisma.examSettings.deleteMany({ where });
  await prisma.enrollment.deleteMany({ where });
  await prisma.student.deleteMany({ where });
  await prisma.section.deleteMany({ where });
  await prisma.classSubject.deleteMany({ where });
  await prisma.subject.deleteMany({ where });
  await prisma.schoolClass.deleteMany({ where });
  await prisma.academicWeekdays.deleteMany({ where });
  await prisma.examType.deleteMany({ where });
  await prisma.gradeBand.deleteMany({ where: { scale: where } });
  await prisma.gradingScale.deleteMany({ where });
  await prisma.auditEvent.deleteMany({ where: { OR: [where, { actorId: { in: userIds } }] } });
  await prisma.academicYear.deleteMany({ where });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.school.updateMany({ where: { id: { in: schoolIds } }, data: { ownerId: null } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.branch.deleteMany({ where });
  await prisma.school.deleteMany({ where: { id: { in: schoolIds } } });
  server.close();
  await prisma.$disconnect();
});

describe('Fee Management', () => {
  test('the module is off until the Super Admin switches it on', async () => {
    const status = await owner('/status');
    ok(status);
    assert.equal(status.body.featureEnabled, false);
    const res = await owner('/overview');
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'FEATURE_DISABLED');
    await prisma.school.update({ where: { id: ctx.school.id }, data: { feesEnabled: true } });
    const on = await owner('/status');
    assert.equal(on.body.featureEnabled, true);
    assert.equal(on.body.permissions.configure, true);
  });

  test('the School Owner creates an Accountant, who signs in to their branch only', async () => {
    const created = await owner('/accountants', { method: 'POST', body: { name: `Accountant ${tag}`, email: userEmail('accountant'), phone: '+252 61 5550000', branchId: ctx.b1.id, password: PASSWORD } });
    ok(created, 201);
    ctx.accountantId = created.body.accountant.id;
    assert.equal(created.body.accountant.passwordChangePending, true);
    await prisma.user.update({ where: { id: ctx.accountantId }, data: { mustChangePassword: false } });
    await login('ACCOUNTANT', userEmail('accountant'));
    const status = await accountant('/status');
    assert.equal(status.body.role, 'ACCOUNTANT');
    assert.equal(status.body.permissions.recordPayments, true);
    assert.equal(status.body.permissions.configure, false);
    assert.equal(status.body.permissions.reversePayments, false);
    // A Manager cannot manage accountants; an Accountant has no Manager API.
    assert.equal((await manager('/accountants')).status, 403);
    assert.equal((await call('/api/manager/students', { as: 'ACCOUNTANT' })).status, 403);
  });

  test('fee structures charge each student from their enrollment month; no duplicates', async () => {
    // Managers set fee structures only while the school allows it (on by default).
    assert.equal((await manager('/structures')).body.canEdit, true);
    ok(await owner('/settings', { method: 'PUT', body: { values: { managersSetStructures: false } } }));
    assert.equal((await manager('/structures')).body.canEdit, false);
    assert.equal((await manager('/structures', { method: 'POST', body: { class: ctx.class.id, monthlyFee: 2000 } })).status, 403);
    assert.equal((await manager('/exam-fees', { method: 'PUT', body: { rates: [] } })).status, 403);
    ok(await owner('/settings', { method: 'PUT', body: { values: { managersSetStructures: true } } }));
    ok(await manager('/structures', { method: 'POST', body: { class: ctx.class.id, monthlyFee: 2000 } }), 201);
    const made = await prisma.auditEvent.findFirst({ where: { schoolId: ctx.school.id, action: 'FEE_STRUCTURE_CREATED' } });
    assert.equal(made.actorRole, 'MANAGER');
    const s1 = await obligationsOf(S.s1.id, { kind: 'MONTHLY' });
    assert.deepEqual(s1.map((o) => o.billingMonth.toISOString().slice(0, 10)), [addMonths(month, -2), addMonths(month, -1), month]);
    assert.ok(s1.every((o) => o.netAmount === 2000 && o.branchId === ctx.b1.id));
    const s2 = await obligationsOf(S.s2.id, { kind: 'MONTHLY' });
    assert.equal(s2.length, 1, 'enrolled this month: only this month');
    assert.equal(s2[0].billingMonth.toISOString().slice(0, 10), month);
    // Generating again (a manual run, as a Manager or Accountant may) creates nothing new.
    const before = await prisma.feeObligation.count({ where: { schoolId: ctx.school.id } });
    const run = await accountant('/generation/run', { method: 'POST', body: {} });
    ok(run);
    assert.equal(run.body.run.status, 'succeeded');
    assert.equal(run.body.run.created, 0);
    assert.equal(await prisma.feeObligation.count({ where: { schoolId: ctx.school.id } }), before);
    ctx.structure = (await prisma.feeStructure.findFirst({ where: { schoolId: ctx.school.id } })).id;
  });

  test('a failed generation is recorded, the Owner is told, and a retry succeeds without duplicates', async () => {
    ok(await owner('/settings', { method: 'PUT', body: { values: { generationAlertAfter: 1 } } }));
    setGenerationFault(() => {
      throw new Error('simulated database outage');
    });
    const failed = await manager('/generation/run', { method: 'POST', body: {} });
    ok(failed);
    assert.equal(failed.body.run.status, 'failed');
    assert.match(failed.body.run.error, /simulated/);
    const notice = await prisma.notification.findFirst({ where: { type: 'FEE_GENERATION_FAILED', schoolId: ctx.school.id } });
    assert.ok(notice, 'the Owner is notified');
    assert.ok(await prisma.auditEvent.findFirst({ where: { schoolId: ctx.school.id, action: 'FEE_GENERATION_FAILED' } }));
    setGenerationFault(null);
    const before = await prisma.feeObligation.count({ where: { schoolId: ctx.school.id } });
    const retry = await manager('/generation/run', { method: 'POST', body: {} });
    assert.equal(retry.body.run.status, 'succeeded');
    assert.equal(await prisma.feeObligation.count({ where: { schoolId: ctx.school.id } }), before);
    const runs = await prisma.feeGenerationRun.findMany({ where: { schoolId: ctx.school.id, trigger: 'MANUAL' } });
    assert.ok(runs.some((r) => r.status === 'FAILED') && runs.some((r) => r.status === 'SUCCEEDED'));
  });

  test('a fee change applies to months not charged yet; charged months keep their amounts', async () => {
    const same = await owner(`/structures/${ctx.structure}`, { method: 'PATCH', body: { monthlyFee: 2500, effectiveMonth: month.slice(0, 7), reason: 'New fees' } });
    assert.equal(same.status, 409);
    assert.equal(same.body.code, 'MONTH_CHARGED');
    ok(await owner(`/structures/${ctx.structure}`, { method: 'PATCH', body: { monthlyFee: 2500, effectiveMonth: addMonths(month, 1).slice(0, 7), reason: 'New fees' } }));
    const s1 = await obligationsOf(S.s1.id, { kind: 'MONTHLY' });
    assert.ok(s1.every((o) => o.netAmount === 2000), 'January–June stay at the old fee');
    const list = await owner('/structures');
    assert.equal(list.body.items[0].monthlyFee, 2000);
    assert.equal(list.body.items[0].upcoming.amount, 2500);
  });

  test('individual adjustments need a reason, keep the original and respect the Manager limit', async () => {
    const noReason = await manager(`/students/${S.s1.id}/adjustments`, { method: 'POST', body: { monthlyFee: 1500, fromMonth: month.slice(0, 7) } });
    assert.equal(noReason.status, 400);
    const tooMuch = await manager(`/students/${S.s1.id}/adjustments`, { method: 'POST', body: { monthlyFee: 500, fromMonth: month.slice(0, 7), reason: 'Hardship' } });
    assert.equal(tooMuch.status, 403);
    assert.equal((await accountant(`/students/${S.s1.id}/adjustments`, { method: 'POST', body: { monthlyFee: 1500, fromMonth: month.slice(0, 7), reason: 'Hardship' } })).status, 403);
    const adjusted = await manager(`/students/${S.s1.id}/adjustments`, { method: 'POST', body: { monthlyFee: 1500, fromMonth: month.slice(0, 7), reason: 'Hardship' } });
    ok(adjusted, 201);
    assert.equal(adjusted.body.changed, 1);
    const current = (await obligationsOf(S.s1.id, { kind: 'MONTHLY' })).at(-1);
    assert.equal(current.standardAmount, 2000);
    assert.equal(current.netAmount, 1500);
    const change = await prisma.feeObligationChange.findFirst({ where: { obligationId: current.id, type: 'ADJUSTED' } });
    assert.equal(change.fromAmount, 2000);
    assert.equal(change.toAmount, 1500);
    assert.equal(change.reason, 'Hardship');
    const adj = await prisma.studentFeeAdjustment.findFirst({ where: { studentId: S.s1.id } });
    assert.equal(adj.originalAmount, 2000);
    assert.equal(adj.createdByRole, 'MANAGER');
  });

  test('a payment pays exactly the months chosen (older ones may stay unpaid) and issues a receipt', async () => {
    const [sep, oct, nov] = await obligationsOf(S.s1.id, { kind: 'MONTHLY' });
    ctx.months = { sep, oct, nov };
    const over = await accountant('/payments', { method: 'POST', body: { student: S.s1.id, amount: 2500, allocations: [{ obligation: sep.id, amount: 2500 }] } });
    assert.equal(over.status, 400);
    const mismatch = await accountant('/payments', { method: 'POST', body: { student: S.s1.id, amount: 4000, allocations: [{ obligation: sep.id, amount: 2000 }] } });
    assert.equal(mismatch.status, 400);
    const paid = await accountant('/payments', { method: 'POST', body: { student: S.s1.id, amount: 3500, allocations: [{ obligation: sep.id, amount: 2000 }, { obligation: nov.id, amount: 1500 }], requestKey: randomUUID() } });
    ok(paid, 201);
    ctx.payment1 = paid.body.payment;
    assert.match(paid.body.payment.receipt.number, /^RCP-\d{4}-\d{5}$/);
    const [a, b, c] = await obligationsOf(S.s1.id, { kind: 'MONTHLY' });
    assert.deepEqual([a.status, b.status, c.status], ['PAID', 'OPEN', 'PAID']);
    assert.equal(b.paidAmount, 0);
    const receipt = await prisma.feeReceipt.findUnique({ where: { paymentId: ctx.payment1.id } });
    assert.equal(receipt.content.payment.amount, 3500);
    assert.equal(receipt.content.lines.length, 2);
    assert.equal(receipt.content.receivedBy.name, `Accountant ${tag}`);
    const pdf = await accountant(`/receipts/${receipt.id}/pdf`);
    ok(pdf);
    assert.equal(pdf.type, 'application/pdf');
    assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
    ok(await accountant(`/receipts/${receipt.id}/printed`, { method: 'POST' }));
  });

  test('part payments follow the policy; a repeated submission records nothing twice', async () => {
    const key = randomUUID();
    const body = { student: S.s1.id, amount: 1000, allocations: [{ obligation: ctx.months.oct.id, amount: 1000 }], requestKey: key };
    const first = await accountant('/payments', { method: 'POST', body });
    ok(first, 201);
    const again = await accountant('/payments', { method: 'POST', body });
    ok(again, 200);
    assert.equal(again.body.repeated, true);
    assert.equal(again.body.payment.id, first.body.payment.id);
    // The same request key for a different payment is refused, never treated as a repeat.
    const reused = await accountant('/payments', { method: 'POST', body: { ...body, amount: 900, allocations: [{ obligation: ctx.months.oct.id, amount: 900 }] } });
    assert.equal(reused.status, 409);
    assert.equal(reused.body.code, 'IDEMPOTENCY_CONFLICT');
    ctx.partial = first.body.payment;
    assert.equal((await prisma.feeObligation.findUnique({ where: { id: ctx.months.oct.id } })).paidAmount, 1000);
    ok(await owner('/settings', { method: 'PUT', body: { values: { allowPartialPayments: false } } }));
    const refused = await accountant('/payments', { method: 'POST', body: { student: S.s1.id, amount: 500, allocations: [{ obligation: ctx.months.oct.id, amount: 500 }] } });
    assert.equal(refused.status, 400);
    assert.match(refused.body.error, /in full/);
    ok(await owner('/settings', { method: 'PUT', body: { values: { allowPartialPayments: true } } }));
  });

  test('reversal needs permission and a reason, keeps the payment and voids the receipt', async () => {
    assert.equal((await accountant(`/payments/${ctx.partial.id}/reverse`, { method: 'POST', body: { reason: 'Wrong student' } })).status, 403);
    assert.equal((await manager(`/payments/${ctx.partial.id}/reverse`, { method: 'POST', body: {} })).status, 400);
    const reversed = await manager(`/payments/${ctx.partial.id}/reverse`, { method: 'POST', body: { reason: 'Recorded twice by mistake' } });
    ok(reversed);
    assert.equal(reversed.body.payment.status, 'reversed');
    assert.equal(reversed.body.payment.receipt.void, true);
    const oct = await prisma.feeObligation.findUnique({ where: { id: ctx.months.oct.id } });
    assert.equal(oct.paidAmount, 0);
    assert.equal(oct.status, 'OPEN');
    const kept = await prisma.feePayment.findUnique({ where: { id: ctx.partial.id }, include: { allocations: true } });
    assert.equal(kept.allocations.length, 1, 'the original allocation is kept');
    assert.equal(kept.reversalCashUserId, ctx.accountantId, 'not closed yet: out of the recorder’s cash');
    assert.equal((await manager(`/payments/${ctx.partial.id}/reverse`, { method: 'POST', body: { reason: 'Again' } })).status, 409);
  });

  test('discount policies: the Owner creates them, Managers give them within limits, combination applies', async () => {
    assert.equal((await manager('/discount-policies', { method: 'POST', body: { name: 'X', category: 'discount', type: 'percentage', value: 1000, appliesTo: ['monthly'] } })).status, 403);
    const sibling = await owner('/discount-policies', { method: 'POST', body: { name: 'Sibling', category: 'discount', type: 'percentage', value: 1000, appliesTo: ['monthly'] } });
    ok(sibling, 201);
    const merit = await owner('/discount-policies', { method: 'POST', body: { name: 'Merit', category: 'discount', type: 'fixed', value: 500, appliesTo: ['monthly'] } });
    const full = await owner('/discount-policies', { method: 'POST', body: { name: 'Full scholarship', category: 'scholarship', type: 'percentage', value: 10000, appliesTo: ['monthly', 'exam'], managersAssign: false } });
    ok(full, 201);
    ok(await owner('/settings', { method: 'PUT', body: { values: { discountCombination: 'stack' } } }));
    const give = (policy) => manager('/student-discounts', { method: 'POST', body: { student: S.s2.id, policy, startMonth: month.slice(0, 7), reason: 'Eligible' } });
    ok(await give(sibling.body.policy.id), 201);
    ok(await give(merit.body.policy.id), 201);
    assert.equal((await give(full.body.policy.id)).status, 403);
    assert.equal((await give(merit.body.policy.id)).status, 409, 'already given');
    const [nov] = await obligationsOf(S.s2.id, { kind: 'MONTHLY' });
    assert.equal(nov.amount, 2000);
    assert.equal(nov.discountAmount, 700);
    assert.equal(nov.netAmount, 1300);
    const rows = await prisma.feeObligationDiscount.findMany({ where: { obligationId: nov.id } });
    assert.deepEqual(rows.map((r) => r.amount).sort(), [200, 500]);
    const account = await manager(`/students/${S.s2.id}`);
    ok(account);
    assert.equal(account.body.obligations.find((o) => o.id === nov.id).discounts.length, 2);
  });

  test('invoices: one per student, numbered when issued, no deadline, status follows payments', async () => {
    const inv = await manager('/invoices', { method: 'POST', body: { student: S.s1.id } });
    ok(inv, 201);
    ctx.invoice = inv.body.invoice;
    assert.match(ctx.invoice.number, /^INV-\d{4}-\d{4}$/);
    assert.equal(ctx.invoice.status, 'partially_paid');
    assert.equal(ctx.invoice.totals.total, 5500);
    assert.equal(ctx.invoice.totals.paid, 3500);
    assert.equal(ctx.invoice.totals.balance, 2000);
    const pdf = await manager(`/invoices/${ctx.invoice.id}/pdf`);
    assert.equal(pdf.type, 'application/pdf');
    // Paying October makes the invoice paid.
    ok(await accountant('/payments', { method: 'POST', body: { student: S.s1.id, amount: 2000, allocations: [{ obligation: ctx.months.oct.id, amount: 2000 }] } }), 201);
    assert.equal((await manager(`/invoices/${ctx.invoice.id}`)).body.invoice.status, 'paid');
    // A draft has no number until issued; cancelling needs a reason.
    const draft = await accountant('/invoices', { method: 'POST', body: { student: S.s2.id, issue: false } });
    ok(draft, 201);
    assert.equal(draft.body.invoice.number, null);
    assert.equal(draft.body.invoice.status, 'draft');
    const issued = await accountant(`/invoices/${draft.body.invoice.id}/issue`, { method: 'POST' });
    assert.equal(issued.body.invoice.status, 'issued');
    assert.equal((await accountant(`/invoices/${draft.body.invoice.id}/cancel`, { method: 'POST', body: {} })).status, 400);
    assert.equal((await accountant(`/invoices/${draft.body.invoice.id}/cancel`, { method: 'POST', body: { reason: 'Duplicate' } })).body.invoice.status, 'cancelled');
    // Bulk: every student of the section with something owed gets their own invoice.
    const bulk = await owner('/invoices/bulk', { method: 'POST', body: { section: ctx.secA.id } });
    ok(bulk, 201);
    assert.equal(bulk.body.created, 2, 's2 and s3 owe; s1 has paid everything');
    const batch = await prisma.feeInvoice.findMany({ where: { batchId: bulk.body.batchId } });
    assert.equal(new Set(batch.map((b) => b.number)).size, 2);
    const batchPdf = await owner(`/invoices/pdf?batch=${bulk.body.batchId}`);
    assert.equal(batchPdf.type, 'application/pdf');
  });

  test('examination fees are charged on assignment and cancelled for withdrawn students', async () => {
    ok(await owner('/exam-fees', { method: 'PUT', body: { rates: [{ class: ctx.class.id, examType: ctx.examType.id, amount: 1000 }] } }));
    const created = await call('/api/owner/exams/examinations', { method: 'POST', as: 'OWNER', body: { examType: ctx.examType.id, startDate: addDays(today, 10), endDate: addDays(today, 12), classes: [ctx.class.id] } });
    ok(created, 201);
    ctx.exam = created.body.examination;
    assert.equal(await prisma.feeObligation.count({ where: { examinationId: ctx.exam.id } }), 0, 'a draft charges nothing');
    ok(await call(`/api/owner/exams/examinations/${ctx.exam.id}/schedule`, { method: 'POST', as: 'OWNER' }));
    const fees = await prisma.feeObligation.findMany({ where: { examinationId: ctx.exam.id } });
    assert.equal(fees.length, 4);
    assert.ok(fees.every((f) => f.kind === 'EXAM' && f.netAmount === 1000 && f.status === 'OPEN'));
    // s3 withdraws: no fee for months after; the withdrawal month by policy ('none'); the examination fee cancelled.
    ok(await owner('/settings', { method: 'PUT', body: { values: { withdrawalBilling: 'none' } } }));
    ok(await call(`/api/manager/students/${S.s3.id}/transfer-out`, { method: 'POST', as: 'MANAGER', body: { reason: 'Family moved' } }));
    const s3 = await obligationsOf(S.s3.id);
    assert.equal(s3.find((o) => o.kind === 'EXAM').status, 'CANCELLED');
    assert.equal(s3.find((o) => o.kind === 'MONTHLY' && o.billingMonth.toISOString().slice(0, 10) === month).status, 'CANCELLED');
    assert.ok(s3.filter((o) => o.kind === 'MONTHLY' && o.billingMonth.toISOString().slice(0, 10) < month).every((o) => o.status === 'OPEN'), 'earlier months still owed');
  });

  test('examination clearance follows the policy; exceptions need permission and a reason', async () => {
    const view = await manager(`/clearance/exams/${ctx.exam.id}`);
    ok(view);
    const row = (id) => view.body.items.find((i) => i.student.id === id);
    assert.equal(row(S.s1.id).clearance, 'partially_cleared', 'monthly fees paid, examination fee not');
    assert.equal(row(S.s1.id).eligible, false);
    assert.equal(row(S.s2.id).clearance, 'not_cleared');
    assert.equal(view.body.removed.length, 1, 's3 was removed');
    assert.equal((await accountant('/clearance/exceptions', { method: 'POST', body: { student: S.s2.id, examination: ctx.exam.id, reason: 'Orphan support' } })).status, 403);
    assert.equal((await manager('/clearance/exceptions', { method: 'POST', body: { student: S.s2.id, examination: ctx.exam.id } })).status, 400);
    ok(await manager('/clearance/exceptions', { method: 'POST', body: { student: S.s2.id, examination: ctx.exam.id, reason: 'Orphan support' } }), 201);
    const s1fee = await prisma.feeObligation.findFirst({ where: { examinationId: ctx.exam.id, studentId: S.s1.id } });
    ok(await accountant('/payments', { method: 'POST', body: { student: S.s1.id, amount: 1000, allocations: [{ obligation: s1fee.id, amount: 1000 }] } }), 201);
    const after = await manager(`/clearance/exams/${ctx.exam.id}`);
    assert.equal(after.body.items.find((i) => i.student.id === S.s1.id).clearance, 'cleared');
    const s2 = after.body.items.find((i) => i.student.id === S.s2.id);
    assert.equal(s2.clearance, 'cleared');
    assert.equal(s2.byException, true);
    const list = await manager('/clearance');
    ok(list);
    assert.ok(list.body.items.some((i) => i.student.id === S.s1.id && i.clearance === 'cleared'));
  });

  test('cancelling an examination cancels unpaid examination fees and keeps payments', async () => {
    ok(await call(`/api/owner/exams/examinations/${ctx.exam.id}/cancel`, { method: 'POST', as: 'OWNER', body: { reason: 'Postponed' } }));
    const fees = await prisma.feeObligation.findMany({ where: { examinationId: ctx.exam.id } });
    assert.ok(fees.every((f) => f.status === 'CANCELLED'));
    const s1fee = fees.find((f) => f.studentId === S.s1.id);
    assert.equal(s1fee.paidAmount, 1000, 'the payment stays recorded against it');
    const payment = await prisma.feeAllocation.findFirst({ where: { obligationId: s1fee.id }, include: { payment: { include: { receipt: true } } } });
    assert.equal(payment.payment.status, 'RECORDED');
    assert.equal(payment.payment.receipt.voidedAt, null);
  });

  test('a student moving branch takes their whole account; history keeps its branch', async () => {
    const moved = await call(`/api/owner/students/${S.s1.id}/transfer-branch`, { method: 'POST', as: 'OWNER', body: { sectionId: ctx.secN.id, reason: 'Family moved north' } });
    ok(moved);
    assert.equal((await manager(`/students/${S.s1.id}`)).status, 404, 'the old branch no longer sees the student');
    const account = await manager2(`/students/${S.s1.id}`);
    ok(account);
    assert.ok(account.body.payments.length >= 3);
    assert.ok(account.body.payments.every((p) => p.branch.id === ctx.b1.id), 'payments keep the branch that received them');
    assert.ok(account.body.obligations.filter((o) => o.kind === 'monthly').every((o) => o.branch.id === ctx.b1.id));
    assert.equal(account.body.totals.balance, 0, 'nothing owed carries over twice');
    const charge = await manager2(`/students/${S.s1.id}/charges`, { method: 'POST', body: { title: 'Transport', amount: 800, reason: 'Bus service' } });
    ok(charge, 201);
    assert.equal((await prisma.feeObligation.findUnique({ where: { id: charge.body.id } })).branchId, ctx.b2.id);
    assert.equal((await accountant(`/students/${S.s1.id}`)).status, 404, 'an Accountant sees their own branch only');
  });

  test('cash closing: each person closes independently; a shortage needs an explanation; corrections keep revisions', async () => {
    const mine = await accountant('/closings/mine');
    ok(mine);
    // Recorded: 3500 + 1000 (reversed) + 2000 + 1000 = 7500; the reversed 1000 comes out of the accountant's cash.
    assert.equal(mine.body.open.recordedAmount, 7500);
    assert.equal(mine.body.open.reversedAmount, 1000);
    assert.equal(mine.body.open.expectedAmount, 6500);
    const unexplained = await accountant('/closings', { method: 'POST', body: { counted: 6000, expected: 6500 } });
    assert.equal(unexplained.status, 400);
    const closed = await accountant('/closings', { method: 'POST', body: { counted: 6000, expected: 6500, explanation: 'Change given wrongly' } });
    ok(closed, 201);
    assert.equal(closed.body.closing.difference, -500);
    assert.equal(closed.body.closing.result, 'shortage');
    assert.equal((await accountant('/closings/mine')).body.open.expectedAmount, 0);
    // The Manager closes on their own (nothing recorded: balanced); no approval of the other's closing.
    const m = await manager('/closings', { method: 'POST', body: { counted: 0 } });
    ok(m, 201);
    assert.equal(m.body.closing.result, 'balanced');
    const corrected = await accountant(`/closings/${closed.body.closing.id}/correct`, { method: 'POST', body: { counted: 6500, reason: 'Found the missing cash' } });
    ok(corrected);
    assert.equal(corrected.body.closing.difference, 0);
    assert.equal(corrected.body.closing.revisions.length, 2);
    assert.equal((await manager(`/closings/${closed.body.closing.id}/correct`, { method: 'POST', body: { counted: 1, reason: 'x' } })).status, 403);
    const history = await owner('/closings?role=ACCOUNTANT');
    ok(history);
    assert.equal(history.body.items.length, 1);
    const all = await owner('/closings');
    assert.equal(all.body.summary.closings, 2);
  });

  test('reports come from the records and export to PDF and Excel', async () => {
    const obligations = await prisma.feeObligation.findMany({ where: { schoolId: ctx.school.id, academicYearId: ctx.year.id, status: { not: 'CANCELLED' } } });
    const expected = obligations.reduce((n, o) => n + o.netAmount, 0);
    const paid = obligations.reduce((n, o) => n + o.paidAmount, 0);
    const collection = await owner('/reports/collection');
    ok(collection);
    assert.equal(collection.body.totals.expected, expected);
    assert.equal(collection.body.totals.collected, paid);
    const overview = await owner('/overview');
    assert.equal(overview.body.kpis.expected, expected);
    assert.equal(overview.body.kpis.outstanding, expected - paid);
    for (const name of ['outstanding', 'overdue', 'daily', 'history', 'closings', 'trends', 'classes', 'branches', 'discounts', 'performance', 'expected']) ok(await owner(`/reports/${name}`));
    const discounts = await owner('/reports/discounts');
    assert.ok(discounts.body.rows.some((r) => r.policy === 'Merit' && r.amount === 500));
    const pdf = await owner('/reports/collection.pdf');
    assert.equal(pdf.type, 'application/pdf');
    const sheet = await owner('/reports/sheet');
    ok(sheet);
    const monthly = obligations.filter((o) => o.kind === 'MONTHLY');
    assert.equal(sheet.body.totals.due, monthly.reduce((n, o) => n + o.netAmount, 0));
    assert.equal(sheet.body.totals.paid, monthly.reduce((n, o) => n + o.paidAmount, 0));
    assert.equal(sheet.body.rows.length, new Set(monthly.map((o) => o.studentId)).size);
    assert.ok(sheet.body.months.length > 0);
    for (const row of sheet.body.rows) for (const m of sheet.body.months) assert.ok([undefined, 'Paid', 'Unpaid', 'Overdue', 'Waived'].includes(row[`m${m}`]) || row[`m${m}`].startsWith('Owes '));
    assert.equal((await owner('/reports/sheet.pdf')).type, 'application/pdf');
    assert.equal((await owner('/reports/sheet.xlsx')).buffer.subarray(0, 2).toString(), 'PK');
    const xlsx = await owner('/reports/history.xlsx');
    assert.equal(xlsx.buffer.subarray(0, 2).toString(), 'PK');
    assert.equal((await manager('/reports/branches')).status, 403);
  });

  test('every important change is in the audit log', async () => {
    const actions = new Set((await prisma.auditEvent.findMany({ where: { schoolId: ctx.school.id }, select: { action: true } })).map((a) => a.action));
    for (const a of ['ACCOUNTANT_CREATED', 'FEE_STRUCTURE_CREATED', 'FEE_STRUCTURE_UPDATED', 'FEE_SETTINGS_CHANGED', 'FEE_GENERATION_FAILED', 'FEE_ADJUSTMENT_CREATED', 'FEE_PAYMENT_RECORDED', 'FEE_PAYMENT_REVERSED', 'FEE_DISCOUNT_POLICY_CREATED', 'FEE_DISCOUNT_ASSIGNED', 'FEE_INVOICE_ISSUED', 'FEE_INVOICE_CANCELLED', 'EXAM_FEES_CHANGED', 'FEE_CLEARANCE_EXCEPTION_GRANTED', 'CASH_CLOSING_RECORDED', 'CASH_CLOSING_CORRECTED', 'STUDENT_BRANCH_TRANSFERRED', 'FEE_CHARGE_ADDED']) {
      assert.ok(actions.has(a), `audit ${a}`);
    }
  });

  test('schools are isolated and branch roles cannot change school policies', async () => {
    assert.equal((await owner2(`/students/${S.s2.id}`)).status, 404);
    assert.equal((await owner2(`/payments/${ctx.payment1.id}`)).status, 404);
    assert.equal((await manager('/settings', { method: 'PUT', body: { values: { dueDay: 5 } } })).status, 403);
    assert.equal((await accountant('/branding', { method: 'PUT', body: { schoolName: 'X' } })).status, 403);
    assert.equal((await accountant(`/obligations/${ctx.months.oct.id}/cancel`, { method: 'POST', body: { reason: 'x' } })).status, 403);
    assert.equal((await manager2(`/payments/${ctx.payment1.id}/reverse`, { method: 'POST', body: { reason: 'Not ours' } })).status, 403, 'reversed only in the branch that received it');
  });
  test('Accountant workspace: reads of their branch work; every sensitive change and other workspaces are refused by the API', async () => {
    // Reads: school policies are visible but not editable; nothing of another branch.
    const structures = await accountant('/structures');
    ok(structures);
    assert.equal(structures.body.canEdit, false);
    const settings = await accountant('/settings');
    ok(settings);
    assert.equal(settings.body.canEdit, false);
    const policies = await accountant('/discount-policies');
    ok(policies);
    assert.equal(policies.body.canEdit, false);
    ok(await accountant('/student-discounts'));
    ok(await accountant('/overview'));
    ok(await accountant('/reports/collection'));
    const students = await accountant('/students');
    ok(students);
    const listed = JSON.stringify(students.body);
    assert.ok(listed.includes(S.s2.id), 'their branch');
    assert.ok(!listed.includes(S.s4.id), 'not another branch');
    assert.equal((await accountant(`/students/${S.s4.id}`)).status, 404);
    const closings = await accountant('/closings');
    ok(closings);
    assert.ok(closings.body.items.every((c) => !c.branch || c.branch.id === ctx.b1.id), 'closings of their branch only');

    // Changes reserved for the School Owner (or the Owner and Managers) are refused.
    const policy = await prisma.feeDiscountPolicy.findFirst({ where: { schoolId: ctx.school.id } });
    const refused = [
      ['/structures', 'POST', { class: ctx.class.id, monthlyFee: 1 }],
      [`/structures/${ctx.structure.id}`, 'PATCH', { monthlyFee: 1 }],
      ['/exam-fees', 'PUT', { rates: [] }],
      ['/settings', 'PUT', { values: { dueDay: 5 } }],
      ['/discount-policies', 'POST', { name: 'X', category: 'discount', type: 'fixed', value: 1, appliesTo: ['monthly'] }],
      [`/discount-policies/${policy.id}/deactivate`, 'POST', {}],
      ['/student-discounts', 'POST', { student: S.s2.id, policy: policy.id, startMonth: month.slice(0, 7), reason: 'x' }],
      [`/students/${S.s2.id}/charges`, 'POST', { title: 'X', amount: 100, reason: 'x' }],
      ['/accountants', 'GET', undefined],
    ];
    for (const [path, method, body] of refused) assert.equal((await accountant(path, { method, body })).status, 403, `${method} ${path}`);
    // Another person's closing (the Manager's) cannot be corrected by the Accountant.
    const managerClosing = await prisma.cashClosing.findFirst({ where: { schoolId: ctx.school.id, userRole: 'MANAGER' } });
    assert.equal((await accountant(`/closings/${managerClosing.id}/correct`, { method: 'POST', body: { counted: 1, reason: 'x' } })).status, 403);

    // No Owner or Manager workspace, whatever the URL.
    for (const path of ['/api/owner/fees/status', '/api/manager/fees/status', '/api/owner/dashboard', '/api/manager/dashboard', '/api/owner/branches']) {
      assert.equal((await call(path, { as: 'ACCOUNTANT' })).status, 403, path);
    }
    // The branch comes from the account: the Accountant's own branch and school only.
    const branch = await call('/api/accountant/branch', { as: 'ACCOUNTANT' });
    ok(branch);
    assert.equal(branch.body.branch.id, ctx.b1.id);
    assert.equal(branch.body.school.id, ctx.school.id);
  });
  test('staff Fee Management access: given by the School Owner only, the Accountant workspace of their branch, taken back at once', async () => {
    const staff = await prisma.user.create({ data: { name: `Cashier ${tag}`, email: userEmail('cashier'), role: 'STAFF', branchId: ctx.b1.id, jobTitle: 'Accountant', staffId: `TFEE${tag}-ST900`, phoneKey: `+9998${Date.now() % 1_000_000_000}`, passwordHash: await hashPassword(PASSWORD) } });
    await login('CASHIER', userEmail('cashier'));
    const cashier = api('CASHIER', 'accountant');
    // A staff member without access has no Fee Management.
    assert.equal((await cashier('/status')).status, 403);
    assert.equal((await call('/api/auth/session', { as: 'CASHIER' })).body.user.feeAccess, false);
    // Only the School Owner of their school gives access.
    assert.equal((await manager(`/staff-access/${staff.id}`, { method: 'PUT', body: { access: true } })).status, 403);
    assert.equal((await owner2(`/staff-access/${staff.id}`, { method: 'PUT', body: { access: true } })).status, 404);
    assert.equal((await owner(`/staff-access/${staff.id}`, { method: 'PUT', body: { access: 'yes' } })).status, 400);
    const list = await owner('/staff-access');
    ok(list);
    assert.ok(list.body.items.some((s) => s.id === staff.id && s.feeAccess === false));
    const granted = await owner(`/staff-access/${staff.id}`, { method: 'PUT', body: { access: true } });
    ok(granted);
    assert.equal(granted.body.staff.feeAccess, true);
    assert.ok(await prisma.auditEvent.findFirst({ where: { schoolId: ctx.school.id, action: 'FEE_ACCESS_GRANTED', targetId: staff.id } }));

    // Same sign-in: the session says so, and the Accountant workspace of their branch opens.
    const session = await call('/api/auth/session', { as: 'CASHIER' });
    assert.equal(session.body.user.role, 'STAFF');
    assert.equal(session.body.user.feeAccess, true);
    const status = await cashier('/status');
    ok(status);
    assert.equal(status.body.role, 'ACCOUNTANT');
    assert.equal(status.body.permissions.configure, false);
    assert.equal(status.body.permissions.recordPayments, true);
    assert.equal((await call('/api/accountant/branch', { as: 'CASHIER' })).body.branch.id, ctx.b1.id);
    assert.equal((await cashier(`/students/${S.s4.id}`)).status, 404, 'their branch only');
    assert.equal((await cashier('/settings', { method: 'PUT', body: { values: { dueDay: 5 } } })).status, 403);
    assert.equal((await call('/api/manager/students', { as: 'CASHIER' })).status, 403);

    // A payment recorded by them is theirs to close, as an Accountant's.
    let paid = null;
    for (const student of [S.s2, S.s3]) {
      const payable = await cashier(`/students/${student.id}/payable`);
      ok(payable);
      const item = payable.body.items[0];
      if (!item) continue;
      paid = await cashier('/payments', { method: 'POST', body: { student: student.id, amount: item.balance, allocations: [{ obligation: item.id, amount: item.balance }] } });
      ok(paid, 201);
      break;
    }
    assert.ok(paid, 'a student of the branch owed something');
    const payment = await prisma.feePayment.findFirst({ where: { recordedById: staff.id } });
    assert.equal(payment.recordedByRole, 'ACCOUNTANT');
    const mine = await cashier('/closings/mine');
    assert.equal(mine.body.open.paymentsCount, 1);
    ok(await cashier('/closings', { method: 'POST', body: { counted: mine.body.open.expectedAmount, expected: mine.body.open.expectedAmount } }), 201);

    // Taken back: refused at the next request, without signing out; unchanged again → no new event.
    ok(await owner(`/staff-access/${staff.id}`, { method: 'PUT', body: { access: false } }));
    assert.equal((await cashier('/status')).status, 403);
    ok(await owner(`/staff-access/${staff.id}`, { method: 'PUT', body: { access: false } }));
    assert.equal(await prisma.auditEvent.count({ where: { action: 'FEE_ACCESS_REVOKED', targetId: staff.id } }), 1);
    // The database keeps the access to staff members.
    await assert.rejects(prisma.user.update({ where: { id: ctx.accountantId }, data: { feeAccess: true } }));
  });

  test('a monthly fee can be charged by hand: months not charged only, the usual fee by default, Manager limits apply', async () => {
    // A student enrolled without the monthly run (no month charged yet).
    const s = await prisma.student.create({
      data: { schoolId: ctx.school.id, branchId: ctx.b1.id, studentNumber: `TFEE${tag}-s5`, firstName: 's5', lastName: 'Test', nameKey: `s5 ${lower}`, gender: 'MALE', dateOfBirth: new Date('2012-01-01T00:00:00Z'), guardianName: 'Guardian', guardianPhone: '+252 61 7654321', status: 'ENROLLED' },
    });
    await prisma.enrollment.create({ data: { schoolId: ctx.school.id, branchId: ctx.b1.id, studentId: s.id, academicYearId: ctx.year.id, sectionId: ctx.secA.id, enrolledAt: new Date() } });
    const charge = (who, body) => who(`/students/${s.id}/charges`, { method: 'POST', body });
    const past = addMonths(month, -1);
    const account = await manager(`/students/${s.id}`);
    ok(account);
    const grid = Object.fromEntries(account.body.months.map((m) => [m.month, m]));
    assert.equal(grid[past].state, 'not_charged');
    assert.equal(grid[past].usualFee, 2000);
    assert.equal(grid[addMonths(month, 1)].usualFee, 2500, 'the fee change from next month');

    assert.equal((await charge(manager, { type: 'monthly', month: 'June' })).status, 400, 'a month is required');
    assert.equal((await charge(manager, { type: 'weekly', month: past.slice(0, 7), reason: 'x' })).status, 400);
    assert.equal((await charge(accountant, { type: 'monthly', month: past.slice(0, 7), reason: 'Late enrollment' })).status, 403);
    const outside = await charge(manager, { type: 'monthly', month: addMonths(month, -3).slice(0, 7), reason: 'x' });
    assert.equal(outside.status, 409);
    assert.equal(outside.body.code, 'OUTSIDE_YEAR');

    // Empty amount: the usual monthly fee; a past month is due today at the earliest.
    const charged = await charge(manager, { type: 'monthly', month: past.slice(0, 7) });
    ok(charged, 201);
    const o = await prisma.feeObligation.findUnique({ where: { id: charged.body.id } });
    assert.equal(o.kind, 'MONTHLY');
    assert.equal(o.billingMonth.toISOString().slice(0, 10), past);
    assert.equal(o.source, 'MANUAL');
    assert.equal(o.title, (await obligationsOf(S.s1.id, { kind: 'MONTHLY', billingMonth: new Date(`${past}T00:00:00Z`) }))[0].title, 'titled like a generated fee');
    assert.equal(o.standardAmount, 2000);
    assert.equal(o.netAmount, 2000);
    assert.equal(o.status, 'OPEN');
    assert.ok(o.dueDate.toISOString().slice(0, 10) >= today);
    assert.equal(o.branchId, ctx.b1.id);
    const change = await prisma.feeObligationChange.findFirst({ where: { obligationId: o.id } });
    assert.equal(change.type, 'CHARGED');
    assert.equal(change.reason, null, 'no reason needed for a monthly fee');

    // One monthly fee per student and month.
    const again = await charge(owner, { type: 'monthly', month: past.slice(0, 7), reason: 'Again' });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'MONTH_CHARGED');

    // A different amount follows the adjustment rules: Managers only lower it, within the limit.
    assert.equal((await charge(manager, { type: 'monthly', month: month.slice(0, 7), amount: 3000, reason: 'More' })).status, 403);
    assert.equal((await charge(manager, { type: 'monthly', month: month.slice(0, 7), amount: 500, reason: 'Hardship' })).status, 403);
    const cheaper = await charge(manager, { type: 'monthly', month: month.slice(0, 7), amount: 1500, reason: 'Hardship', dueDate: addDays(today, 10) });
    ok(cheaper, 201);
    const reduced = await prisma.feeObligation.findUnique({ where: { id: cheaper.body.id } });
    assert.equal(reduced.standardAmount, 2000);
    assert.equal(reduced.netAmount, 1500);
    assert.equal(reduced.dueDate.toISOString().slice(0, 10), addDays(today, 10));
    const event = await prisma.auditEvent.findFirst({ where: { schoolId: ctx.school.id, action: 'FEE_CHARGE_ADDED', targetId: s.id }, orderBy: { occurredAt: 'desc' } });
    assert.match(event.description, /charged by hand \(usual/);
    // The Owner may charge more.
    ok(await charge(owner, { type: 'monthly', month: addMonths(month, 1).slice(0, 7), amount: 3000, reason: 'Extra classes' }), 201);

    // The monthly run then leaves the month alone (no duplicate).
    const before = await prisma.feeObligation.count({ where: { studentId: s.id } });
    ok(await manager('/generation/run', { method: 'POST', body: {} }));
    assert.equal(await prisma.feeObligation.count({ where: { studentId: s.id } }), before);
    const after = await manager(`/students/${s.id}`);
    assert.equal(after.body.months.find((m) => m.month === past).state, 'unpaid');
    assert.equal(after.body.months.find((m) => m.month === past).usualFee, null);
  });
  test('a month can be charged to a whole class: preview first, only students not charged yet, never twice, branch by branch', async () => {
    const m = addMonths(month, 2);
    const body = { class: ctx.class.id, month: m.slice(0, 7) };
    for (const key of ['s6', 's7']) {
      const st = await prisma.student.create({ data: { schoolId: ctx.school.id, branchId: ctx.b1.id, studentNumber: `TFEE${tag}-${key}`, firstName: key, lastName: 'Test', nameKey: `${key} ${lower}`, gender: 'FEMALE', dateOfBirth: new Date('2012-01-01T00:00:00Z'), guardianName: 'Guardian', guardianPhone: '+252 61 7654321', status: 'ENROLLED' } });
      await prisma.enrollment.create({ data: { schoolId: ctx.school.id, branchId: ctx.b1.id, studentId: st.id, academicYearId: ctx.year.id, sectionId: ctx.secA.id, enrolledAt: new Date() } });
    }
    assert.equal((await accountant('/monthly-charges/preview', { method: 'POST', body })).status, 403);
    assert.equal((await manager('/monthly-charges/preview', { method: 'POST', body: { ...body, month: 'May' } })).status, 400);
    const outside = await manager('/monthly-charges/preview', { method: 'POST', body: { ...body, month: addMonths(month, -3).slice(0, 7) } });
    assert.equal(outside.status, 409);
    assert.equal(outside.body.code, 'OUTSIDE_YEAR');
    // s2 already has that month (charged on its own): skipped, never twice.
    ok(await owner(`/students/${S.s2.id}/charges`, { method: 'POST', body: { type: 'monthly', month: m.slice(0, 7) } }), 201);
    const preview = await manager('/monthly-charges/preview', { method: 'POST', body });
    ok(preview);
    assert.deepEqual(preview.body.skipped.find((x) => x.id === S.s2.id)?.reason, 'charged');
    assert.ok(preview.body.students.length >= 2, JSON.stringify(preview.body));
    assert.ok(preview.body.students.every((x) => x.section === 'Grade 7A'), 'the Manager\'s branch only');
    assert.ok(!preview.body.students.some((x) => x.id === S.s1.id || x.id === S.s4.id), 'students of the other branch are not listed');
    assert.equal(preview.body.total, preview.body.students.reduce((n, x) => n + x.net, 0));
    assert.equal(await prisma.feeObligation.count({ where: { kind: 'MONTHLY', billingMonth: new Date(`${m}T00:00:00Z`), schoolId: ctx.school.id } }), 1, 'a preview changes nothing');

    // Some students only, then everyone left; then nothing is left to charge.
    const [first, ...rest] = preview.body.students;
    const one = await manager('/monthly-charges', { method: 'POST', body: { ...body, students: [first.id] } });
    ok(one, 201);
    assert.equal(one.body.charged, 1);
    const fee = await prisma.feeObligation.findFirst({ where: { studentId: first.id, kind: 'MONTHLY', billingMonth: new Date(`${m}T00:00:00Z`) } });
    assert.equal(fee.source, 'MANUAL');
    assert.equal(fee.amount, first.amount);
    assert.equal(fee.netAmount, first.net);
    assert.equal(fee.branchId, ctx.b1.id);
    const restCharged = await manager('/monthly-charges', { method: 'POST', body });
    ok(restCharged, 201);
    assert.equal(restCharged.body.charged, rest.length);
    const again = await manager('/monthly-charges', { method: 'POST', body });
    assert.equal(again.status, 409);
    assert.equal(again.body.code, 'NOTHING_TO_CHARGE');
    const event = await prisma.auditEvent.findFirst({ where: { schoolId: ctx.school.id, action: 'FEE_CHARGE_ADDED', targetType: 'class' }, orderBy: { occurredAt: 'desc' } });
    assert.ok(event.description.includes(`charged by hand (by class) to ${rest.length} student`), event.description);

    // The other branch's Manager charges their own students only.
    const north = await manager2('/monthly-charges/preview', { method: 'POST', body });
    ok(north);
    assert.ok(north.body.students.length >= 1);
    assert.ok(north.body.students.every((x) => x.section === 'Grade 7N'));
  });
  test('students of the same parent are linked by the parent phone, however it was typed', async () => {
    // s1 and s2 (Main) and s4 (North) share a parent whose number was typed three ways; s3 has another parent.
    await prisma.student.update({ where: { id: S.s1.id }, data: { guardianPhone: '617234312' } });
    await prisma.student.update({ where: { id: S.s2.id }, data: { guardianPhone: '0617234312' } });
    await prisma.student.update({ where: { id: S.s4.id }, data: { guardianPhone: '+252 61 723-4312' } });
    await prisma.student.update({ where: { id: S.s3.id }, data: { guardianPhone: '+252 61 7654321' } });
    const ids = (list) => list.map((x) => x.id).sort();

    // The School Owner sees every child; a Manager only the children in their branch.
    const account = await owner(`/students/${S.s1.id}`);
    ok(account);
    assert.deepEqual(ids(account.body.family.students), [S.s2.id, S.s4.id].sort());
    const sibling = account.body.family.students.find((x) => x.id === S.s4.id);
    assert.equal(sibling.class, 'Grade 7N');
    assert.equal(typeof sibling.balance, 'number');
    // Earlier tests move students between branches: work out who is in Main now.
    const inMain = (await prisma.student.findMany({ where: { id: { in: [S.s1.id, S.s2.id, S.s4.id] }, branchId: ctx.b1.id }, select: { id: true } })).map((s) => s.id).sort();
    assert.ok(inMain.includes(S.s2.id));
    assert.deepEqual(ids((await manager(`/students/${S.s2.id}`)).body.family.students), inMain.filter((id) => id !== S.s2.id));
    assert.ok(!account.body.family.students.some((x) => x.id === S.s3.id), 'another parent: not linked');

    // Recording a payment for one child lists the others.
    const payable = await owner(`/students/${S.s2.id}/payable`);
    ok(payable);
    assert.deepEqual(ids(payable.body.family.students), [S.s1.id, S.s4.id].sort());

    // The parent's phone typed in a search finds all their children.
    for (const typed of ['617234312', '0617234312', '+252 61 723 4312']) {
      const payers = await owner(`/payers?q=${encodeURIComponent(typed)}`);
      ok(payers);
      assert.deepEqual(ids(payers.body.items), [S.s1.id, S.s2.id, S.s4.id].sort(), typed);
    }
    const listed = await owner(`/students?q=${encodeURIComponent('061 723 4312')}`);
    ok(listed);
    assert.deepEqual(ids(listed.body.items.map((r) => r.student)), [S.s1.id, S.s2.id, S.s4.id].sort());
    assert.deepEqual(ids((await manager('/payers?q=617234312')).body.items), inMain, 'a Manager: their branch only');
  });

  test('a month can be charged by family (same parent phone) or to one student; by section too', async () => {
    const m = addMonths(month, 3).slice(0, 7);
    // s1, s2 and s4 share a parent (previous test; s1 was moved to North earlier, s4 is North); s3 has another parent.
    const family = await owner('/monthly-charges/preview', { method: 'POST', body: { by: 'family', student: S.s2.id, month: m } });
    ok(family);
    const ids = [...family.body.students, ...family.body.skipped].map((x) => x.id);
    for (const s of [S.s1, S.s2, S.s4]) assert.ok(ids.includes(s.id), `family member ${s.id}`);
    assert.ok(!ids.includes(S.s3.id), 'another parent');
    assert.equal(family.body.group.type, 'family');
    assert.ok(family.body.family.guardianPhone);
    // A Manager charges the family members of their own branch only.
    const mine = await manager('/monthly-charges/preview', { method: 'POST', body: { by: 'family', student: S.s2.id, month: m } });
    ok(mine);
    const mineIds = [...mine.body.students, ...mine.body.skipped].map((x) => x.id);
    assert.ok(mineIds.includes(S.s2.id));
    assert.ok(!mineIds.includes(S.s1.id) && !mineIds.includes(S.s4.id), 'not another branch');
    assert.equal((await manager('/monthly-charges/preview', { method: 'POST', body: { by: 'family', student: S.s4.id, month: m } })).status, 404, 'a student of another branch');
    assert.equal((await manager('/monthly-charges/preview', { method: 'POST', body: { by: 'family', month: m } })).status, 400);
    assert.equal((await manager('/monthly-charges/preview', { method: 'POST', body: { by: 'team', student: S.s1.id, month: m } })).status, 400);

    const chargedFamily = await owner('/monthly-charges', { method: 'POST', body: { by: 'family', student: S.s2.id, month: m } });
    ok(chargedFamily, 201);
    assert.equal(chargedFamily.body.charged, family.body.students.length);
    const event = await prisma.auditEvent.findFirst({ where: { schoolId: ctx.school.id, action: 'FEE_CHARGE_ADDED', targetType: 'family' }, orderBy: { occurredAt: 'desc' } });
    assert.match(event.description, /by family/);
    assert.equal((await owner('/monthly-charges', { method: 'POST', body: { by: 'family', student: S.s4.id, month: m } })).body.code, 'NOTHING_TO_CHARGE', 'never twice');

    // One student: s3, for another month.
    const m2 = addMonths(month, 4).slice(0, 7);
    const one = await manager('/monthly-charges/preview', { method: 'POST', body: { by: 'student', student: S.s3.id, month: m2 } });
    ok(one);
    assert.deepEqual([...one.body.students, ...one.body.skipped].map((x) => x.id), [S.s3.id]);
    if (one.body.students.length) ok(await manager('/monthly-charges', { method: 'POST', body: { by: 'student', student: S.s3.id, month: m2 } }), 201);

    // By section needs the section.
    assert.equal((await manager('/monthly-charges/preview', { method: 'POST', body: { by: 'section', class: ctx.class.id, month: m2 } })).status, 400);
    ok(await manager('/monthly-charges/preview', { method: 'POST', body: { by: 'section', class: ctx.class.id, section: ctx.secA.id, month: m2 } }));
  });

  test('a parent pays for several children at once: one payment and receipt per child, all or none', async () => {
    // Same parent as the test above: s1, s2 and s4. s3 has another parent.
    const first = async (id) => {
      const res = await owner(`/students/${id}/payable`);
      ok(res);
      assert.ok(res.body.items.length, 'the child has an unpaid fee');
      return res.body.items[0];
    };
    const [f2, f4, f3] = [await first(S.s2.id), await first(S.s4.id), await first(S.s3.id)];
    const entry = (student, fee, requestKey = randomUUID()) => ({ student, amount: fee.balance, allocations: [{ obligation: fee.id, amount: fee.balance }], requestKey });
    const payments = [entry(S.s2.id, f2), entry(S.s4.id, f4)];

    // All or none: a wrong amount for one child records nothing for the other.
    const bad = await owner('/family-payments', { method: 'POST', body: { payments: [payments[0], { ...entry(S.s4.id, f4), amount: f4.balance + 1 }] } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.details?.student, S.s4.id);
    assert.equal((await prisma.feeObligation.findUnique({ where: { id: f2.id } })).paidAmount, f2.paidAmount);
    // Only children of the same parent; at least two.
    assert.equal((await owner('/family-payments', { method: 'POST', body: { payments: [payments[0], entry(S.s3.id, f3)] } })).status, 400);
    assert.equal((await owner('/family-payments', { method: 'POST', body: { payments: [payments[0]] } })).status, 400);

    const paid = await owner('/family-payments', { method: 'POST', body: { payments, note: 'Paid by the mother' } });
    ok(paid, 201);
    assert.equal(paid.body.payments.length, 2);
    assert.deepEqual(paid.body.payments.map((p) => p.student.id), [S.s2.id, S.s4.id]);
    const numbers = paid.body.payments.map((p) => p.receipt.number);
    assert.equal(new Set(numbers).size, 2, 'a receipt each');
    for (const [fee, p] of [[f2, paid.body.payments[0]], [f4, paid.body.payments[1]]]) {
      assert.equal(p.amount, fee.balance);
      assert.equal(p.note, 'Paid by the mother');
      const o = await prisma.feeObligation.findUnique({ where: { id: fee.id } });
      assert.equal(o.paidAmount, fee.netAmount);
      assert.equal(o.status, 'PAID');
    }
    // Sent again (a retry): nothing recorded twice.
    const again = await owner('/family-payments', { method: 'POST', body: { payments, note: 'Paid by the mother' } });
    ok(again);
    assert.equal(again.body.repeated, true);
    assert.deepEqual(again.body.payments.map((p) => p.id), paid.body.payments.map((p) => p.id));

    // Both receipts print together; each payment can still be reversed on its own.
    const pdf = await owner(`/receipts/pdf?ids=${paid.body.payments.map((p) => p.receipt.id).join(',')}`);
    ok(pdf);
    assert.equal(pdf.type, 'application/pdf');
    assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-');
    assert.equal((await owner(`/receipts/pdf?ids=${paid.body.payments[0].receipt.id},${randomUUID()}`)).status, 404);
    ok(await owner(`/payments/${paid.body.payments[1].id}/reverse`, { method: 'POST', body: { reason: 'Test of a family payment' } }));
    assert.equal((await prisma.feeObligation.findUnique({ where: { id: f2.id } })).status, 'PAID');
    assert.equal((await prisma.feeObligation.findUnique({ where: { id: f4.id } })).paidAmount, f4.paidAmount);
  });

  test('monthly fees by class, section, family and student: the most specific applies', async () => {
    // A class of its own: Grade 9 (sections X and Y in Main). f1–f3 share a parent (number typed three
    // ways), f3 is free; f4 is in Y; f5 (Y) has their own fee; f6 (X) pays the class fee.
    const cls = await prisma.schoolClass.create({ data: { schoolId: ctx.school.id, name: 'Grade 9', nameKey: 'grade 9', sequence: 9 } });
    const secX = await prisma.section.create({ data: { schoolId: ctx.school.id, branchId: ctx.b1.id, classId: cls.id, academicYearId: ctx.year.id, name: 'X', nameKey: 'x' } });
    const secY = await prisma.section.create({ data: { schoolId: ctx.school.id, branchId: ctx.b1.id, classId: cls.id, academicYearId: ctx.year.id, name: 'Y', nameKey: 'y' } });
    const kid = async (key, section, phone) => {
      const st = await prisma.student.create({ data: { schoolId: ctx.school.id, branchId: ctx.b1.id, studentNumber: `TFEE${tag}-${key}`, firstName: key, lastName: 'Lvl', nameKey: `${key} lvl ${lower}`, gender: 'FEMALE', dateOfBirth: new Date('2011-01-01T00:00:00Z'), guardianName: `Parent of ${key}`, guardianPhone: phone, status: 'ENROLLED' } });
      await prisma.enrollment.create({ data: { schoolId: ctx.school.id, branchId: ctx.b1.id, studentId: st.id, academicYearId: ctx.year.id, sectionId: section.id, enrolledAt: new Date(`${month}T08:00:00Z`) } });
      return st;
    };
    const f1 = await kid('f1', secX, '618880001');
    const f2 = await kid('f2', secY, '0618880001');
    const f3 = await kid('f3', secY, '+252 61 888 0001');
    const f4 = await kid('f4', secY, '618880004');
    const f5 = await kid('f5', secY, '618880005');
    const f6 = await kid('f6', secX, '618880006');
    ok(await owner('/structures', { method: 'POST', body: { class: cls.id, monthlyFee: 3000 } }), 201);
    const next = addMonths(month, 1);
    const later = addMonths(month, 2);
    const ym = (m) => m.slice(0, 7);

    // Section fee: Managers of the section's branch only.
    assert.equal((await manager2('/level-fees', { method: 'POST', body: { level: 'section', section: secY.id, amount: 2200, fromMonth: ym(next) } })).status, 404);
    ok(await manager('/level-fees', { method: 'POST', body: { level: 'section', section: secY.id, amount: 2200, fromMonth: ym(next) } }), 201);
    // Family fee: one total, f3 free; it needs a reason; another branch's Manager cannot see the family.
    const family = { level: 'family', student: f2.id, mode: 'total', amount: 5000, free: [f3.id], fromMonth: ym(next) };
    assert.equal((await owner('/level-fees', { method: 'POST', body: family })).status, 400);
    assert.equal((await manager2('/level-fees', { method: 'POST', body: { ...family, reason: 'Agreed' } })).status, 404);
    assert.equal((await owner('/level-fees', { method: 'POST', body: { ...family, free: [f6.id], reason: 'Agreed' } })).status, 400);
    const fam = await owner('/level-fees', { method: 'POST', body: { ...family, reason: 'Agreed with the parent' } });
    ok(fam, 201);
    // Student fee: the existing individual adjustment.
    ok(await owner(`/students/${f5.id}/adjustments`, { method: 'POST', body: { monthlyFee: 1000, fromMonth: ym(next), reason: 'Staff child' } }), 201);

    // The form finds the whole family from any child; the list shows every level.
    const form = await owner(`/level-fees/family?student=${f1.id}`);
    ok(form);
    assert.deepEqual(form.body.members.map((m) => m.id).sort(), [f1.id, f2.id, f3.id].sort());
    assert.equal(form.body.current.id, fam.body.id);
    const list = await manager('/level-fees');
    ok(list);
    assert.ok(list.body.sections.some((x) => x.section.id === secY.id && x.amount === 2200 && x.classFee === 3000));
    assert.ok(list.body.families.some((x) => x.id === fam.body.id && x.mode === 'total' && x.members.length === 3));
    assert.ok(list.body.students.some((x) => x.student.id === f5.id && x.amount === 1000 && x.wouldPay === 2200 && x.wouldPayLevel === 'section'));

    // Next month: each student's fee and where it comes from.
    const preview = await owner('/monthly-charges/preview', { method: 'POST', body: { class: cls.id, month: ym(next) } });
    ok(preview);
    const fee = Object.fromEntries(preview.body.students.map((x) => [x.id, [x.amount, x.level]]));
    assert.deepEqual(fee[f1.id], [2500, 'family']);
    assert.deepEqual(fee[f2.id], [2500, 'family']);
    assert.deepEqual(fee[f3.id], [0, 'family'], 'free: charged 0');
    assert.deepEqual(fee[f4.id], [2200, 'section']);
    assert.deepEqual(fee[f5.id], [1000, 'student']);
    assert.deepEqual(fee[f6.id], [3000, 'class']);

    // Charged: the fee keeps its level; the family pays exactly its total.
    ok(await owner('/monthly-charges', { method: 'POST', body: { class: cls.id, month: ym(next) } }), 201);
    const charged = await prisma.feeObligation.findMany({ where: { kind: 'MONTHLY', billingMonth: new Date(`${next}T00:00:00Z`), studentId: { in: [f1.id, f2.id, f3.id, f4.id, f5.id, f6.id] } } });
    const of = (st) => charged.find((o) => o.studentId === st.id);
    assert.equal(of(f1).feeLevel, 'FAMILY');
    assert.equal(of(f1).levelFeeId, fam.body.id);
    assert.equal(of(f1).standardAmount, 3000);
    assert.equal([f1, f2, f3].reduce((n, st) => n + of(st).amount, 0), 5000);
    assert.equal(of(f3).status, 'PAID');
    assert.equal(of(f5).feeLevel, 'STUDENT');
    assert.equal(of(f6).feeLevel, 'CLASS');

    // A child who joins the family once the month is charged pays what is left of the total (nothing).
    const f7 = await kid('f7', secX, '61 888 0001');
    const joined = await owner('/monthly-charges/preview', { method: 'POST', body: { class: cls.id, section: secX.id, month: ym(next) } });
    assert.deepEqual(joined.body.students.map((x) => [x.id, x.amount, x.level]), [[f7.id, 0, 'family']]);

    // The account shows the levels month by month.
    const account = await owner(`/students/${f1.id}`);
    ok(account);
    assert.equal(account.body.monthlyFee.level, 'class');
    assert.equal(account.body.months.find((m) => m.month === next).level, 'family');
    assert.equal(account.body.obligations.find((o) => o.month === next).level, 'family');

    // A new family fee takes over from its month: the earlier one stops the month before.
    ok(await owner('/level-fees', { method: 'POST', body: { level: 'family', student: f1.id, mode: 'each', amount: 1800, free: [f3.id], fromMonth: ym(later), reason: 'Same fee for each child' } }), 201);
    assert.equal((await prisma.feeLevelFee.findUnique({ where: { id: fam.body.id } })).toMonth.toISOString().slice(0, 10), next);
    // Ending the section fee: Y goes back to the class fee.
    const sectionFee = list.body.sections.find((x) => x.section.id === secY.id);
    assert.equal((await manager(`/level-fees/${sectionFee.id}/end`, { method: 'POST', body: {} })).status, 400);
    ok(await manager(`/level-fees/${sectionFee.id}/end`, { method: 'POST', body: { reason: 'Back to the class fee' } }));
    const each = await owner('/monthly-charges/preview', { method: 'POST', body: { class: cls.id, month: ym(later) } });
    const feeLater = Object.fromEntries(each.body.students.map((x) => [x.id, [x.amount, x.level]]));
    assert.deepEqual([feeLater[f1.id], feeLater[f2.id], feeLater[f3.id], feeLater[f7.id]], [[1800, 'family'], [1800, 'family'], [0, 'family'], [1800, 'family']]);
    assert.deepEqual(feeLater[f4.id], [3000, 'class']);
    assert.ok(await prisma.auditEvent.findFirst({ where: { schoolId: ctx.school.id, action: 'FEE_LEVEL_FEE_ENDED' } }));
  });
});
