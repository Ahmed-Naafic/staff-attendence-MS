import { Building2, CircleOff, Landmark } from 'lucide-react';
import { KpiCard } from '../../../components/ui';

import { t } from '../../../i18n/index.js';
const cards = [
  { key: 'total', label: t('Total Schools'), icon: Landmark, tone: 'info' },
  { key: 'active', label: t('Active Schools'), icon: Building2, tone: 'success' },
  { key: 'suspended', label: t('Suspended Schools'), icon: CircleOff, tone: 'error' },
];

/**
 * Four summary figures for the whole platform (not affected by search or filters), counted by
 * the server. No change percentages: comparing periods needs an approved definition.
 */
export function SchoolsSummary({ counts }) {
  return (
    <section aria-labelledby="schools-summary">
      <h2 id="schools-summary" className="sr-only">
        {t('Summary')}
      </h2>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {cards.map((card) => (
          <KpiCard
            key={card.key}
            label={card.label}
            icon={card.icon}
            tone={card.tone}
            value={counts[card.key]}
          />
        ))}
      </ul>
    </section>
  );
}
