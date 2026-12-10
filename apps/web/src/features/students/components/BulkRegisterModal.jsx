import { useEffect, useState } from 'react';
import { Download, FileUp, Users } from 'lucide-react';
import { Alert, Badge, Button, Checkbox, Modal, Select } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { apiRequest } from '../../../lib/api.js';
import { saveFile } from '../../attendance-reports/utils/exportRules.js';
import { previewBulkRegistration, registerStudentsInBulk } from '../data/studentsApi.js';
import { CSV_COLUMNS, studentsFromCsv, templateCsv } from '../utils/studentCsv.js';

import { t } from '../../../i18n/index.js';

/** A row's problems as one line: "Guardian phone: Enter a valid phone number…". */
const problems = (errors) => Object.entries(errors).map(([field, message]) => `${CSV_COLUMNS[field] ? t(CSV_COLUMNS[field]) : field}: ${message}`).join(' · ');

/**
 * Register many students at once from a spreadsheet saved as CSV (the template's columns): choose the
 * file (and, School Owner, the branch), optionally a section to enroll them all in, check every row,
 * confirm possible duplicates, then register. Nothing is saved until Register; all rows or none.
 */
export function BulkRegisterModal({ role, branches, open, onClose, onDone }) {
  const owner = role === 'OWNER';
  const [branchId, setBranchId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState(null);
  const [preview, setPreview] = useState(null);
  const [confirm, setConfirm] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const branch = owner ? branchId || (branches?.length === 1 ? branches[0].id : '') : null;

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setRows(null);
    setPreview(null);
    setConfirm([]);
    setError('');
    setSectionId('');
  }, [open]);

  const sections = useApiData(
    () => (open && (!owner || branch) ? apiRequest(owner ? '/owner/sections' : '/manager/sections', { query: { status: 'active', branch: owner ? branch : undefined } }) : Promise.resolve(null)),
    `bulk-sections|${open}|${branch}`,
  );
  const body = (extra = {}) => ({ rows, ...(owner && { branchId: branch }), ...(sectionId && { sectionId }), ...extra });
  const failure = (e) => (e.status === 0 || e.status === 400 || e.status === 404 || e.status === 409 ? e.message : t('Something went wrong. Try again.'));

  const check = async () => {
    setError('');
    if (owner && !branch) return setError(t('Choose the branch.'));
    if (!file) return setError(t('Choose the CSV file.'));
    const read = studentsFromCsv(await file.text());
    if (read.missing.length) return setError(t('These columns are missing: {columns}. Use the template.', { columns: read.missing.map((c) => t(c)).join(', ') }));
    if (!read.rows.length) return setError(t('The file has no students.'));
    setBusy(true);
    try {
      setRows(read.rows);
      setPreview(await previewBulkRegistration(role, { rows: read.rows, ...(owner && { branchId: branch }), ...(sectionId && { sectionId }) }));
      setConfirm([]);
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  };

  const register = async () => {
    setError('');
    setBusy(true);
    try {
      onDone(await registerStudentsInBulk(role, body({ confirm })));
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  };

  const s = preview?.summary;
  const duplicates = preview?.rows.filter((r) => !r.errors && (r.duplicates.length || r.sameAs)) ?? [];
  const ready = s && !s.invalid && duplicates.every((r) => confirm.includes(r.row));

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={t('Register students in bulk')}
      description={t('Fill in the template in Excel, save it as CSV, then choose the file. Every row is checked before anything is saved.')}
      loading={busy}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={preview ? () => setPreview(null) : onClose} disabled={busy}>{preview ? t('Back') : t('Cancel')}</Button>
          {preview ? (
            <Button leftIcon={Users} loading={busy} disabled={!ready} onClick={register}>{t('Register {count} students', { count: s.total })}</Button>
          ) : (
            <Button leftIcon={FileUp} loading={busy} onClick={check}>{t('Check the file')}</Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert variant="error">{error}</Alert>}
        {!preview ? (
          <>
            <div className="flex flex-wrap items-center gap-3 rounded-md bg-muted p-3 text-small">
              <span className="min-w-0 flex-[1_1_16rem] text-fg-secondary">{t('One student per row. Required: first name, last name, gender (Male or Female), date of birth (YYYY-MM-DD or DD/MM/YYYY), guardian name and guardian phone.')}</span>
              <Button size="sm" variant="outline" leftIcon={Download} onClick={() => saveFile(new Blob([templateCsv()], { type: 'text/csv;charset=utf-8' }), 'students-template.csv')}>{t('Download template')}</Button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {owner && <Select label={t('Branch')} required value={branch} onChange={(e) => { setBranchId(e.target.value); setSectionId(''); }} options={[{ value: '', label: t('Choose') }, ...(branches ?? []).map((b) => ({ value: b.id, label: b.name }))]} />}
              <Select
                label={t('Enroll them in')}
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                options={[{ value: '', label: t('Do not enroll yet') }, ...(sections.data?.items ?? []).map((x) => ({ value: x.id, label: `${x.displayName} · ${sections.data.academicYear?.name ?? ''}` }))]}
                hint={t('Optional: every student of the file is enrolled in this section.')}
              />
              <label className="flex flex-col gap-1 text-small font-medium text-fg sm:col-span-2">
                {t('CSV file')}
                <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="rounded-md border border-border-subtle p-2 text-small font-normal" />
              </label>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 text-small">
              <Badge variant="neutral">{t('{count} students', { count: s.total })}</Badge>
              <Badge variant={s.invalid ? 'error' : 'success'}>{t('{count} with problems', { count: s.invalid })}</Badge>
              <Badge variant={s.duplicates ? 'warning' : 'success'}>{t('{count} possible duplicates', { count: s.duplicates })}</Badge>
              <span className="text-fg-muted">{owner ? `${preview.branch.name} · ` : ''}{preview.section ? t('Enrolled in {section} ({year})', { section: preview.section.displayName, year: preview.section.academicYear }) : t('Pending enrollment')}</span>
            </div>
            {s.invalid > 0 && <Alert variant="warning">{t('Correct the rows with problems in your file, save it again and choose it again. Nobody is registered until every row is correct.')}</Alert>}
            <ul className="max-h-[50vh] divide-y divide-border-subtle overflow-y-auto rounded-md border border-border-subtle text-small">
              {preview.rows.map((r) => (
                <li key={r.row} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 ${r.errors ? 'bg-error-soft/40' : ''}`}>
                  <span className="w-10 shrink-0 tabular-nums text-fg-muted">{r.row}</span>
                  <span className="min-w-0 flex-[1_1_10rem] font-medium text-fg">{r.name ?? t('No name')}</span>
                  <span className="min-w-0 flex-[2_1_16rem]">
                    {r.errors ? (
                      <span className="text-error-fg">{problems(r.errors)}</span>
                    ) : r.duplicates.length || r.sameAs ? (
                      <span className="flex flex-wrap items-center gap-x-3 text-warning-fg">
                        {r.duplicates.length ? t('Possibly the same student as {ids} (same name and date of birth, or same name in this class)', { ids: r.duplicates.join(', ') }) : t('Same as row {row}', { row: r.sameAs })}
                        <Checkbox label={t('Register anyway')} checked={confirm.includes(r.row)} onChange={(e) => setConfirm((c) => (e.target.checked ? [...c, r.row] : c.filter((x) => x !== r.row)))} />
                      </span>
                    ) : (
                      <span className="text-success-fg">{t('Ready')}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}
