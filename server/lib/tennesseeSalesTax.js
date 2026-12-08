/**
 * Tennessee sales-and-use worksheet for repair of tangible personal property.
 * SLS 450 for periods beginning on or after January 1, 2026. Due the 20th of the next month.
 * State tax is 7%. Local tax is 2.75% at the job's city. Combined, that is 9.75%.
 * Gross sales include cash and credit sales and leave the tax itself out.
 * Accrual uses the completed date. That is the figure to type into TNTAP.
 * Cash uses the paid date and shows what was collected in the same range.
 * Labor and travel are taxable services. A line marked off is an other exemption.
 * A tax-exempt customer (church, school, government) is Schedule A line 4.
 * The bill is exempt. Real-property work still owes use tax on the material cost
 * (qty × paid), because a church exemption does not cover materials the contractor uses.
 * Local tax applies to the first $1,600 of each unit. State single-article tax is
 * 2.75% from $1,600 to $3,200 of that unit. Services are not capped.
 * Above $3,200, only the 7% state tax remains, so tax billed at 9.75% on the
 * whole price is excess tax collected (return line 11).
 * The return is in whole dollars. Invoice detail stays in cents.
 * The CSV is a worksheet. TNTAP does not accept a sales-tax CSV for an in-state dealer.
 */

import { asCalendarDay } from './dateRange.js';
import { serviceJobLines } from './customerWork.js';

export const TN_STATE_RATE = 0.07;
export const TN_LOCAL_RATE = 0.0275;
export const TN_COMBINED_PERCENT = 9.75;
const LOCAL_CAP_DOLLARS = 1600;
const STATE_BAND_TOP_DOLLARS = 3200;
const SALE_STATUSES = new Set(['completed', 'invoiced', 'paid']);

function cents(value) {
  return Math.round((Number(value) || 0) * 100);
}

function dollars(amountCents) {
  return Math.round(Number(amountCents) || 0) / 100;
}

function wholeDollars(amountCents) {
  return Math.round((Number(amountCents) || 0) / 100);
}

function percentOfDollars(amount, numerator, denominator) {
  return Math.round((Number(amount) || 0) * numerator / denominator);
}

function day(value) {
  return asCalendarDay(value);
}

function inRange(value, from, to) {
  if (!value) return false;
  if (from && value < from) return false;
  if (to && value > to) return false;
  return true;
}

function statusOf(job) {
  return String(job?.status || '').trim().toLowerCase();
}

function laborCents(job) {
  const stored = Number(job?.laborPay);
  if (Number.isFinite(stored) && stored > 0) return cents(stored);
  return cents((Number(job?.hoursWorked) || 0) * (Number(job?.hourlyRate) || 0));
}

function lineExtensionCents(line) {
  return cents((Number(line?.quantity) || 0) * (Number(line?.price) || 0));
}

function paymentRatio(job) {
  const due = Number(job?.amountDue) || 0;
  const raw = job?.paidAmount;
  let paid = raw === '' || raw == null ? Number.NaN : Number(raw);
  if (!(paid > 0)) {
    if (statusOf(job) === 'paid' && due > 0) paid = due;
    else return 0;
  }
  if (!(due > 0)) return 1;
  return Math.min(1, paid / due);
}

function accrualDay(job) {
  if (!SALE_STATUSES.has(statusOf(job))) return null;
  return day(job.completedDate) || day(job.paidDate) || day(job.createdAt) || '';
}

function cashDay(job) {
  if (!(paymentRatio(job) > 0)) return null;
  return day(job.paidDate) || day(job.completedDate) || '';
}

function rateLabel(rate) {
  const rounded = Math.round((Number(rate) || 0) * 100) / 100;
  return String(rounded);
}

function cityOf(job) {
  const city = String(job?.siteCity || '').trim();
  return city || 'City missing';
}

/** Unit cost is Paid. Use tax for a church is on that cost, not the price billed. */
function materialUse(line) {
  const quantity = Number(line?.quantity) || 0;
  const unit = Number(line?.paid ?? line?.cost) || 0;
  if (!(quantity > 0) || !(unit > 0)) return { cost: 0, localExcess: 0, stateBand: 0 };
  return {
    cost: cents(quantity * unit),
    localExcess: cents(Math.max(0, unit - LOCAL_CAP_DOLLARS) * quantity),
    stateBand: cents(Math.max(0, Math.min(unit, STATE_BAND_TOP_DOLLARS) - LOCAL_CAP_DOLLARS) * quantity),
  };
}

