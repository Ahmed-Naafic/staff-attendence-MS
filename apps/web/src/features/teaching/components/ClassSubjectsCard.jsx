import { useEffect, useState } from 'react';
import { Badge, Button, Card, ErrorState, Skeleton } from '../../../components/ui';
import { useApiData } from '../../../hooks/useApiData.js';
import { loadCurriculum, loadSubjects } from '../data/teachingApi.js';
import { CurriculumModal } from './TeachingModals.jsx';

import { t } from '../../../i18n/index.js';
/**
 * A class's subjects (curriculum) on its class page: what it studies and lessons per week. The
 * School Owner changes them; Managers read. No list set: every active subject may be taught.
 */
export function ClassSubjectsCard({ role, classId, readOnlyReason, onSaved, focus = null }) {
  // School Owner and Managers edit it (one list for the class in every branch).
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  // Opened from a link (e.g. the Timetable Builder's checks): show the card, and its editor for the School Owner.
  useEffect(() => {
    if (!focus) return;
    document.getElementById('class-subjects')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (focus === 'edit' && !readOnlyReason) setEditing(true);
  }, [focus, readOnlyReason]);
  const curriculum = useApiData(() => loadCurriculum(role, classId), `curriculum|${role}|${classId}|${version}`);
  const subjects = useApiData(() => (editing ? loadSubjects(role, {}) : Promise.resolve(null)), `subjects|${role}|${editing}`);
  const data = curriculum.data;

  return (
    <Card as="section" aria-labelledby="class-subjects" className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="class-subjects" className="text-card-title text-fg">
           {t('Subjects')}
          </h2>
          <p className="text-small text-fg-secondary">
            {data ? (data.open ? t('No list set: every active subject of the school can be taught in this class.') : t('{length} subjects · {weeklyLessons} lessons per week planned. The same every year.', { length: data.items.length, weeklyLessons: data.weeklyLessons })) : t('What this class studies.')}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setEditing(true)} unavailableReason={readOnlyReason}>
         {t('Choose Subjects')}
        </Button>
      </div>
      {curriculum.status === 'error' && !data && <ErrorState title={t('Subjects could not be loaded')} description={t('Try again.')} onRetry={curriculum.retry} />}
      {!data && curriculum.status !== 'error' && <Skeleton className="h-10" />}
      {data && !data.open && (
        <ul className="flex flex-wrap gap-2">
          {data.items.map((i) => (
            <li key={i.subject.id}>
              <Badge variant={i.subject.status === 'active' ? 'neutral' : 'warning'}>
                {i.subject.name}
                {i.weeklyLessons ? t(' · {weeklyLessons}/week', { weeklyLessons: i.weeklyLessons }) : ''}
                {i.subject.status !== 'active' ? t(' (inactive)') : ''}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {editing && subjects.data && (
        <CurriculumModal
          role={role}
          cls={data?.class}
          curriculum={data}
          subjects={subjects.data.items}
          open
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setVersion((n) => n + 1);
            onSaved?.('The class’s subjects were saved.');
          }}
        />
      )}
    </Card>
  );
}
