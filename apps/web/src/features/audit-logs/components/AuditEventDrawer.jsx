import { Building2, CircleCheck, CircleX, Settings, UserRound } from 'lucide-react';
import { Avatar, Drawer } from '../../../components/ui';
import { cn } from '../../../lib/cn.js';
import { formatDateTime } from '../../../lib/format.js';
import { actionOf, outcomeOf, targetTypes } from '../utils/auditTypes.js';
import { AuditAction, ResultBadge, RoleBadge } from './AuditBadges.jsx';

import { t } from '../../../i18n/index.js';
const targetIcons = { school: Building2, owner: UserRound, system: Settings };

function Section({ id, title, hideTitle = false, children }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-b border-border-subtle pb-5 last:border-b-0 last:pb-0">
      <h3 id={id} className={hideTitle ? 'sr-only' : 'text-card-title text-fg'}>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Detail({ label, children }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-x-3 max-sm:grid-cols-1 max-sm:gap-y-0.5">
      <dt className="text-small text-fg-muted">{label}</dt>
      <dd className="text-small break-words text-fg">{children}</dd>
    </div>
  );
}

/**
 * Read-only details of one audit event: who, when, from where, what it affected and what changed.
 * No actions: audit events cannot be edited, deleted, retried or undone.
 */
export function AuditEventDrawer({ event, open, onClose }) {
  if (!event) return <Drawer open={false} onClose={onClose} title="" />;

  const failed = event.result === 'failure';
  const OutcomeIcon = failed ? CircleX : CircleCheck;
  const TargetIcon = targetIcons[event.target.type] ?? Settings;
  const { target, change } = event;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t('Log Details')}
      header={
        <div className="flex items-start gap-3">
          <span
            className={cn(
              'grid size-10 shrink-0 place-items-center rounded-md',
              failed ? 'bg-error-soft text-error-fg' : 'bg-success-soft text-success-fg',
            )}
          >
            <OutcomeIcon aria-hidden="true" className="size-5" />
          </span>
          <div className="flex min-w-0 flex-col">
            <p className="text-card-title text-fg">{actionOf(event.action).label}</p>
            <p className="text-small text-fg-secondary">{outcomeOf(event)}</p>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Section id="audit-event" title={t('Event')} hideTitle>
          <dl className="flex flex-col gap-3">
            <Detail label={t('Date & Time')}>
              <time dateTime={event.occurredAt} className="tabular-nums">
                {formatDateTime(event.occurredAt)}
              </time>
            </Detail>
            <Detail label={t('User')}>
              <span className="inline-flex items-center gap-2">
                <Avatar name={event.actor.name} size="sm" decorative />
                {event.actor.name}
              </span>
            </Detail>
            <Detail label={t('Role')}>
              <RoleBadge role={event.actor.role} />
            </Detail>
            <Detail label={t('IP Address')}>
              <span className="tabular-nums">{event.context.ipAddress}</span>
            </Detail>
            <Detail label={t('Status')}>
              <ResultBadge result={event.result} />
            </Detail>
          </dl>
        </Section>

        <Section id="audit-target" title={t('Target Information')}>
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-info-soft text-info-fg">
              <TargetIcon aria-hidden="true" className="size-5" />
            </span>
            <dl className="flex min-w-0 flex-1 flex-col gap-3">
              <Detail label={t('Type')}>{targetTypes[target.type] ?? target.type}</Detail>
              <Detail label={t('Name')}>{target.name}</Detail>
              {target.code && (
                <Detail label={t('School code')}>
                  <span className="tabular-nums">{target.code}</span>
                </Detail>
              )}
              {target.location && <Detail label={t('Location')}>{target.location}{t(', Somalia')}</Detail>}
              {target.schoolName && <Detail label={t('School')}>{target.schoolName}</Detail>}
            </dl>
          </div>
        </Section>

        <Section id="audit-details" title={t('Details')}>
          <dl className="flex flex-col gap-3">
            <Detail label={t('Action')}>
              <AuditAction event={event} />
            </Detail>
            <Detail label={t('Description')}>{event.description}</Detail>
            {/* Settings and branch changes list each changed field; status and name changes have one. */}
            {change?.fields?.map((item) => (
              <Detail key={item.field} label={item.field}>
                <span className="wrap-anywhere whitespace-pre-line">
                  {item.from ?? t('None (new record)')} <span aria-hidden="true">→</span>
                  <span className="sr-only">{t('changed to')}</span> {item.to}
                </span>
              </Detail>
            ))}
            {change?.field && (
              <>
                <Detail label={t('Previous {v1}', { v1: change.field.toLowerCase() })}>{change.from ?? t('None (new record)')}</Detail>
                <Detail label={t('New {v1}', { v1: change.field.toLowerCase() })}>{change.to}</Detail>
              </>
            )}
          </dl>
        </Section>

        <Section id="audit-context" title={t('Additional Information')}>
          <dl className="flex flex-col gap-3">
            <Detail label={t('Browser')}>{event.context.browser}</Detail>
            <Detail label={t('Device')}>{event.context.device}</Detail>
          </dl>
        </Section>
      </div>
    </Drawer>
  );
}
