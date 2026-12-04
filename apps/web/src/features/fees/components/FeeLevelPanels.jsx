import { Pencil, Plus } from 'lucide-react';
import { Badge, Button, Card, CardHeader, ErrorState, TableLoading } from '../../../components/ui';
import { money, monthName } from '../utils/feeFormat.js';

import { t } from '../../../i18n/index.js';

/*
 * Fee Structures → Section, Family and Student tabs: the monthly fees set above the class fee
 * (docs/business-rules.md → Fee Management → Fee structures). The most specific one applies:
 * student, then family, then section, then class. Data: GET /fees/level-fees.
 */

const LEVELS = {
  class: { label: () => t('Class fee'), variant: 'neutral' },
  section: { label: () => t('Section fee'), variant: 'info' },
  family: { label: () => t('Family fee'), variant: 'accent' },
  student: { label: () => t('Student fee'), variant: 'warning' },
};

/** Where a monthly fee comes from: class, section, family or student. */
export function LevelBadge({ level, className }) {
  const l = LEVELS[level];
  return l ? <Badge variant={l.variant} className={className}>{l.label()}</Badge> : null;
}

const period = (x) => `${monthName(x.fromMonth)} – ${x.toMonth ? monthName(x.toMonth) : t('end of year')}`;

/** One level's card: title, explanation, add button, its rows (or why there are none). */
function LevelCard({ title, description, addLabel, onAdd, canEdit, data, empty, children }) {
  return (
    <Card as="section" className="overflow-hidden">
      <CardHeader title={title} description={description} action={canEdit && <Button size="sm" leftIcon={Plus} onClick={onAdd}>{addLabel}</Button>} />
      {data.status === 'error' && !data.data ? (
        <ErrorState title={t('Fees could not be loaded')} onRetry={data.retry} />
      ) : !data.data ? (
        <div className="px-5 pb-5"><TableLoading columns={3} /></div>
      ) : children.length ? (
        <ul className="mt-3 divide-y divide-border-subtle border-t border-border-subtle">{children}</ul>
      ) : (
        <p className="px-5 pb-5 pt-2 text-small text-fg-muted">{empty}</p>
      )}
    </Card>
  );
}

/** A row: what it is (left), the amounts (middle), its actions (right); wraps on phones. */
function Row({ main, amounts, actions }) {
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-[1_1_14rem]">{main}</div>
      <div className="flex flex-[0_1_auto] flex-col items-start tabular-nums sm:items-end">{amounts}</div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </li>
  );
}

const Was = ({ amount, currency }) => (amount === null || amount === undefined ? null : <span className="text-caption text-fg-muted line-through">{money(amount, currency)}</span>);
const EditEnd = ({ onEdit, onEnd }) => (
  <>
    {onEdit && <Button size="sm" variant="outline" leftIcon={Pencil} onClick={onEdit}>{t('Change')}</Button>}
    <Button size="sm" variant="ghost" onClick={onEnd}>{t('End')}</Button>
  </>
);

export function SectionFeesPanel({ data, currency, onAdd, onEdit, onEnd }) {
  const d = data.data;
  return (
    <LevelCard
      title={t('Monthly fees by section')}
      description={t('A different fee for one section of a class. Its students pay this unless they have a family or student fee.')}
      addLabel={t('Add section fee')}
      onAdd={onAdd}
      canEdit={d?.canEdit}
      data={data}
      empty={t('No section fees: every section pays its class fee.')}
    >
      {(d?.sections ?? []).map((x) => (
        <Row
          key={x.id}
          main={
            <>
              <p className="font-medium text-fg">{x.section.name} · {x.section.branch.name}</p>
              <p className="text-caption text-fg-muted">{period(x)} · {t('{count} students', { count: x.students })}{x.reason ? ` · ${x.reason}` : ''}</p>
            </>
          }
          amounts={
            <>
              <Was amount={x.classFee} currency={currency} />
              <span className="font-semibold">{money(x.amount, currency)}</span>
            </>
          }
          actions={d.canEdit && <EditEnd onEdit={() => onEdit(x)} onEnd={() => onEnd(x)} />}
        />
      ))}
    </LevelCard>
  );
}

export function FamilyFeesPanel({ data, currency, onAdd, onEdit, onEnd }) {
  const d = data.data;
  return (
    <LevelCard
      title={t('Monthly fees by family')}
      description={t('A fee agreed with one parent for all their children, linked by the parent phone. A child who joins later is added automatically.')}
      addLabel={t('Add family fee')}
      onAdd={onAdd}
      canEdit={d?.canEdit}
      data={data}
      empty={t('No family fees.')}
    >
      {(d?.families ?? []).map((x) => (
        <Row
          key={x.id}
          main={
            <>
              <p className="font-medium text-fg">{x.parent || x.phone}<span className="ms-2 text-caption font-normal text-fg-muted">{x.phone}</span></p>
              <p className="text-caption text-fg-muted">
                {x.mode === 'total' ? t('One total for the family') : t('{money} for each child', { money: money(x.amount, currency) })} · {period(x)}
              </p>
              <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-caption">
                {x.members.map((m) => (
                  <li key={m.id} className="text-fg-secondary">
                    {m.name}
                    {m.class ? ` · ${m.class}` : ''} ·{' '}
                    <span className="tabular-nums">{m.free ? t('Free') : m.ownFee ? t('own fee') : m.pays !== null ? money(m.pays, currency) : '—'}</span>
                  </li>
                ))}
              </ul>
            </>
          }
          amounts={
            <>
              <Was amount={x.usualTotal} currency={currency} />
              <span className="font-semibold">{money(x.mode === 'total' ? x.amount : x.paysTotal, currency)}</span>
              <span className="text-caption text-fg-muted">{t('a month in all')}</span>
            </>
          }
          actions={x.canEdit && <EditEnd onEdit={() => onEdit(x)} onEnd={() => onEnd(x)} />}
        />
      ))}
    </LevelCard>
  );
}

export function StudentFeesPanel({ data, currency, onAdd, onEnd }) {
  const d = data.data;
  return (
    <LevelCard
      title={t('Monthly fees by student')}
      description={t('One student\'s own fee, with a reason. It applies before their class, section or family fee.')}
      addLabel={t('Add student fee')}
      onAdd={onAdd}
      canEdit={d?.canAdjust}
      data={data}
      empty={t('No student fees.')}
    >
      {(d?.students ?? []).map((x) => (
        <Row
          key={x.id}
          main={
            <>
              <p className="font-medium text-fg">{x.student.name}<span className="ms-2 text-caption font-normal text-fg-muted">{x.student.studentNumber}</span></p>
              <p className="text-caption text-fg-muted">{period(x)} · {x.reason}</p>
            </>
          }
          amounts={
            <>
              <span className="flex items-center gap-2"><LevelBadge level={x.wouldPayLevel} /><Was amount={x.wouldPay} currency={currency} /></span>
              <span className="font-semibold">{money(x.amount, currency)}</span>
            </>
          }
          actions={d.canAdjust && <Button size="sm" variant="ghost" onClick={() => onEnd(x)}>{t('End')}</Button>}
        />
      ))}
    </LevelCard>
  );
}
