import { Prisma } from '@prisma/client';
import { conflict, notFound } from '../../common/httpError.js';
import { fromDbStatus, pageWindow, SCHOOL_STATUSES, statusSummary, toDbStatus } from '../../common/listQuery.js';
import { isUuid } from '../../common/validate.js';
import { getPrisma } from '../../config/prisma.js';
import { AUDIT_ACTIONS } from '../audit-logs/auditActions.js';
import { recordAuditEvent } from '../audit-logs/auditService.js';
import { dispatch, enqueue, OUTBOX } from '../notifications/outbox.js';
import { codePrefix } from './schoolInput.js';
import { notifySuperAdmins } from '../notifications/platformAlerts.js';

const schoolSelect = {
  id: true,
  code: true,
  name: true,
  location: true,
  status: true,
  registeredAt: true,
  description: true,
  phone: true,
  email: true,
  address: true,
  website: true,
  suspensionReason: true,
  suspendedAt: true,
  studentAttendanceEnabled: true,
  examinationsEnabled: true,
  feesEnabled: true,
  owner: { select: { id: true, name: true } },
};

/** The school shape the web app uses. City is stored as `location`. */
export const toSchool = (school) => ({
  id: school.id,
  code: school.code,
  name: school.name,
  ownerName: school.owner?.name ?? null,
  ownerId: school.owner?.id ?? null,
  location: school.location,
  status: fromDbStatus(school.status),
  registeredAt: school.registeredAt.toISOString(),
  description: school.description ?? '',
  phone: school.phone ?? '',
  email: school.email ?? '',
  address: school.address ?? '',
  website: school.website ?? '',
  suspensionReason: school.suspensionReason ?? null,
  suspendedAt: school.suspendedAt?.toISOString() ?? null,
  // Features the Super Admin turns on per school (off by default).
  features: { studentAttendance: school.studentAttendanceEnabled === true, examinations: school.examinationsEnabled === true, fees: school.feesEnabled === true },
});

/** Search (name, code, owner, location), status, location, registration-date and no-owner filters, newest first. */
export async function listSchools({ q, status, location, registeredSince, withoutOwner = false, page, pageSize }) {
  const prisma = getPrisma();
  const contains = (value) => ({ contains: value, mode: 'insensitive' });
  const where = {
    ...(q && { OR: [{ name: contains(q) }, { code: contains(q) }, { location: contains(q) }, { owner: { name: contains(q) } }] }),
    ...(status && { status: toDbStatus(status) }),
    ...(location && { location }),
    ...(registeredSince && { registeredAt: { gte: registeredSince } }),
    ...(withoutOwner && { ownerId: null }),
  };

  const [total, groups, locations] = await Promise.all([
    prisma.school.count({ where }),
    prisma.school.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.school.findMany({ distinct: ['location'], select: { location: true }, orderBy: { location: 'asc' } }),
  ]);
  const { skip, take, meta } = pageWindow(total, page, pageSize);
  const rows = await prisma.school.findMany({ where, select: schoolSelect, orderBy: [{ registeredAt: 'desc' }, { id: 'asc' }], skip, take });

  return {
    items: rows.map(toSchool),
    ...meta,
    summary: statusSummary(groups, SCHOOL_STATUSES),
    locations: locations.map((l) => l.location),
  };
}

export async function getSchool(id) {
  return toSchool(await findOrFail(getPrisma(), id));
}

/*
 * School Management (approved rules): Super Admins register schools (they start ACTIVE), edit
 * them (never the code), suspend them with a reason and reactivate them. There is no approval,
 * rejection or deletion. Each change and its audit event are written in one transaction, so an
 * audit event exists only when the change succeeded.
 */

const actorOf = (user) => ({ id: user.id, name: user.name, role: user.role });
const auditTarget = (school) => ({ type: 'school', id: school.id, name: school.name });

