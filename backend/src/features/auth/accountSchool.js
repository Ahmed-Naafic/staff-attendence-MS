import { getPrisma } from '../../config/prisma.js';

/**
 * The school of an account, from the account itself (never from the request): an Owner's school
 * (School.ownerId), or the school of a Manager's, Staff member's or Accountant's branch. Null for the
 * Super Admin (platform scope) and for accounts without a school.
 */
export async function schoolIdOf(user) {
  if (user?.role === 'OWNER') return (await getPrisma().school.findUnique({ where: { ownerId: user.id }, select: { id: true } }))?.id ?? null;
  if (user?.role === 'MANAGER' || user?.role === 'STAFF' || user?.role === 'ACCOUNTANT') {
    const row = await getPrisma().user.findUnique({ where: { id: user.id }, select: { branch: { select: { schoolId: true } } } });
    return row?.branch?.schoolId ?? null;
  }
  return null;
}
