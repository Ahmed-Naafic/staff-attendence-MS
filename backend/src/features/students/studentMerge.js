import { conflict } from '../../common/httpError.js';
import { guardianPhoneKey } from './guardianPhone.js';

/*
 * Merging a duplicate registration into the kept one (docs/business-rules.md → Students → Possible
 * duplicates → Merge). Only for the same child registered twice: the same name in the same class
 * (checked by keepDuplicate) and the same parent phone (checked here). Nothing about money is deleted:
 *
 * - Payments (with their receipts) and invoices move to the kept registration as they are.
 * - Fees: a month (or examination) charged to only one copy moves. Charged to both: the paid one is
 *   kept and the unpaid one is dropped (its invoice lines point to the kept fee). Paid on both copies
 *   is a real double payment and is refused (409 DOUBLE_PAYMENT): reverse one payment first.
 * - Attendance, excuses and examination records move; where the kept registration already has a
 *   record for the same session, mark sheet, result or sitting, the kept one stays and the copy's goes.
 * - Discounts and fee adjustments a moved fee was calculated with move too, ended (they did their job;
 *   the kept registration's own ones apply from now on). The others go with the copy.
 * Runs inside keepDuplicate's transaction (branches and fee accounts locked). → counts for the audit.
 */

const MERGE_NOTE = 'Merged duplicate registration';
const day = (d) => d?.toISOString().slice(0, 10);

/** Refuses a merge unless every copy has the kept registration's parent phone (409 NOT_SAME_CHILD). */
export function assertSameParent(kept, others) {
  const key = guardianPhoneKey(kept.guardianPhone);
  const different = others.filter((o) => !key || guardianPhoneKey(o.guardianPhone) !== key).map((o) => o.studentNumber);
  if (different.length) {
    throw conflict('NOT_SAME_CHILD', `Only the same child is merged: the same name, class and parent phone. Not the same parent phone as ${kept.studentNumber}: ${different.join(', ')}.`, {
      studentNumbers: different,
    });
  }
}

const isPaid = (o) => o.paidAmount > 0 || o._count.allocations > 0;
const feeKey = (o) => (o.kind === 'MONTHLY' && o.billingMonth ? `M:${day(o.billingMonth)}` : o.kind === 'EXAM' && o.examinationId ? `E:${o.examinationId}` : null);

async function dropObligation(tx, obligation, survivorId) {
  if (survivorId)
    await tx.feeInvoiceLine.updateMany({
      where: { obligationId: obligation.id },
      data: { obligationId: survivorId },
    });
  await tx.feeObligationDiscount.deleteMany({
    where: { obligationId: obligation.id },
  });
  await tx.feeObligationChange.deleteMany({
    where: { obligationId: obligation.id },
  });
  await tx.feeObligation.delete({ where: { id: obligation.id } });
}