// API field names → database columns (City is stored as `location`).
const toColumns = ({ city, ...rest }) => ({ ...rest, ...(city !== undefined && { location: city }) });
const currentValue = (school, field) => (field === 'city' ? school.location : (school[field] ?? null));

const isUniqueViolation = (error) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

async function findOrFail(client, id) {
  const school = isUuid(id) ? await client.school.findUnique({ where: { id }, select: schoolSelect }) : null;
  if (!school) throw notFound('School not found.');
  return school;
}

/** The next free code for a name's prefix, e.g. "Jamhuriya Academy" → JHA-001 (or JHA-002…). */
export async function suggestCode(name) {
  const prefix = codePrefix(name);
  const rows = await getPrisma().school.findMany({ where: { code: { startsWith: `${prefix}-` } }, select: { code: true } });
  const numbers = rows.map((r) => /^[A-Z]+-(\d+)$/.exec(r.code)?.[1]).filter(Boolean).map(Number);
  return `${prefix}-${String(Math.max(0, ...numbers) + 1).padStart(3, '0')}`;
}

/** Registers a school; it starts ACTIVE. A code already in use → 409 CODE_TAKEN. */
export async function registerSchool(values, user, req) {
  try {
    const school = await getPrisma().$transaction(async (tx) => {
      const created = await tx.school.create({ data: { ...toColumns(values), status: 'ACTIVE' }, select: schoolSelect });
      await recordAuditEvent({
        client: tx,
        action: AUDIT_ACTIONS.SCHOOL_CREATED,
        actor: actorOf(user),
        target: auditTarget(created),
        schoolId: created.id,
        description: `School registered with code ${created.code} in ${created.location}.`,
        change: { field: 'Status', from: null, to: 'Active' },
        req,
      });
      return created;
    });
    // The other Super Admins are told (after the school exists; an alert never blocks it).
    await notifySuperAdmins('SCHOOL_REGISTERED', { schoolName: school.name, schoolCode: school.code, by: user.name }, { dedupeKey: `school-registered:${school.id}`, exceptUserId: user.id });
    return toSchool(school);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw conflict('CODE_TAKEN', 'This School Code is already in use. Choose another code.', { code: 'This School Code is already in use.' });
    }
    throw error;
  }
}

/** Updates editable fields (never the code). Unchanged values are ignored; no change → no audit event. */
export async function updateSchool(id, values, user, req) {
  const school = await getPrisma().$transaction(async (tx) => {
    const current = await findOrFail(tx, id);
    const changed = Object.keys(values).filter((field) => currentValue(current, field) !== values[field]);
    if (!changed.length) return current;
    const updated = await tx.school.update({ where: { id: current.id }, data: toColumns(values), select: schoolSelect });
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.SCHOOL_UPDATED,
      actor: actorOf(user),
      target: auditTarget(updated),
      schoolId: updated.id,
      // Field names only: the values themselves stay in the school record.
      description: `School details updated: ${changed.join(', ')}.`,
      req,
    });
    return updated;
  });
  return toSchool(school);
}

const FEATURES = {
  studentAttendance: { column: 'studentAttendanceEnabled', label: 'Student Attendance' },
  examinations: { column: 'examinationsEnabled', label: 'Examinations' },
  fees: { column: 'feesEnabled', label: 'Fee Management' },
};

/**
 * Turns features on or off for a school (Super Admin): { studentAttendance?, examinations? }. Each
 * change records one audit event; unchanged → none. Allowed whatever the school's status. Turning a
 * feature off hides it from the school; nothing recorded is deleted.
 */
