import { Button, Card, Input, Select } from '../../../components/ui';
import { MAX_DAYS, RANGE_PRESETS, YEAR_PRESET } from '../utils/reportRules.js';

import { t } from '../../../i18n/index.js';
const YEAR_LABEL = { current: ' (current)', closed: ' (closed)', planned: ' (planned)' };

const statusLabel = (status) => (status === 'suspended' ? ' (suspended)' : '');

/**
 * Report filters, applied by the API: dates (presets from the server's today, or custom dates —
 * inclusive, at most 62 days), branch (Owner), staff (search, then choose), shift (Manager; Owner only
 * with one branch: D16), academic year (dates then stay inside it). The page states the time zone used.
 */
export function ReportFilterBar({ role, view, update, reset, filtered, today, options, rangeErrors, staffQuery, onStaffQuery, years = [], year = null }) {
  const owner = role === 'OWNER';
  const branches = options?.branches ?? [];
  const staff = options?.staff ?? [];
  const shifts = options?.shifts ?? [];
  // Keep the chosen staff member or shift selectable even when the current search does not list them.
  const staffChoices = view.staff && !staff.some((s) => s.id === view.staff) ? [{ id: view.staff, name: 'Selected staff member', staffId: '' }, ...staff] : staff;
  const shiftChoices = view.shift && !shifts.some((s) => s.key === view.shift) ? [{ key: view.shift, name: 'Selected shift', start: '', end: '' }, ...shifts] : shifts;
  const showShift = !owner || Boolean(view.branch);
  const presets = view.year ? [YEAR_PRESET, ...RANGE_PRESETS] : RANGE_PRESETS;
  // Custom dates stay inside the chosen year and never pass today.
  const minDay = year?.startDate;
  const maxDay = year && today && year.endDate < today ? year.endDate : (today ?? undefined);

  return (
    <Card as="section" aria-labelledby="attendance-filters-title" className="p-4">
      <h2 id="attendance-filters-title" className="sr-only">
       {t('Report filters')}
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select
          label={t('Academic year')}
          options={[{ value: '', label: t('Any academic year') }, ...years.map((y) => ({ value: y.id, label: `${y.name}${YEAR_LABEL[y.status] ?? ''}` }))]}
          value={view.year}
          hint={year ? t('{startDate} to {endDate}', { startDate: year.startDate, endDate: year.endDate }) : undefined}
          onChange={(event) => update({ year: event.target.value, range: event.target.value ? YEAR_PRESET.value : 'today' })}
        />
        <Select
          label={t('Dates')}
          options={presets}
          value={view.range}
          error={rangeErrors.range}
          onChange={(event) => {
            const range = event.target.value;
            // Custom starts from the latest allowed day so the inputs are never empty.
            const start = maxDay || today || '';
            update(range === 'custom' ? { range, from: view.from || start, to: view.to || start } : { range });
          }}
        />
        {view.range === 'custom' && (
          <>
            <Input type="date" label={t('From')} value={view.from} min={minDay} max={maxDay} error={rangeErrors.from} onChange={(event) => update({ from: event.target.value })} />
            <Input type="date" label={t('To')} value={view.to} min={minDay} max={maxDay} error={rangeErrors.to} hint={t('Both dates included, at most {MAX_DAYS} days.', { MAX_DAYS })} onChange={(event) => update({ to: event.target.value })} />
          </>
        )}
        {owner && (
          <Select
            label={t('Branch')}
            options={[{ value: '', label: t('All branches') }, ...branches.map((b) => ({ value: b.id, label: `${b.name} (${b.code})${statusLabel(b.status)}` }))]}
            value={view.branch}
            onChange={(event) => update({ branch: event.target.value, staff: '' })}
          />
        )}
        <div className="flex flex-col gap-2">
          <Input type="search" label={t('Find staff')} placeholder={t('Name or Staff ID…')} value={staffQuery} onChange={(event) => onStaffQuery(event.target.value)} />
          <Select
            label={t('Staff member')}
            hideLabel
            options={[{ value: '', label: t('All staff') }, ...staffChoices.map((s) => ({ value: s.id, label: `${s.name}${s.staffId ? ` · ${s.staffId}` : ''}${statusLabel(s.status)}` }))]}
            value={view.staff}
            onChange={(event) => update({ staff: event.target.value })}
          />
        </div>
        {showShift ? (
          <Select
            label={t('Shift')}
            options={[{ value: '', label: t('All shifts') }, ...shiftChoices.map((s) => ({ value: s.key, label: s.start ? `${s.name} (${s.start}–${s.end})` : s.name }))]}
            value={view.shift}
            onChange={(event) => update({ shift: event.target.value })}
          />
        ) : (
          <p className="self-end pb-2 text-small text-fg-muted">{t('Choose a branch to filter by shift.')}</p>
        )}
        <Button variant="outline" onClick={reset} disabled={!filtered} className="self-end">
         {t('Reset')}
        </Button>
      </div>
    </Card>
  );
}
