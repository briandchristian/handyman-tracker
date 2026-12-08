/**
 * Monthly Tennessee sales tax for repair of tangible personal property.
 * Accrual figures are what get typed into TNTAP. Cash is what customers paid in the same dates.
 * State tax is 7%. Local tax is 2.75% at the job city. The worksheet download is not a TNTAP upload.
 */
import { tennesseeSalesTaxCsv } from '../../server/lib/tennesseeSalesTax.js';
import SectionToggle from './SectionToggle';

const money = (value) =>
  `$${(Number(value) || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const whole = (value) =>
  `$${Math.round(Number(value) || 0).toLocaleString('en-US')}`;

function downloadWorksheet(report) {
  const csv = tennesseeSalesTaxCsv(report);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = report.fileName || 'tennessee-sales-tax.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function LineTable({ rows }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((row) => (
          <tr key={row.line} className="border-t border-slate-200">
            <td className="py-1 pr-3 text-slate-600 whitespace-nowrap">Line {row.line}</td>
            <td className="py-1 pr-3">{row.label}</td>
            <td className="py-1 text-right font-medium">{whole(row.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function TennesseeSalesTax({ report }) {
  if (!report || report.kind !== 'tennessee-sales-tax') return null;
  const accrual = report.accrual || {};
  const cash = report.cash || {};
  const form = report.return || {};
  const sales = Array.isArray(accrual.sales) ? accrual.sales : [];

  return (
    <section className="card-surface p-4 mb-6" aria-label="Tennessee sales tax">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-xl font-bold">Tennessee sales tax</h2>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            Repair of tangible personal property. State tax is 7% and local tax is 2.75% at the job city,
            9.75% combined. Gross sales leave the tax out and include unpaid invoices.
            A church or other tax-exempt customer is not charged sales tax, and that bill is deducted on Schedule A.
            Real-property work for that customer still owes use tax on the material cost, which is return line 4.
            Type the whole-dollar accrual amounts into TNTAP by {report.dueDate || 'the 20th'}.
            The download is a worksheet, not a file TNTAP accepts.
          </p>
        </div>
        <button type="button" className="btn-staff shrink-0" onClick={() => downloadWorksheet(report)}>
          Download worksheet
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 my-4">
        <div className="rounded-xl border border-slate-200 p-3">
          <p className="text-sm text-slate-600">Type into TNTAP</p>
          <p className="text-2xl font-bold">{whole(form.totalDue)}</p>
          <p className="text-sm text-slate-600 mt-1">Accrual tax due, whole dollars</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3">
          <p className="text-sm text-slate-600">Cash collected</p>
          <p className="text-2xl font-bold">{money(cash.chargedTax)}</p>
          <p className="text-sm text-slate-600 mt-1">Tax on payments in this range</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-3">
          <p className="text-sm text-slate-600">Charged on accrual invoices</p>
          <p className="text-2xl font-bold">{money(accrual.chargedTax)}</p>
          <p className="text-sm text-slate-600 mt-1">
            Return calculates {money(accrual.statutoryTax)}
            {(accrual.shortfall || 0) > 0 ? ` · short ${money(accrual.shortfall)}` : ''}
            {(accrual.excessCollected || 0) > 0 ? ` · excess ${money(accrual.excessCollected)}` : ''}
          </p>
        </div>
      </div>

      {(report.warnings || []).length > 0 ? (
        <ul className="mb-4 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
          {report.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div>
          <h3 className="font-semibold mb-2">SLS 450</h3>
          <LineTable rows={form.lines || []} />
        </div>
        <div className="space-y-4">
          <div>
            <h3 className="font-semibold mb-2">Schedule A — exemptions</h3>
            <LineTable rows={form.scheduleA || []} />
          </div>
          <div>
            <h3 className="font-semibold mb-2">Schedule B — local tax</h3>
            <LineTable rows={form.scheduleB || []} />
          </div>
          <div>
            <h3 className="font-semibold mb-2">Schedule C — single article</h3>
            <LineTable rows={form.scheduleC || []} />
          </div>
        </div>
      </div>

      <SectionToggle title="Sales in this month" nested className="mt-4">
        <p className="text-sm text-slate-600 mb-3">
          Accrual sales are the ones on the return. A payment in this range for an earlier sale is in cash collected above.
        </p>
        {sales.length === 0 ? (
          <p className="text-sm text-slate-600">No completed sales in this range.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-600">
                  <th className="py-1 pr-3">Date</th>
                  <th className="py-1 pr-3">Customer</th>
                  <th className="py-1 pr-3">Job</th>
                  <th className="py-1 pr-3">City</th>
                  <th className="py-1 pr-3 text-right">Taxable</th>
                  <th className="py-1 pr-3 text-right">Charged</th>
                  <th className="py-1 text-right">Return</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((sale) => (
                  <tr key={sale.id || `${sale.jobNumber}-${sale.date}`} className="border-t border-slate-200">
                    <td className="py-1 pr-3 whitespace-nowrap">{sale.date}</td>
                    <td className="py-1 pr-3">{sale.customerName}</td>
                    <td className="py-1 pr-3">{sale.jobNumber}</td>
                    <td className="py-1 pr-3">{sale.siteCity}</td>
                    <td className="py-1 pr-3 text-right">{money(sale.taxable)}</td>
                    <td className="py-1 pr-3 text-right">{money(sale.chargedTax)}</td>
                    <td className="py-1 text-right">{money(sale.statutoryTax)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(accrual.cities || []).length > 0 ? (
          <p className="text-sm text-slate-600 mt-3">
            {(accrual.cities || []).map((city) => (
              `${city.city}: ${money(city.taxable)} taxable`
            )).join(' · ')}
          </p>
        ) : null}
      </SectionToggle>
    </section>
  );
}
