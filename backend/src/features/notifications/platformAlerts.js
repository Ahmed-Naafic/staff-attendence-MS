import { getPrisma } from '../../config/prisma.js';
import { createNotifications } from './notify.js';

/*
 * Platform alerts for Super Admins (category PLATFORM, mandatory): school registrations, backup and
 * restore failures, and security events. Only platform-level events: a Super Admin never receives a
 * school's attendance, fees, examinations or student notifications. They reach the notification
 * centre and, through the existing queue, web push (generic text only, N21).
 *
 * Never throws: an alert never blocks or undoes the event it reports (it is sent after it happened).
 */

/**
 * Notifies every active Super Admin (except `exceptUserId`, e.g. the one who did it).
 * dedupeKey: unique per event; the same event processed twice notifies nobody twice.
 */
export async function notifySuperAdmins(type, params, { dedupeKey, exceptUserId = null } = {}) {
  try {
    const prisma = getPrisma();
    const admins = await prisma.user.findMany({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE', ...(exceptUserId && { NOT: { id: exceptUserId } }) }, select: { id: true } });
    if (!admins.length) return [];
    return await createNotifications(admins.map((a) => ({ type, recipientId: a.id, params, dedupeKey: `${dedupeKey}:${a.id}` })));
  } catch (error) {
    console.error(`[notifications] platform alert ${type} failed:`, error.message);
    return [];
  }
}