/** Dollars on one job before a cash allocation. Tax charged is stored on the job. */
export function measureSale(job = {}) {
  const exemptCustomer = job.taxExempt === true;
  let merchandise = 0;
  let exemptLines = 0;
  let contractorUse = 0;
  let localExcess = 0;
  let stateBand = 0;
  (Array.isArray(job.chargeLines) ? job.chargeLines : []).forEach((line) => {
    const extension = lineExtensionCents(line);
    if (exemptCustomer) {
      const used = materialUse(line);
      contractorUse += used.cost;
      localExcess += used.localExcess;
      stateBand += used.stateBand;
    }
    if (line?.taxable === false) {
      exemptLines += extension;
      return;
    }
    merchandise += extension;
    if (exemptCustomer) return;
    const quantity = Number(line?.quantity) || 0;
    const unit = Number(line?.price) || 0;
    localExcess += cents(Math.max(0, unit - LOCAL_CAP_DOLLARS) * quantity);
    stateBand += cents(Math.max(0, Math.min(unit, STATE_BAND_TOP_DOLLARS) - LOCAL_CAP_DOLLARS) * quantity);
  });
  const services = laborCents(job) + cents(job.travelPay);
  const gross = merchandise + exemptLines + services;
  const taxable = exemptCustomer ? contractorUse : merchandise + services;
  const stateTax = Math.round(taxable * 7 / 100);
  const localBase = Math.max(0, taxable - localExcess);
  const localTax = Math.round(localBase * 275 / 10000);
  const singleArticleTax = Math.round(stateBand * 275 / 10000);
  const rate = job.taxRate === '' || job.taxRate == null ? null : Number(job.taxRate);
  return {
    gross,
    exemptNonprofit: exemptCustomer ? gross : 0,
    exemptOther: exemptCustomer ? 0 : exemptLines,
    contractorUse: exemptCustomer ? contractorUse : 0,
    missingMaterialCost: exemptCustomer && (merchandise + exemptLines) > 0 && contractorUse === 0,
    taxable,
    localExcess,
    stateSingleArticleBase: stateBand,
    stateTax,
    localTax,
    singleArticleTax,
    statutoryTax: stateTax + localTax + singleArticleTax,
    chargedTax: cents(job.tax),
    taxRate: Number.isFinite(rate) ? rate : null,
    siteCity: cityOf(job),
    missingCity: !String(job?.siteCity || '').trim(),
  };
}

function share(measured, ratio) {
  if (ratio === 1) return measured;
  const scale = (amount) => Math.round(amount * ratio);
  const stateTax = scale(measured.stateTax);
  const localTax = scale(measured.localTax);
  const singleArticleTax = scale(measured.singleArticleTax);
  return {
    ...measured,
    gross: scale(measured.gross),
    exemptNonprofit: scale(measured.exemptNonprofit),
    exemptOther: scale(measured.exemptOther),
    contractorUse: scale(measured.contractorUse),
    taxable: scale(measured.taxable),
    localExcess: scale(measured.localExcess),
    stateSingleArticleBase: scale(measured.stateSingleArticleBase),
    stateTax,
    localTax,
    singleArticleTax,
    statutoryTax: stateTax + localTax + singleArticleTax,
    chargedTax: scale(measured.chargedTax),
  };
}

function saleRow(job, measured, date) {
  return {
    id: String(job.id || ''),
    customerName: job.customerName || '',
    accountNumber: job.accountNumber || '',
    jobNumber: job.jobNumber || '',
    jobName: job.jobName || '',
    siteCity: measured.siteCity,
    missingCity: measured.missingCity,
    date: date || '',
    status: statusOf(job),
    taxExempt: job.taxExempt === true,
    taxRate: measured.taxRate,
    gross: dollars(measured.gross),
    exempt: dollars(measured.exemptNonprofit + measured.exemptOther),
    contractorUse: dollars(measured.contractorUse),
    taxable: dollars(measured.taxable),
    stateTax: dollars(measured.stateTax),
    localTax: dollars(measured.localTax),
    singleArticleTax: dollars(measured.singleArticleTax),
    statutoryTax: dollars(measured.statutoryTax),
    chargedTax: dollars(measured.chargedTax),
  };
}

