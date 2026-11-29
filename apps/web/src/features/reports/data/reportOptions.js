import { t } from '../../../i18n/index.js';
// Approved Platform Reports filters (see docs/business-rules.md). The API validates them again.

/** Trend periods: days for 7 / 30 days, calendar months for 3 / 6 / 12 months. */
export const periods = [
  { value: '7d', label: t('Last 7 days') },
  { value: '30d', label: t('Last 30 days') },
  { value: '3m', label: t('Last 3 months') },
  { value: '6m', label: t('Last 6 months') },
  { value: '12m', label: t('Last 12 months') },
];

export const DEFAULT_PERIOD = '12m';

/** School statuses (ACTIVE and SUSPENDED only). */
export const schoolStatusOptions = [
  { value: '', label: t('All statuses') },
  { value: 'active', label: t('Active') },
  { value: 'suspended', label: t('Suspended') },
];
