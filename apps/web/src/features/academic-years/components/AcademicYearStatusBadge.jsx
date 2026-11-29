import { Badge } from '../../../components/ui';

import { t } from '../../../i18n/index.js';
// Academic year lifecycle: Planned → Current → Closed. One current year per school.
export const academicYearStatuses = {
  planned: { label: t('Planned'), variant: 'info' },
  current: { label: t('Current'), variant: 'success' },
  closed: { label: t('Closed'), variant: 'neutral' },
};

export function AcademicYearStatusBadge({ status }) {
  const { label, variant } = academicYearStatuses[status] ?? { label: status, variant: 'neutral' };
  return <Badge variant={variant}>{label}</Badge>;
}
