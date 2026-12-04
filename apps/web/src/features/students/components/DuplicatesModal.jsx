import { Alert, Badge, Button, LinkButton, Modal } from '../../../components/ui';
import { formatDay, formatDate } from '../../../lib/format.js';

import { t } from '../../../i18n/index.js';

/**
 * Possible duplicates (docs/business-rules.md → Students → Possible duplicates): students with the same
 * full name actively enrolled in the same class of the year. Each group shows what tells them apart
 * (Student ID, section, date of birth, guardian phone, when registered); View opens the profile, where
 * an extra registration made by mistake is deleted (Delete Registration).
 * duplicates: the useApiData state of loadPossibleDuplicates.
 */
export function DuplicatesModal({ owner, duplicates, open, onClose }) {
  const groups = duplicates.data?.groups ?? [];
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('Possible duplicates')}
      description={duplicates.data?.academicYear ? t('Students with the same name in the same class, {year}.', { year: duplicates.data.academicYear.name }) : null}
      footer={
        <Button variant="outline" onClick={onClose}>
          {t('Close')}
        </Button>
      }
    >
      {duplicates.status === 'loading' && <p className="text-sm text-fg-secondary">{t('Loading…')}</p>}
      {duplicates.status === 'error' && (
        <Alert variant="error" title={t('Could not load the list.')}>
          <Button variant="outline" size="sm" onClick={duplicates.retry}>
            {t('Try again')}
          </Button>
        </Alert>
      )}
      {duplicates.status === 'success' && !groups.length && <Alert variant="success">{t('No two students with the same name are in the same class.')}</Alert>}
      {groups.length > 0 && (
        <div className="flex flex-col gap-4">
          <Alert variant="info">
            {t('Two real students can share a name. If a child was registered twice, open the extra registration (usually the newer one, without attendance, marks or payments) and use Delete Registration.')}
          </Alert>
          {groups.map((group) => (
            <section key={`${group.class.id}|${group.name}`} className="rounded-lg border border-border-subtle">
              <header className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-4 py-2">
                <span className="font-semibold text-fg">{group.name}</span>
                <Badge variant="warning">{t('{count} in {className}', { count: group.students.length, className: group.class.name })}</Badge>
              </header>
              <ul className="divide-y divide-border-subtle">
                {group.students.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 text-sm">
                      <p className="font-medium text-fg">
                        {s.studentNumber} · {s.section}
                        {owner && s.branch ? ` · ${s.branch.name}` : ''}
                      </p>
                      <p className="text-fg-secondary">
                        {t('Born {date}', { date: formatDay(s.dateOfBirth) })} · {t('Guardian {phone}', { phone: s.guardianPhone ?? '—' })} · {t('Registered {date}', { date: formatDate(s.registeredAt) })}
                      </p>
                    </div>
                    <LinkButton to={`/students/${s.id}`} size="sm" variant="outline" aria-label={t('View {fullName}', { fullName: `${s.name} (${s.studentNumber})` })}>
                      {t('View')}
                    </LinkButton>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
