import { useState } from 'react';
import { CalendarDays, Grid3x3, List, UserCheck } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, LoadingState, Select, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeaderCell, TableRow } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { downloadInvigilatorMatrix, loadInvigilatorMatrix } from '../data/examApi.js';
import { DownloadButton } from './DownloadButton.jsx';

import { t } from '../../../i18n/index.js';
/** One assignment: the room number as a chip (rooms of a day in session order). */
const Duty = ({ duty }) => (
  <li>
    <Badge variant="accent">{duty.room.name}</Badge>
  </li>
);

/**
 * Invigilators: staff names × examination days, each cell the room numbers of that day (one chip per room).
 * Filters (shift, session of the day, dates) apply to the page and to the PDF and Excel exports.
 * `editor`: the per-room list where invigilators are changed (kept as a second view).
 */
export function InvigilatorMatrixPanel({ role, examId, branch, version, editor, onNotice }) {
  const [view, setView] = useState('matrix');
  const [filters, setFilters] = useState({ shift: '', session: '', from: '', to: '' });
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const data = useApiData(() => loadInvigilatorMatrix(role, examId, branch, filters), `inv|${examId}|${branch}|${JSON.stringify(filters)}|${version}`);
  const m = data.data;
  const o = m?.options;
  const any = (label) => [{ value: '', label }];

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div role="group" aria-label={t('View')} className="inline-flex rounded-md border border-border p-0.5">
          <Button size="sm" variant={view === 'matrix' ? 'secondary' : 'ghost'} leftIcon={Grid3x3} aria-pressed={view === 'matrix'} onClick={() => setView('matrix')}>{t('By staff and day')}</Button>
          <Button size="sm" variant={view === 'rooms' ? 'secondary' : 'ghost'} leftIcon={List} aria-pressed={view === 'rooms'} onClick={() => setView('rooms')}>{t('By room (change)')}</Button>
        </div>
        {view === 'matrix' && m && (
          <div className="flex flex-wrap gap-2">
            <DownloadButton load={() => downloadInvigilatorMatrix(role, examId, branch, filters, 'pdf')} onError={onNotice} disabled={!m.rows.length}>{t('PDF')}</DownloadButton>
            <DownloadButton load={() => downloadInvigilatorMatrix(role, examId, branch, filters, 'xlsx')} onError={onNotice} disabled={!m.rows.length}>{t('Excel')}</DownloadButton>
          </div>
        )}
      </div>

      {view === 'rooms' ? (
        editor
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Select label={t('Shift')} options={[...any('All shifts'), ...(o?.shifts ?? []).map((x) => ({ value: x, label: x }))]} value={filters.shift} onChange={set('shift')} disabled={!o} />
            <Select label={t('Session')} options={[...any('All sessions'), ...(o?.sessions ?? []).map((x) => ({ value: String(x), label: t('Session {x}', { x }) }))]} value={filters.session} onChange={set('session')} disabled={!o} />
            <Select label={t('From')} options={[...any('First day'), ...(o?.dates ?? []).filter((d) => !filters.to || d <= filters.to).map((d) => ({ value: d, label: d }))]} value={filters.from} onChange={set('from')} disabled={!o} />
            <Select label={t('To')} options={[...any('Last day'), ...(o?.dates ?? []).filter((d) => !filters.from || d >= filters.from).map((d) => ({ value: d, label: d }))]} value={filters.to} onChange={set('to')} disabled={!o} />
          </div>
          {data.status === 'error' && !m ? (
            <ErrorState title={t('The invigilators could not be loaded')} description={t('Check your connection and try again.')} onRetry={data.retry} />
          ) : !m ? (
            <LoadingState label={t('Loading the invigilators…')} />
          ) : !m.days.length ? (
            <EmptyState icon={CalendarDays} title={t('No sessions for these filters')} description={t('Choose another shift, session or dates.')} />
          ) : (
            <>
              <p className="text-small text-fg-secondary">
               {t('{staff} staff member', { staff: m.summary.staff })}{m.summary.staff === 1 ? '' : 's'} {t('· {duties} dut', { duties: m.summary.duties })}{m.summary.duties === 1 ? 'y' : t('ies')} {t('· {days} day', { days: m.summary.days })}{m.summary.days === 1 ? '' : 's'}
                {m.summary.roomsShort > 0 && <span className="text-error-fg"> {t('· {roomsShort} room', { roomsShort: m.summary.roomsShort })}{m.summary.roomsShort === 1 ? '' : 's'} {t('without enough invigilators')}</span>}
              </p>
              <div role="region" aria-label={t('Invigilators by staff member and day')} tabIndex={0} className="overflow-x-auto rounded-md border border-border">
                <Table caption={t('Rooms each staff member invigilates, by day')}>
                  <TableHead>
                    <TableRow interactive={false}>
                      <TableHeaderCell className="sticky start-0 z-10 bg-surface">{t('Staff name')}</TableHeaderCell>
                      {m.days.map((d) => (
                        <TableHeaderCell key={d.date} className="whitespace-nowrap">
                          {d.weekday}
                          <span className="block text-caption font-normal text-fg-muted tabular-nums">{d.date}</span>
                        </TableHeaderCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {!m.rows.length && <TableEmpty columns={m.days.length + 1} icon={UserCheck} title={t('No invigilators assigned')} description={t('Assign them in the By room view.')} />}
                    {m.rows.map((row) => (
                      <TableRow key={row.staff.id} interactive={false}>
                        <TableCell className="sticky start-0 z-10 bg-surface align-top font-medium text-fg">{row.staff.name}</TableCell>
                        {m.days.map((d) => {
                          const list = row.cells[d.date];
                          return (
                            <TableCell key={d.date} className="align-top">
                              {list?.length ? (
                                <ul className="flex flex-wrap gap-1.5" aria-label={t('{name} on {weekday}', { name: row.staff.name, weekday: d.weekday })}>
                                  {list.map((x) => <Duty key={`${x.sessionId}-${x.room.id}`} duty={x} />)}
                                </ul>
                              ) : (
                                <span className="text-caption text-fg-muted">{t('No duty')}</span>
                              )}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
