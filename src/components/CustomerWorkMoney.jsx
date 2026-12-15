import { money, signedMoney, withFieldTone } from '../utils/customerWorkForm';

export function JobField({ label, htmlFor, className = '', children }) {
  return (
    <div className={className}>
      <label className="field-label" htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  );
}

export function MoneyFigure({ label, value, testId, emphasis = false }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p data-testid={testId} className={`break-words ${emphasis ? 'text-xl font-bold text-slate-900' : 'text-lg font-semibold text-slate-900'}`}>{value}</p>
    </div>
  );
}

export function JobMoneyPanel({
  totals,
  paid,
  balance,
  quoted = null,
  cost = null,
  booksNote = '',
  receiptKind = 'none',
  taxRate = '',
  paidAmount = '',
  paidDate = '',
  editing = false,
  onTaxRate,
  onPaid,
  onPaidDate,
  receivedTone = 'neutral',
  paidDateTone = 'neutral',
  taxRateTone = 'neutral',
}) {
  return (
    <section
      aria-label="Job money"
      className="min-w-0 max-w-full rounded-2xl border border-emerald-200 bg-emerald-50 p-4"
    >
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <MoneyFigure label="Lines" value={money(totals.linesTotal)} />
        <MoneyFigure label="Labor" value={money(totals.laborPay)} />
        <MoneyFigure label="Travel" value={money(totals.travelPay)} />
        <MoneyFigure label="Tax" value={money(totals.tax)} testId={editing ? 'job-tax' : undefined} />
        <MoneyFigure label="Amount due" value={money(totals.amountDue)} emphasis />
      </div>
      {editing ? (
        <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
          <JobField label="Tax rate (%)" htmlFor="job-tax-rate">
            <input id="job-tax-rate" type="number" min="0" step="0.01" value={taxRate} onChange={(event) => onTaxRate(event.target.value)} className={`${withFieldTone(taxRateTone)} min-w-0 max-w-full`} />
            <p className="mt-1 text-xs text-slate-600">Taxable parts, labor, and travel. A 2.75% Tennessee city is 9.75%.</p>
          </JobField>
          <JobField label="Received" htmlFor="job-paid">
            <input id="job-paid" type="number" min="0" step="0.01" value={paidAmount} onChange={(event) => onPaid(event.target.value)} className={`${withFieldTone(receivedTone)} min-w-0 max-w-full`} />
          </JobField>
          <JobField label="Paid date" htmlFor="job-paid-date">
            <input id="job-paid-date" type="date" value={paidDate} onChange={(event) => onPaidDate(event.target.value)} className={`${withFieldTone(paidDateTone)} min-w-0 max-w-full`} />
          </JobField>
        </div>
      ) : null}
      <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
        {quoted == null ? null : <MoneyFigure label="Quoted" value={money(quoted)} />}
        {cost == null ? null : <MoneyFigure label="Cost so far" value={money(cost)} />}
        {editing ? null : <MoneyFigure label="Paid" value={paid == null ? '—' : money(paid)} />}
        <MoneyFigure label="Balance" value={signedMoney(balance)} emphasis />
      </div>
      {receiptKind === 'deposit' ? (
        <p className="mt-3 text-sm text-slate-700">Deposit received. This job is not paid in full.</p>
      ) : null}
      {booksNote ? <p className="mt-2 text-sm text-slate-700">{booksNote}</p> : null}
    </section>
  );
}

export function JobSection({ title, children }) {
  return (
    <section className="border-t border-slate-200 pt-6 first:border-t-0 first:pt-0">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{title}</h4>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}
