import { apiRequest } from '../../../lib/api.js';

/*
 * A branch's staff schedule. Manager (branchId null): their own branch, decided by the server
 * (/api/manager/schedule…). School Owner: any branch of their school (/api/owner/branches/:id/schedule…),
 * same rules. Changes resolve to the schedule page data, or throw ApiError: 400 VALIDATION_ERROR
 * (details per field, `shifts.<i>.<field>` for a shift), 404 NOT_FOUND, 409 BRANCH_NOT_OPERATING.
 */
const base = (branchId) => (branchId ? `/owner/branches/${encodeURIComponent(branchId)}/schedule` : '/manager/schedule');

/** { timeZone, today, earliestEffectiveDate, latestEffectiveDate, current, scheduled, canChange, notOperatingReasons } */
export const loadSchedule = (branchId = null) => apiRequest(base(branchId));

/** { timeZone, items: [{ …version, state, effectiveUntil }] }, newest effective date first. */
export const loadVersions = (branchId = null) => apiRequest(`${base(branchId)}/versions`);

/** change: { effectiveFrom: 'YYYY-MM-DD', checkOutEnabled, shifts: [{ name, days, start, end, graceMinutes, absenceCutoffMinutes }] } */
export const saveSchedule = (change, branchId = null) => apiRequest(base(branchId), { method: 'POST', body: change });

export const cancelScheduledSchedule = (branchId = null) => apiRequest(`${base(branchId)}/scheduled`, { method: 'DELETE' });