function addMeasured(total, measured) {
  total.gross += measured.gross;
  total.exemptNonprofit += measured.exemptNonprofit;
  total.exemptOther += measured.exemptOther;
  total.contractorUse += measured.contractorUse;
  total.taxable += measured.taxable;
  total.localExcess += measured.localExcess;
  total.stateSingleArticleBase += measured.stateSingleArticleBase;
  total.stateTax += measured.stateTax;
  total.localTax += measured.localTax;
  total.singleArticleTax += measured.singleArticleTax;
  total.statutoryTax += measured.statutoryTax;
  total.chargedTax += measured.chargedTax;
}

function emptyTotal() {
  return {
    gross: 0,
    exemptNonprofit: 0,
    exemptOther: 0,
    contractorUse: 0,
    taxable: 0,
    localExcess: 0,
    stateSingleArticleBase: 0,
    stateTax: 0,
    localTax: 0,
    singleArticleTax: 0,
    statutoryTax: 0,
    chargedTax: 0,
  };
}

function viewFromRows(rows) {
  const total = emptyTotal();
  rows.forEach((row) => addMeasured(total, row.measured));
  const excess = Math.max(0, total.chargedTax - total.statutoryTax);
  const shortfall = Math.max(0, total.statutoryTax - total.chargedTax);
  const cities = new Map();
  rows.forEach((row) => {
    const key = row.measured.siteCity;
    if (!cities.has(key)) {
      cities.set(key, {
        city: key,
        missing: row.measured.missingCity,
        gross: 0,
        taxable: 0,
        localTax: 0,
        salesCount: 0,
      });
    }
    const city = cities.get(key);
    city.gross += row.measured.gross;
    city.taxable += row.measured.taxable;
    city.localTax += row.measured.localTax;
    city.salesCount += 1;
  });
  return {
    gross: dollars(total.gross),
    exemptNonprofit: dollars(total.exemptNonprofit),
    exemptOther: dollars(total.exemptOther),
    contractorUse: dollars(total.contractorUse),
    taxable: dollars(total.taxable),
    localExcess: dollars(total.localExcess),
    stateSingleArticleBase: dollars(total.stateSingleArticleBase),
    stateTax: dollars(total.stateTax),
    localTax: dollars(total.localTax),
    singleArticleTax: dollars(total.singleArticleTax),
    statutoryTax: dollars(total.statutoryTax),
    chargedTax: dollars(total.chargedTax),
    excessCollected: dollars(excess),
    shortfall: dollars(shortfall),
    sales: rows.map((row) => row.publicRow),
    cities: [...cities.values()]
      .map((city) => ({
        ...city,
        gross: dollars(city.gross),
        taxable: dollars(city.taxable),
        localTax: dollars(city.localTax),
      }))
      .sort((a, b) => a.city.localeCompare(b.city)),
    totals: total,
  };
}

