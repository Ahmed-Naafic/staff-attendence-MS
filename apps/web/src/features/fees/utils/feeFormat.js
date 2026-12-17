import { t } from '../../../i18n/index.js';
/*
 * Fee Management display rules for the web app. Amounts travel as whole minor units (cents); the
 * school's currency decides the symbol. Status words and badge variants live here so every page
 * shows the same thing.
 */

export const CURRENCIES = {
  USD: { symbol: '$', decimals: 2 },
  SOS: { symbol: 'Sh', decimals: 2 },
  KES: { symbol: 'KSh', decimals: 2 },
  ETB: { symbol: 'Br', decimals: 2 },
  DJF: { symbol: 'Fdj', decimals: 0 },
  EUR: { symbol: '€', decimals: 2 },
  GBP: { symbol: '£', decimals: 2 },
};

/** 1234550 → '$12,345.50'. */
export function money(cents, currency = 'USD') {
  if (cents === null || cents === undefined) return '—';
  const c = CURRENCIES[currency] ?? CURRENCIES.USD;
  const text = (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals });
  return `${cents < 0 ? '-' : ''}${c.symbol}${text}`;
}

/** A typed amount ('20', '20.5', '1,200') → cents, or null when it is not an amount. */
export function toCents(text) {
  if (text === null || text === undefined) return null;
  const clean = String(text).replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  return Math.round(Number.parseFloat(clean) * 100);
}

/** Cents → the plain number typed in a field ('20' or '20.50'). */
export const fromCents = (cents) => (cents === null || cents === undefined ? '' : cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

/** Basis points → '12.5%'. */
export const percent = (bp) => `${(bp / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
/** Rate in hundredths of a percent (7550) → '75.5%'. */
export const rate = (v) => `${(v / 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** '2026-11-01' or '2026-11' → 'November 2026'. */
export const monthName = (m) => (m ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : '—');
export const monthShort = (m) => (m ? MONTHS[Number(m.slice(5, 7)) - 1].slice(0, 3) : '');
/** '2026-11-23' → '23 Nov 2026'. */
export const dayText = (d) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
export const dateTimeText = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

/** A month ('2026-12') as a date range: { from: '2026-12-01', to: '2026-12-31' }. */
export function monthDays(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** The months of a year (from its start and end dates) as select options. */
export function yearMonths(year) {
  if (!year?.startDate) return [];
  const out = [];
  let [y, m] = year.startDate.split('-').map(Number);
  const [ey, em] = year.endDate.split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) {
    const value = `${y}-${String(m).padStart(2, '0')}`;
    out.push({ value, label: monthName(value) });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export const ACCOUNT_STATUS = {
  cleared: { label: t('Cleared'), variant: 'success' },
  partial: { label: t('Partially paid'), variant: 'warning' },
  outstanding: { label: t('Outstanding'), variant: 'error' },
  not_charged: { label: t('Not charged'), variant: 'info' },
  free: { label: t('No fees'), variant: 'neutral' },
  cancelled: { label: t('Fees cancelled'), variant: 'neutral' },
};
export const PAYMENT_STATE = {
  paid: { label: t('Paid'), variant: 'success' },
  partial: { label: t('Partly paid'), variant: 'warning' },
  unpaid: { label: t('Unpaid'), variant: 'neutral' },
  overdue: { label: t('Overdue'), variant: 'error' },
  cancelled: { label: t('Cancelled'), variant: 'neutral' },
  not_charged: { label: t('Not charged'), variant: 'neutral' },
  upcoming: { label: t('Upcoming'), variant: 'neutral' },
};
export const INVOICE_STATUS = {
  draft: { label: t('Draft'), variant: 'neutral' },
  issued: { label: t('Issued'), variant: 'info' },
  partially_paid: { label: t('Partially paid'), variant: 'warning' },
  paid: { label: t('Paid'), variant: 'success' },
  cancelled: { label: t('Cancelled'), variant: 'neutral' },
};
export const CLEARANCE = {
  cleared: { label: t('Cleared'), variant: 'success' },
  partially_cleared: { label: t('Partially cleared'), variant: 'warning' },
  not_cleared: { label: t('Not cleared'), variant: 'error' },
};
export const CLOSING_RESULT = {
  balanced: { label: t('Balanced'), variant: 'success' },
  shortage: { label: t('Shortage'), variant: 'error' },
  surplus: { label: t('Surplus'), variant: 'warning' },
};
export const KIND_LABEL = { monthly: t('Monthly fee'), exam: t('Examination fee'), other: t('Other charge') };
export const ROLE_LABEL = { OWNER: t('School Owner'), MANAGER: t('Manager'), ACCOUNTANT: t('Accountant') };

/** The state of an obligation for its badge (overdue wins over unpaid and partly paid). */
export const obligationState = (o) => (o.status === 'cancelled' ? 'cancelled' : o.paymentState === 'paid' ? 'paid' : o.overdue ? 'overdue' : o.paymentState);

/**
 * Checks a payment being entered: { total, problems } where problems name what is wrong (nothing
 * chosen, an amount above a balance, a part payment when the school does not accept them, the total
 * not matching the amount received).
 */
export function checkPayment(received, lines, { allowPartial, minimumPartial = 0 }) {
  const chosen = lines.filter((l) => l.selected);
  const problems = [];
  let total = 0;
  let partial = false;
  for (const l of chosen) {
    const cents = toCents(l.amount);
    if (cents === null || cents <= 0) problems.push(t('Enter the amount paid for {period}.', { period: l.period }));
    else if (cents > l.balance) problems.push(`${l.period}: at most ${money(l.balance, l.currency)} is owed.`);
    else {
      total += cents;
      if (cents < l.balance) partial = true;
    }
  }
  if (!chosen.length) problems.push(t('Choose what this payment pays.'));
  if (partial && !allowPartial) problems.push(t('Your school does not accept part payments: pay each chosen fee in full.'));
  if (partial && allowPartial && minimumPartial > 0 && total < minimumPartial) problems.push(t('A part payment is at least {money}.', { money: money(minimumPartial, chosen[0]?.currency) }));
  if (received !== null && chosen.length && total !== received) problems.push(t('The fees chosen add up to {money}, not the amount received.', { money: money(total, chosen[0]?.currency) }));
  return { total, problems };
}
