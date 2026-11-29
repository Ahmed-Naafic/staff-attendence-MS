import { Badge } from '../../../components/ui';

import { t } from '../../../i18n/index.js';
// Manager account statuses (approved lifecycle): new Managers are Active; their School Owner
// suspends and reactivates them. There is no deletion.
export const managerStatuses = {
  active: { label: t('Active'), variant: 'success' },
  suspended: { label: t('Suspended'), variant: 'error' },
};

export function ManagerStatusBadge({ status }) {
  const { label, variant } = managerStatuses[status] ?? { label: status, variant: 'neutral' };
  return <Badge variant={variant}>{label}</Badge>;
}