export async function updateSchoolFeatures(id, values, user, req) {
  const school = await getPrisma().$transaction(async (tx) => {
    const current = await findOrFail(tx, id);
    const changed = Object.keys(FEATURES).filter((k) => values[k] !== undefined && current[FEATURES[k].column] !== values[k]);
    if (!changed.length) return current;
    const updated = await tx.school.update({ where: { id: current.id }, data: Object.fromEntries(changed.map((k) => [FEATURES[k].column, values[k]])), select: schoolSelect });
    for (const k of changed) {
      const { label, column } = FEATURES[k];
      await recordAuditEvent({
        client: tx,
        action: AUDIT_ACTIONS.SCHOOL_FEATURES_UPDATED,
        actor: actorOf(user),
        target: auditTarget(updated),
        schoolId: updated.id,
        description: `${label} turned ${values[k] ? 'on' : 'off'} for the school.`,
        change: { field: label, from: current[column] ? 'On' : 'Off', to: values[k] ? 'On' : 'Off' },
        req,
      });
    }
    return updated;
  });
  return toSchool(school);
}

/** ACTIVE → SUSPENDED with a reason. Already suspended → 409 INVALID_STATUS. */
export async function suspendSchool(id, reason, user, req) {
  const outbox = [];
  const school = await getPrisma().$transaction(async (tx) => {
    const current = await findOrFail(tx, id);
    const now = new Date();
    // Conditional update: two simultaneous requests cannot both suspend.
    const { count } = await tx.school.updateMany({
      where: { id: current.id, status: 'ACTIVE' },
      data: { status: 'SUSPENDED', suspensionReason: reason, suspendedAt: now },
    });
    if (count === 0) throw conflict('INVALID_STATUS', 'Only an active school can be suspended. This school is already suspended.');
    // The exact interval, for attendance (absences are not counted while suspended).
    const period = await tx.suspensionPeriod.create({ data: { schoolId: current.id, startedAt: now, reason, startedById: user.id } });
    // The Owner (with the reason) and every Manager and staff member of the school (without it) are told (N11).
    await enqueue(tx, OUTBOX.SCHOOL_STATUS, { schoolId: current.id, status: 'SUSPENDED', periodId: period.id }, `school-status:${period.id}:SUSPENDED`, outbox);
    const updated = await findOrFail(tx, current.id);
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.SCHOOL_SUSPENDED,
      actor: actorOf(user),
      target: auditTarget(updated),
      schoolId: updated.id,
      description: `School suspended. Reason: ${reason}`,
      change: { field: 'Status', from: 'Active', to: 'Suspended' },
      req,
    });
    return updated;
  });
  await dispatch(outbox);
  return toSchool(school);
}

/** SUSPENDED → ACTIVE. Already active → 409 INVALID_STATUS. */
export async function reactivateSchool(id, user, req) {
  const outbox = [];
  const school = await getPrisma().$transaction(async (tx) => {
    const current = await findOrFail(tx, id);
    const { count } = await tx.school.updateMany({
      where: { id: current.id, status: 'SUSPENDED' },
      data: { status: 'ACTIVE', suspensionReason: null, suspendedAt: null },
    });
    if (count === 0) throw conflict('INVALID_STATUS', 'Only a suspended school can be reactivated. This school is already active.');
    const open = await tx.suspensionPeriod.findFirst({ where: { schoolId: current.id, endedAt: null }, select: { id: true } });
    await tx.suspensionPeriod.updateMany({ where: { schoolId: current.id, endedAt: null }, data: { endedAt: new Date(), endedById: user.id } });
    const periodKey = open?.id ?? `${current.id}:${Date.now()}`;
    await enqueue(tx, OUTBOX.SCHOOL_STATUS, { schoolId: current.id, status: 'ACTIVE', periodId: periodKey }, `school-status:${periodKey}:ACTIVE`, outbox);
    const updated = await findOrFail(tx, current.id);
    await recordAuditEvent({
      client: tx,
      action: AUDIT_ACTIONS.SCHOOL_REACTIVATED,
      actor: actorOf(user),
      target: auditTarget(updated),
      schoolId: updated.id,
      description: 'School reactivated.',
      change: { field: 'Status', from: 'Suspended', to: 'Active' },
      req,
    });
    return updated;
  });
  await dispatch(outbox);
  return toSchool(school);
}
