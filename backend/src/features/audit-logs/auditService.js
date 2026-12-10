import { getPrisma } from '../../config/prisma.js';

/** The AuditEvent row of an event (recordAuditEvent's arguments, without the client). */
export const auditEventData = ({ action, result = 'SUCCESS', actor, target, schoolId, description, change, req }) => ({
  action,
  result,
  actorId: actor?.id ?? null,
  actorName: actor?.name ?? null,
  actorRole: actor?.role ?? null,
  targetType: target.type,
  targetId: target.id ?? null,
  targetName: target.name ?? null,
  schoolId: schoolId ?? null,
  description,
  change: change ?? undefined,
  ipAddress: req ? clientIp(req) : null,
  userAgent: req?.get('user-agent')?.slice(0, 300) ?? null,
});

/**
 * Records an audit event. Never pass passwords, tokens, cookies or request bodies.
 * `actor` is the user who acted ({ id, name, role }) or null when unknown (e.g. a failed sign-in
 * for an email that has no account — the typed email is deliberately not stored).
 */
export async function recordAuditEvent({ client = getPrisma(), ...event }) {
  return client.auditEvent.create({ data: auditEventData(event) });
}

/** Several events at once (e.g. a bulk registration: one per student), in one insert. */
export async function recordAuditEvents(client, events) {
  if (events.length) await client.auditEvent.createMany({ data: events.map(auditEventData) });
}

/** The caller's network address (the socket address; no proxy headers are trusted yet). */
export const clientIp = (req) => (req.ip ?? req.socket?.remoteAddress ?? '').replace(/^::ffff:/, '') || null;
