// Choices for the settings controls and the reasons shown on unavailable actions.
import {
  Bell,
  Blocks,
  CalendarClock,
  DatabaseBackup,
  KeyRound,
  Palette,
  Server,
  Settings,
  UserPlus,
} from 'lucide-react';

import { t } from '../../../i18n/index.js';
export const UNAVAILABLE = {
  rules: t('Not available yet: waiting for approved business rules.'),
  persistence: t('Not available yet: platform settings persistence is not implemented.'),
  operations: t('Not available yet: platform operations are not implemented.'),
};

/** Settings sections from the reference. General, Branding, Authentication and Registration (read only) have approved content so far. */
export const settingsTabs = [
  { value: 'general', label: t('General'), icon: Settings },
  { value: 'branding', label: t('Branding'), icon: Palette },
  { value: 'authentication', label: t('Authentication'), icon: KeyRound },
  { value: 'registration', label: t('Registration'), icon: UserPlus },
  { value: 'scheduling', label: t('Scheduling & Assignments'), icon: CalendarClock },
  { value: 'notifications', label: t('Notifications'), icon: Bell },
  { value: 'system', label: t('System'), icon: Server },
  { value: 'integrations', label: t('Integrations'), icon: Blocks },
  { value: 'data-backup', label: t('Data & Backup'), icon: DatabaseBackup },
];

const offsetName = (timeZone, now) => {
  try {
    return new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
};

/**
 * Time zone choices: IANA identifiers known to this browser (the server checks against its own
 * list), UTC first, each labelled with its current offset. The identifier is stored, never the offset.
 */
export function timezoneOptions(now = new Date()) {
  let zones = [];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = ['Africa/Mogadishu'];
  }
  return ['UTC', ...zones.filter((z) => z !== 'UTC')].map((value) => {
    const offset = offsetName(value, now);
    return { value, label: offset && offset !== 'GMT' ? `${value} (${offset})` : t('{value} (GMT+00:00)', { value }) };
  });
}

export const languageOptions = [{ value: 'en', label: t('English') }];

const pad = (n) => String(n).padStart(2, '0');

/** The approved date formats, each labelled with today's date in that format. */
export function dateFormatOptions(now = new Date()) {
  const d = pad(now.getDate());
  const m = pad(now.getMonth() + 1);
  const y = now.getFullYear();
  return [
    { value: 'YYYY-MM-DD', label: t('{y}-{m}-{d} (YYYY-MM-DD)', { y, m, d }) },
    { value: 'DD/MM/YYYY', label: t('{d}/{m}/{y} (DD/MM/YYYY)', { d, m, y }) },
    { value: 'MM/DD/YYYY', label: t('{m}/{d}/{y} (MM/DD/YYYY)', { m, d, y }) },
  ];
}

export const timeFormatOptions = [
  { value: '24h', label: '24-hour (14:30)' },
  { value: '12h', label: '12-hour (2:30 PM)' },
];

export const firstDayOptions = [
  { value: 'monday', label: t('Monday') },
  { value: 'sunday', label: t('Sunday') },
];

/** Platform Configuration switches, in reference order. */
export const configurationItems = [
  { key: 'allowSchoolRegistration', label: t('Allow new school registrations'), description: t('Allow new schools to register on the platform.') },
  { key: 'allowOwnerCreation', label: t('Enable school owner creation'), description: t('Allow creation of school owner accounts.') },
  { key: 'auditLogging', label: t('Enable audit logging'), description: t('Log important platform actions.') },
  { key: 'emailNotifications', label: t('Enable email notifications'), description: t('Send email notifications for important events.') },
  { key: 'smsNotifications', label: t('Enable SMS notifications'), description: t('Send SMS notifications (requires configuration).') },
  { key: 'maintenanceMode', label: t('Enable maintenance mode'), description: t('Put the platform in maintenance mode.') },
];
