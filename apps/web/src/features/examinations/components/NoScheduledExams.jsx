import { CalendarCheck } from 'lucide-react';
import { Card, EmptyState, LinkButton } from '../../../components/ui';

import { t } from '../../../i18n/index.js';
/**
 * The empty state of pages that work on scheduled examinations only (Marks Entry, Results, Analytics).
 * When examinations exist but are still drafts, it says so and links to the draft to schedule it:
 * a newly created examination is a draft until it is scheduled.
 */
export function NoScheduledExams({ items = [], icon, description }) {
  const drafts = items.filter((e) => e.status === 'draft');
  const first = drafts[0];
  return (
    <Card className="p-2">
      <EmptyState
        icon={drafts.length ? CalendarCheck : icon}
        title={t('No scheduled examinations')}
        description={
          drafts.length
            ? t('{v1} still a draft. Open {v2} and choose Schedule (its classes and papers must be ready); it then appears here. {description}', { v1: drafts.length === 1 ? `${first.name} is` : `${drafts.length} examinations are`, v2: drafts.length === 1 ? 'it' : 'one', description })
            : description
        }
        action={
          drafts.length > 0 && (
            <LinkButton to={drafts.length === 1 ? `/examinations/list/${first.id}` : '/examinations/list?state=draft'} variant="primary" leftIcon={CalendarCheck}>
              {drafts.length === 1 ? t('Open {name}', { name: first.name }) : t('Open the drafts')}
            </LinkButton>
          )
        }
      />
    </Card>
  );
}
