import { Banknote, UsersRound } from 'lucide-react';
import { Link } from 'react-router';
import { Button, Card, CardHeader } from '../../../components/ui';
import { money } from '../utils/feeFormat.js';

import { t } from '../../../i18n/index.js';

/**
 * The other children of the same parent (same guardian phone): each child's name, class, what they
 * owe and a payment for them, plus one payment for the whole family. The student whose account is open
 * is never listed again here. family: { phone, total, students: [{ id, name, class, balance }] }.
 */
export function FamilyCard({ family, currency, selfId, selfBalance = 0, canPay, onPay, onPayAll }) {
  const others = (family?.students ?? []).filter((s) => s.id !== selfId);
  if (!others.length) return null;
  const total = selfBalance + others.reduce((n, s) => n + s.balance, 0);
  const owing = (selfBalance > 0 ? 1 : 0) + others.filter((s) => s.balance > 0).length;
  return (
    <Card as="section" aria-label={t('Students of the same parent')}>
      <CardHeader
        title={t('Same parent ({count} more)', { count: family.total ?? others.length })}
        description={t('Linked by the parent phone {phone}. The family owes {money} in all.', { phone: family.phone, money: money(total, currency) })}
        action={
          canPay && owing >= 2 ? (
            <Button size="sm" leftIcon={UsersRound} onClick={onPayAll}>{t('Pay for all children')}</Button>
          ) : (
            <UsersRound className="size-5 text-fg-muted" aria-hidden="true" />
          )
        }
      />
      <ul className="mt-3 divide-y divide-border-subtle border-t border-border-subtle">
        {others.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
            <div className="min-w-0 flex-[1_1_10rem]">
              <Link to={`/fees/students/${s.id}`} className="font-medium text-fg hover:text-interactive hover:underline">{s.name}</Link>
              <p className="text-caption text-fg-muted">{s.class ?? t('Not enrolled')}</p>
            </div>
            <span className={`text-small font-semibold tabular-nums ${s.balance ? 'text-error-fg' : 'text-success-fg'}`}>
              {s.balance ? t('{money} owed', { money: money(s.balance, currency) }) : t('Nothing owed')}
            </span>
            {canPay && s.balance > 0 && (
              <Button size="sm" variant="outline" leftIcon={Banknote} onClick={() => onPay(s)}>
                {t('Record Payment')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {family.total > others.length && <p className="px-5 pb-4 text-caption text-fg-muted">{t('Showing {shown} of {total}. Search the parent phone on Student Fees to see them all.', { shown: others.length, total: family.total })}</p>}
    </Card>
  );
}
