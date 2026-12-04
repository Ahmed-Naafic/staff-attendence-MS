import { Banknote, UsersRound } from 'lucide-react';
import { Link } from 'react-router';
import { Button, Card, CardHeader } from '../../../components/ui';
import { money } from '../utils/feeFormat.js';

import { t } from '../../../i18n/index.js';

/**
 * The other students of the same parent (same guardian phone), so a parent paying for several
 * children is served from any one of them: each child's class, what they owe, their account and a
 * payment for them. family: { phone, students: [{ id, name, studentNumber, class, branch, balance }] }.
 */
export function FamilyCard({ family, currency, selfBalance = 0, canPay, onPay }) {
  if (!family?.students.length) return null;
  const total = selfBalance + family.students.reduce((n, s) => n + s.balance, 0);
  return (
    <Card as="section" aria-label={t('Students of the same parent')}>
      <CardHeader
        title={t('Same parent ({count} more)', { count: family.total ?? family.students.length })}
        description={t('Linked by the parent phone {phone}. The family owes {money} in all.', { phone: family.phone, money: money(total, currency) })}
        action={<UsersRound className="size-5 text-fg-muted" aria-hidden="true" />}
      />
      <ul className="mt-3 divide-y divide-border-subtle border-t border-border-subtle">
        {family.students.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
            <div className="min-w-0 flex-[1_1_12rem]">
              <Link to={`/fees/students/${s.id}`} className="font-medium text-fg hover:text-interactive hover:underline">{s.name}</Link>
              <p className="text-caption text-fg-muted">
                {s.studentNumber} · {s.class ?? t('Not enrolled')}
                {s.branch ? ` · ${s.branch.name}` : ''}
              </p>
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
      {family.total > family.students.length && <p className="px-5 pb-4 text-caption text-fg-muted">{t('Showing {shown} of {total}. Search the parent phone on Student Fees to see them all.', { shown: family.students.length, total: family.total })}</p>}
    </Card>
  );
}

/** In Record Payment: the chosen student's brothers and sisters, to switch to with one tap. */
export function FamilySwitcher({ family, currency, onPick, label = t('Same parent — also take a payment for:') }) {
  if (!family?.students.length) return null;
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border-subtle p-3">
      <p className="flex items-center gap-2 text-small font-medium text-fg">
        <UsersRound className="size-4 text-fg-muted" aria-hidden="true" />
        {label}
      </p>
      <div className="flex flex-wrap gap-2">
        {family.students.map((s) => (
          <Button key={s.id} size="sm" variant="outline" onClick={() => onPick(s)}>
            {s.name}
            <span className="text-caption text-fg-muted">
              {s.class ? ` · ${s.class}` : ''} · {money(s.balance, currency)}
            </span>
          </Button>
        ))}
      </div>
    </div>
  );
}