/** Moves everything of `other` onto `kept` (see above). `keptEnrollments`: year id → the kept enrollment. */
export async function mergeStudent(tx, kept, other, keptEnrollments, now = new Date()) {
  const count = {
    payments: 0,
    invoices: 0,
    feesMoved: 0,
    feesDropped: 0,
    attendance: 0,
    examinations: 0,
  };
  const select = {
    id: true,
    kind: true,
    billingMonth: true,
    examinationId: true,
    paidAmount: true,
    academicYearId: true,
    title: true,
    _count: { select: { allocations: true } },
  };
  const [mine, theirs] = await Promise.all([tx.feeObligation.findMany({ where: { studentId: kept.id }, select }), tx.feeObligation.findMany({ where: { studentId: other.id }, select })]);
  const keptByKey = new Map(mine.filter(feeKey).map((o) => [feeKey(o), o]));
  const doubles = theirs.filter((o) => keptByKey.has(feeKey(o)) && isPaid(o) && isPaid(keptByKey.get(feeKey(o))));
  if (doubles.length) {
    throw conflict('DOUBLE_PAYMENT', `Both registrations paid the same fee: ${doubles.map((o) => o.title).join(', ')}. Reverse one of the payments first (the money is refunded), then merge.`, {
      fees: doubles.map((o) => o.title),
    });
  }

  // Fees.
  const moved = [];
  for (const o of theirs) {
    const twin = keptByKey.get(feeKey(o));
    if (twin && !isPaid(o)) {
      await dropObligation(tx, o, twin.id);
      count.feesDropped += 1;
      continue;
    }
    if (twin) {
      // The copy paid this month; the kept registration's unpaid charge goes, the paid one stays.
      await dropObligation(tx, twin, o.id);
      count.feesDropped += 1;
    }
    await tx.feeObligation.update({
      where: { id: o.id },
      data: {
        studentId: kept.id,
        enrollmentId: keptEnrollments.get(o.academicYearId)?.id ?? null,
      },
    });
    moved.push(o.id);
    count.feesMoved += 1;
  }
  // Discounts and adjustments the moved fees were calculated with: moved and ended.
  if (moved.length) {
    const used = await tx.feeObligation.findMany({
      where: { id: { in: moved } },
      select: {
        adjustmentId: true,
        discounts: { select: { studentDiscountId: true } },
      },
    });
    const adjustments = [...new Set(used.map((u) => u.adjustmentId).filter(Boolean))];
    const discounts = [...new Set(used.flatMap((u) => u.discounts.map((d) => d.studentDiscountId)).filter(Boolean))];
    if (adjustments.length) {
      await tx.studentFeeAdjustment.updateMany({
        where: { id: { in: adjustments } },
        data: { studentId: kept.id },
      });
      await tx.studentFeeAdjustment.updateMany({
        where: { id: { in: adjustments }, endedAt: null },
        data: { endedAt: now, endedByName: MERGE_NOTE, endReason: MERGE_NOTE },
      });
    }
    if (discounts.length) {
      await tx.studentDiscount.updateMany({
        where: { id: { in: discounts } },
        data: { studentId: kept.id },
      });
      await tx.studentDiscount.updateMany({
        where: { id: { in: discounts }, revokedAt: null },
        data: {
          revokedAt: now,
          revokedByName: MERGE_NOTE,
          revokeReason: MERGE_NOTE,
        },
      });
    }
  }
  count.payments = (
    await tx.feePayment.updateMany({
      where: { studentId: other.id },
      data: { studentId: kept.id },
    })
  ).count;
  count.invoices = (
    await tx.feeInvoice.updateMany({
      where: { studentId: other.id },
      data: { studentId: kept.id },
    })
  ).count;

  // Attendance: a session the kept registration already has keeps its own mark.
  const entries = await tx.studentAttendanceEntry.findMany({
    where: { studentId: other.id },
    select: {
      id: true,
      sessionId: true,
      enrollment: { select: { academicYearId: true } },
    },
  });
  const keptSessions = new Set(
    (
      await tx.studentAttendanceEntry.findMany({
        where: { studentId: kept.id },
        select: { sessionId: true },
      })
    ).map((e) => e.sessionId),
  );
  for (const e of entries) {
    const target = keptEnrollments.get(e.enrollment.academicYearId);
    if (keptSessions.has(e.sessionId) || !target) {
      await tx.studentAttendanceChange.deleteMany({ where: { entryId: e.id } });
      await tx.studentAttendanceEntry.delete({ where: { id: e.id } });
    } else {
      await tx.studentAttendanceEntry.update({
        where: { id: e.id },
        data: { studentId: kept.id, enrollmentId: target.id },
      });
      count.attendance += 1;
    }
  }
  await tx.studentAttendanceChange.updateMany({
    where: { studentId: other.id },
    data: { studentId: kept.id },
  });
  count.attendance += (
    await tx.studentExcuse.updateMany({
      where: { studentId: other.id },
      data: { studentId: kept.id },
    })
  ).count;

  // Examination records: the kept registration's own record wins where both have one.
  const [marks, keptMarks, results, keptResults, seats, keptSeats] = await Promise.all([
    tx.examMark.findMany({
      where: { studentId: other.id },
      select: { id: true, sheetId: true },
    }),
    tx.examMark.findMany({
      where: { studentId: kept.id },
      select: { sheetId: true },
    }),
    tx.examResult.findMany({
      where: { studentId: other.id },
      select: { id: true, resultSetId: true, revision: true },
    }),
    tx.examResult.findMany({
      where: { studentId: kept.id },
      select: { resultSetId: true, revision: true },
    }),
    tx.examSeat.findMany({
      where: { studentId: other.id },
      select: { id: true, sittingId: true, sessionId: true },
    }),
    tx.examSeat.findMany({
      where: { studentId: kept.id },
      select: { sittingId: true, sessionId: true },
    }),
  ]);
  const sheets = new Set(keptMarks.map((m) => m.sheetId));
  for (const m of marks) {
    if (sheets.has(m.sheetId)) {
      await tx.examMark.delete({ where: { id: m.id } });
    } else {
      await tx.examMark.update({
        where: { id: m.id },
        data: { studentId: kept.id },
      });
      count.examinations += 1;
    }
  }
  const resultKeys = new Set(keptResults.map((r) => `${r.resultSetId}|${r.revision}`));
  for (const r of results) {
    if (resultKeys.has(`${r.resultSetId}|${r.revision}`)) {
      await tx.examResult.delete({ where: { id: r.id } });
    } else {
      await tx.examResult.update({
        where: { id: r.id },
        data: { studentId: kept.id },
      });
      count.examinations += 1;
    }
  }
  const sittings = new Set(keptSeats.map((s) => s.sittingId).filter(Boolean));
  const sessions = new Set(keptSeats.map((s) => s.sessionId).filter(Boolean));
  for (const s of seats) {
    if (sittings.has(s.sittingId) || sessions.has(s.sessionId)) {
      await tx.examSeat.delete({ where: { id: s.id } });
    } else {
      await tx.examSeat.update({
        where: { id: s.id },
        data: { studentId: kept.id },
      });
      count.examinations += 1;
    }
  }
  return count;
}
