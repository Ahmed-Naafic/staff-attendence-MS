import { Badge } from '../../../components/ui';

import { t } from '../../../i18n/index.js';
// Owner account statuses (approved lifecycle: ACTIVE ⇄ SUSPENDED; no pending or approval step).
export const ownerStatuses = {
  active: { label: t('Active'), variant: 'success' },
  suspended: { label: t('Suspended'), variant: 'error' },
};

export function OwnerStatusBadge({ status }) {
  const { label, variant } = ownerStatuses[status] ?? { label: status, variant: 'neutral' };
  return <Badge variant={variant}>{label}</Badge>;
}