function dueDateFor(to) {
  const end = day(to);
  if (!end) return null;
  const year = Number(end.slice(0, 4));
  const month = Number(end.slice(5, 7));
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-20`;
}

function returnForm(total) {
  const gross = wholeDollars(total.gross);
  const contractorUse = wholeDollars(total.contractorUse);
  const scheduleA4 = wholeDollars(total.exemptNonprofit);
  const scheduleA9 = wholeDollars(total.exemptOther);
  const scheduleA11 = scheduleA4 + scheduleA9;
  const line5 = gross + contractorUse;
  const line6 = scheduleA11;
  const line7 = line5 - line6;
  const line8 = percentOfDollars(line7, 7, 100);
  const scheduleB4 = wholeDollars(total.localExcess);
  const scheduleB8 = Math.max(0, line7 - scheduleB4);
  const line10 = percentOfDollars(scheduleB8, 275, 10000);
  const scheduleC1 = wholeDollars(total.stateSingleArticleBase);
  const line12 = percentOfDollars(scheduleC1, 275, 10000);
  const chargedWhole = wholeDollars(total.chargedTax);
  const line11 = Math.max(0, chargedWhole - (line8 + line10 + line12));
  const line18 = line8 + line10 + line11 + line12;
  const line = (number, label, amount) => ({ line: number, label, amount });
  return {
    lines: [
      line('1', 'Gross sales, excluding sales tax', gross),
      line('4', 'Material cost used on real property for a tax-exempt customer, such as a church', contractorUse),
      line('6', 'Exempt transactions (Schedule A line 11)', line6),
      line('7', 'State net taxable total', line7),
      line('8', 'State sales tax at 7%', line8),
      line('10', 'Local sales tax at 2.75% (Schedule B)', line10),
      line('11', 'Excess tax collected', line11),
      line('12', 'State single article tax (Schedule C)', line12),
      line('18', 'Total tax due', line18),
      line('23', 'Amount to pay when the return is on time', line18),
    ],
    scheduleA: [
      line('4', 'Sales to government, churches, schools, and other nonprofits', scheduleA4),
      line('9', 'Other exemptions, including lines marked not taxable', scheduleA9),
      line('11', 'Total exemptions', scheduleA11),
    ],
    scheduleB: [
      line('4', 'Amount of each single article over $1,600', scheduleB4),
      line('8', 'Local taxable amount', scheduleB8),
      line('9', 'Local tax at 2.75%', line10),
    ],
    scheduleC: [
      line('1', 'Single article amount from $1,600 through $3,200', scheduleC1),
      line('2', 'State single article tax at 2.75%', line12),
    ],
    totalDue: line18,
  };
}

function warningsFor(accrualRows, undated) {
  const warnings = [];
  const missing = accrualRows.filter((row) => row.measured.missingCity).length;
  if (missing > 0) {
    warnings.push(`${missing} sale${missing === 1 ? '' : 's'} have no city. Local tax is still figured at 2.75%. Enter the job site before filing.`);
  }
  const missingCost = accrualRows.filter((row) => row.measured.missingMaterialCost);
  if (missingCost.length > 0) {
    const names = [...new Set(missingCost.map((row) => row.publicRow.customerName).filter(Boolean))];
    const who = names.length ? names.join(', ') : 'A tax-exempt customer';
    warnings.push(`${who} has no material cost, so use tax on the real-property materials is zero.`);
  }
  if (undated.length > 0) {
    const saleWord = undated.length === 1 ? 'sale has' : 'sales have';
    warnings.push(`${undated.length} completed ${saleWord} no completed date, so they are left out of this month.`);
  }
  const rates = [...new Set(
    accrualRows
      .filter((row) => !row.publicRow.taxExempt && row.measured.taxRate != null)
      .map((row) => rateLabel(row.measured.taxRate))
      .filter((rate) => rate !== String(TN_COMBINED_PERCENT))
  )];
  if (rates.length > 0) {
    warnings.push(`Billed at ${rates.join(', ')}% instead of 9.75%. The return still uses 7% state and 2.75% local.`);
  }
  return warnings;
}

function prepared(job, measured, date) {
  return { measured, publicRow: saleRow(job, measured, date) };
}

/**
 * Monthly worksheet. `jobs` are plain sale records, one per service job.
 * `from` and `to` are YYYY-MM-DD. Accrual is what TNTAP wants.
 */
export function buildTennesseeSalesTax({ jobs = [], from = null, to = null } = {}) {
  const start = day(from) || null;
  const end = day(to) || null;
  const accrualRows = [];
  const cashRows = [];
  const undated = [];

  (Array.isArray(jobs) ? jobs : []).forEach((job) => {
    const full = measureSale(job);
    const accruedOn = accrualDay(job);
    if (accruedOn === '') undated.push(saleRow(job, full, ''));
    if (accruedOn && inRange(accruedOn, start, end)) {
      accrualRows.push(prepared(job, full, accruedOn));
    }
    const paidOn = cashDay(job);
    if (paidOn && inRange(paidOn, start, end)) {
      const ratio = paymentRatio(job);
      cashRows.push(prepared(job, share(full, ratio), paidOn));
    }
  });

  const accrual = viewFromRows(accrualRows);
  const report = {
    kind: 'tennessee-sales-tax',
    stateRate: TN_STATE_RATE,
    localRate: TN_LOCAL_RATE,
    combinedPercent: TN_COMBINED_PERCENT,
    from: start,
    to: end,
    dueDate: dueDateFor(end),
    fileName: `tennessee-sales-tax-${start || 'all'}-to-${end || 'all'}.csv`,
    filingNote: 'Type the whole-dollar return into TNTAP. This worksheet is not a TNTAP upload. In-state sales tax has no CSV import.',
    accrual,
    cash: viewFromRows(cashRows),
    undated,
    warnings: warningsFor(accrualRows, undated),
    return: returnForm(accrual.totals),
  };
  delete accrual.totals;
  delete report.cash.totals;
  return report;
}

/** One sale record per service job, including older part rows folded into lines. */
export function salesFromCustomers(customers = []) {
  return (Array.isArray(customers) ? customers : []).flatMap((customer) => (
    (Array.isArray(customer?.serviceJobs) ? customer.serviceJobs : []).map((job) => ({
      id: String(job?._id || ''),
      customerName: customer?.name || '',
      accountNumber: customer?.accountNumber || '',
      taxExempt: customer?.taxExempt === true,
      jobNumber: job?.jobNumber || '',
      jobName: job?.name || '',
      siteCity: job?.siteCity || '',
      status: job?.status || '',
      completedDate: job?.completedDate || null,
      paidDate: job?.paidDate || null,
      createdAt: job?.createdAt || null,
      hoursWorked: job?.hoursWorked,
      hourlyRate: job?.hourlyRate,
      laborPay: job?.laborPay,
      travelPay: job?.travelPay,
      chargeLines: serviceJobLines(job),
      tax: job?.tax,
      taxRate: job?.taxRate,
      amountDue: job?.amountDue,
      paidAmount: job?.paidAmount,
    }))
  ));
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvLine(cells) {
  return cells.map(csvCell).join(',');
}

/** Worksheet to read while typing the month into TNTAP. Not an upload file. */
export function tennesseeSalesTaxCsv(report = {}) {
  const lines = [
    csvLine(['Tennessee sales and use tax worksheet']),
    csvLine(['Form', 'SLS 450']),
    csvLine(['Period from', report.from || '']),
    csvLine(['Period to', report.to || '']),
    csvLine(['Due', report.dueDate || '']),
    csvLine(['File at', 'https://tntap.tn.gov/eservices']),
    csvLine(['Note', report.filingNote || 'This worksheet is not a TNTAP upload.']),
    '',
    csvLine(['Return', 'Line', 'Description', 'Whole dollars']),
  ];
  (report.return?.lines || []).forEach((row) => {
    lines.push(csvLine(['Return', `Line ${row.line}`, row.label, row.amount]));
  });
  lines.push('', csvLine(['Schedule A', 'Line', 'Description', 'Whole dollars']));
  (report.return?.scheduleA || []).forEach((row) => {
    lines.push(csvLine(['Schedule A', `Line ${row.line}`, row.label, row.amount]));
  });
  lines.push('', csvLine(['Schedule B', 'Line', 'Description', 'Whole dollars']));
  (report.return?.scheduleB || []).forEach((row) => {
    lines.push(csvLine(['Schedule B', `Line ${row.line}`, row.label, row.amount]));
  });
  lines.push('', csvLine(['Schedule C', 'Line', 'Description', 'Whole dollars']));
  (report.return?.scheduleC || []).forEach((row) => {
    lines.push(csvLine(['Schedule C', `Line ${row.line}`, row.label, row.amount]));
  });
  lines.push('', csvLine(['City', 'Sales', 'Gross', 'Taxable', 'Local tax']));
  (report.accrual?.cities || []).forEach((city) => {
    lines.push(csvLine([city.city, city.salesCount, city.gross, city.taxable, city.localTax]));
  });
  lines.push('', csvLine([
    'Accrual sales', 'Date', 'Customer', 'Job', 'City', 'Gross', 'Exempt', 'Taxable', 'Tax charged', 'Tax for the return',
  ]));
  (report.accrual?.sales || []).forEach((sale) => {
    lines.push(csvLine([
      'Accrual',
      sale.date,
      sale.customerName,
      sale.jobNumber,
      sale.siteCity,
      sale.gross,
      sale.exempt,
      sale.taxable,
      sale.chargedTax,
      sale.statutoryTax,
    ]));
  });
  lines.push('', csvLine([
    'Cash collected', 'Date', 'Customer', 'Job', 'City', 'Gross', 'Exempt', 'Taxable', 'Tax charged', 'Tax at 9.75%',
  ]));
  (report.cash?.sales || []).forEach((sale) => {
    lines.push(csvLine([
      'Cash',
      sale.date,
      sale.customerName,
      sale.jobNumber,
      sale.siteCity,
      sale.gross,
      sale.exempt,
      sale.taxable,
      sale.chargedTax,
      sale.statutoryTax,
    ]));
  });
  return `${lines.join('\r\n')}\r\n`;
}
