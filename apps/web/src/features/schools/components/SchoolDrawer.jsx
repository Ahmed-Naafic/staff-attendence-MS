import { CalendarDays, FileText, Globe, Hash, Landmark, Mail, MapPin, Phone, UserRound, Palette } from 'lucide-react';
import { Link } from 'react-router';
import { Button, Drawer, Switch } from '../../../components/ui';
import { formatDate } from '../../../lib/format.js';
import { SchoolStatusBadge } from './SchoolStatusBadge.jsx';

import { t } from '../../../i18n/index.js';
function Detail({ icon: Icon, label, children, wide = false }) {
  return (
    <div className={wide ? 'flex gap-3 sm:col-span-2' : 'flex gap-3'}>
      <Icon aria-hidden="true" className="mt-0.5 size-[1.125rem] shrink-0 text-fg-muted" />
      <div className="flex min-w-0 flex-col">
        <dt className="text-caption text-fg-muted">{label}</dt>
        <dd className="text-body break-words text-fg">{children || <span className="text-fg-muted">{t('Not provided')}</span>}</dd>
      </div>
    </div>
  );
}

/**
 * School details side panel (Overview). Super Admins edit the school and suspend or reactivate it
 * from here (the actions open their own dialogs). Owner management is not part of this panel.
 */
export function SchoolDrawer({ school, open, onClose, onEdit, onSuspend, onReactivate, onFeature }) {
  if (!school) return <Drawer open={false} onClose={onClose} title="" />;
  const suspended = school.status === 'suspended';

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={school.name}
      description={t('School code {code}', { code: school.code })}
      header={
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-md bg-info-soft text-info-fg">
            <Landmark aria-hidden="true" className="size-5" />
          </span>
          <SchoolStatusBadge status={school.status} />
        </div>
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => onEdit(school)}>
           {t('Edit School')}
          </Button>
          {suspended ? (
            <Button variant="secondary" onClick={() => onReactivate(school)}>
             {t('Reactivate School')}
            </Button>
          ) : (
            <Button variant="danger" onClick={() => onSuspend(school)}>
             {t('Suspend School')}
            </Button>
          )}
        </div>
      }
    >
      {suspended && (
        <div className="mb-5 rounded-md border border-warning/40 bg-warning-soft px-4 py-3 text-small text-warning-fg">
          <p className="font-semibold">{t('This school is suspended')}</p>
          <p>
            {school.suspendedAt && (
              <>
               {t('Since')} <time dateTime={school.suspendedAt}>{formatDate(school.suspendedAt)}</time>.{' '}
              </>
            )}
           {t('Reason: {suspensionReason}', { suspensionReason: school.suspensionReason })}
          </p>
        </div>
      )}
      <h3 className="mb-4 text-card-title text-fg">{t('Overview')}</h3>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
        <Detail icon={Landmark} label={t('School name')}>
          {school.name}
        </Detail>
        <Detail icon={Hash} label={t('School code')}>
          {school.code}
        </Detail>
        <Detail icon={UserRound} label={t('Owner')}>
          {school.ownerName ?? t('No owner linked yet')}
        </Detail>
        <Detail icon={CalendarDays} label={t('Registered')}>
          <time dateTime={school.registeredAt}>{formatDate(school.registeredAt)}</time>
        </Detail>
        <Detail icon={Phone} label={t('Phone')}>
          {school.phone && <span className="tabular-nums">{school.phone}</span>}
        </Detail>
        <Detail icon={Mail} label={t('Email')}>
          {school.email}
        </Detail>
        <Detail icon={MapPin} label={t('Address')} wide>
          {[school.address, `${school.location}, Somalia`].filter(Boolean).join(', ')}
        </Detail>
        <Detail icon={Globe} label={t('Website')} wide>
          {school.website && (
            <a href={school.website} target="_blank" rel="noopener noreferrer" className="text-interactive underline">
              {school.website}
            </a>
          )}
        </Detail>
        <Detail icon={FileText} label={t('Description')} wide>
          {school.description && <span className="whitespace-pre-line">{school.description}</span>}
        </Detail>
      </dl>
      <h3 className="mt-6 mb-3 text-card-title text-fg">{t('Branding')}</h3>
      <p className="mb-3 text-small text-fg-secondary">{t('Logo, colours, fonts, names in Somali, Arabic and English, domains and version history.')}</p>
      <Link to={`/schools/${school.id}/branding`} className="inline-flex items-center gap-2 rounded-md border border-border-strong px-3 py-2 text-small font-medium text-fg hover:bg-muted">
        <Palette aria-hidden="true" className="size-4" />
        {t('Open branding')}
      </Link>
      {school.features && onFeature && (
        <>
          <h3 className="mt-6 mb-3 text-card-title text-fg">{t('Features')}</h3>
          <div className="flex flex-col gap-4">
            <Switch
              label={t('Student Attendance')}
              description={t('Lets the school take student attendance. Off by default; turning it off keeps everything already recorded.')}
              checked={school.features.studentAttendance}
              onChange={(next) => onFeature(school, next, 'studentAttendance')}
            />
            <Switch
              label={t('Examinations')}
              description={t('Lets the school run examinations: timetables, marks, results and report cards. Off by default; turning it off keeps everything already recorded.')}
              checked={Boolean(school.features.examinations)}
              onChange={(next) => onFeature(school, next, 'examinations')}
            />
            <Switch
              label={t('Fee Management')}
              description={t('Lets the school manage fees: monthly fees, payments and receipts, invoices, discounts, fee clearance, cash closing and reports. Off by default; turning it off keeps every financial record.')}
              checked={Boolean(school.features.fees)}
              onChange={(next) => onFeature(school, next, 'fees')}
            />
          </div>
        </>
      )}
    </Drawer>
  );
}
