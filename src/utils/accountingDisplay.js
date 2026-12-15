import { asCalendarDay } from '../../server/lib/dateRange.js';
import { formatStatementDay, formatStatementRange } from '../../server/lib/checkingImport.js';

export function amountFieldClass(job, field, amount) {
  const missing = Array.isArray(job?.missingFields) && job.missingFields.includes(field);
  if (missing) return 'bg-red-100';
  if (Number(amount) > 0) return 'bg-emerald-200';
  if (!job?.profitComplete) return 'bg-yellow-100';
  return '';
}

export const money = (value) =>
  `$${(Number(value) || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const bankMoney = (value) => {
  const amount = Number(value) || 0;
  const body = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-$${body}` : `$${body}`;
};

export const rateLabel = (value) => {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return money(value);
};


export function asList(data) {
  return Array.isArray(data) ? data : [];
}

export function statementBook(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { current: null, history: [] };
  }
  const current = data.current?.from && data.current?.to ? data.current : null;
  const history = Array.isArray(data.history) ? data.history : [];
  return { current, history };
}

export function statementHistoryLabel(item) {
  const range = formatStatementRange(item);
  const imported = formatStatementDay(asCalendarDay(item?.enteredAt));
  return imported ? `${range}, imported ${imported}` : range;
}
