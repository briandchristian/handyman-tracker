import { DEFAULT_PROJECT_WORK_TYPE } from '../constants/projectWorkTypes';
import { fieldToneClass, siteForNewJob } from '../../server/lib/jobFields.js';
import {
  DEFAULT_BID_STATUS,
  DEFAULT_SERVICE_JOB_STATUS,
  computeServiceJobTotals,
  suggestedQuotedAmount,
} from '../constants/customerWork';
import { loadJobDraft } from './jobDraft';
import { priceFromCostAndMarkup } from './linePrice';

export const money = (value) =>
  `$${(Number(value) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const signedMoney = (value) => {
  const amount = Number(value) || 0;
  if (amount < 0) return `-${money(Math.abs(amount))}`;
  return money(amount);
};

export function lineHasData(line) {
  return [line?.description, line?.sku, line?.quantity, line?.price, line?.paid]
    .some((value) => String(value ?? '').trim() !== '');
}

export function editableLineIndexes(lines) {
  const open = new Set();
  (Array.isArray(lines) ? lines : []).forEach((line, index) => {
    if (!lineHasData(line)) open.add(index);
  });
  return open;
}

export function lineTitle(line) {
  const description = String(line?.description || '').trim();
  if (description) return description;
  const sku = String(line?.sku || '').trim();
  if (sku) return sku;
  return 'Line';
}

export function lineSummary(line) {
  const parts = [];
  const sku = String(line?.sku || '').trim();
  const description = String(line?.description || '').trim();
  if (sku && sku !== description) parts.push(sku);
  if (String(line?.quantity ?? '').trim() !== '') parts.push(`Qty ${line.quantity}`);
  if (String(line?.price ?? '').trim() !== '') parts.push(money(line.price));
  if (String(line?.paid ?? '').trim() !== '') parts.push(`paid ${money(line.paid)}`);
  return parts.join(' · ');
}

export const toDateInput = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toISOString().slice(0, 10);
};

export const emptyLine = () => ({
  description: '',
  sku: '',
  lineId: '',
  quantity: '',
  price: '',
  paid: '',
  taxable: true,
  inventoryDisposition: '',
  supplierId: '',
  inventoryItemId: '',
});
export const emptyBidLine = () => ({ description: '', sku: '', lineId: '', quantity: '', paid: '', estimate: '' });

export function emptyJob(customer) {
  const site = siteForNewJob(customer, customer?.serviceJobs || []);
  return {
    name: '',
    siteName: site.siteName,
    siteAddress: site.siteAddress,
    siteCity: site.siteCity,
    workType: DEFAULT_PROJECT_WORK_TYPE,
    status: DEFAULT_SERVICE_JOB_STATUS,
    scheduledDate: '',
    completedDate: '',
    hoursWorked: '',
    hourlyRate: '',
    travelPay: '',
    paidAmount: '',
    paidDate: '',
    taxRate: '',
    bidId: '',
    chargeLines: [emptyLine()],
  };
}

export function formLine(line, price) {
  const disposition = line.inventoryDisposition === 'stock' || line.inventoryDisposition === 'used' || line.inventoryDisposition === 'draw'
    ? line.inventoryDisposition
    : (line.inventoryItemId ? 'used' : '');
  const supplierId = line.supplierId?._id || line.supplierId || '';
  const inventoryItemId = line.inventoryItemId?._id || line.inventoryItemId || '';
  return {
    description: line.description || '',
    sku: line.sku || '',
    lineId: line._id ? String(line._id) : (line.lineId ? String(line.lineId) : ''),
    quantity: line.quantity ?? '',
    price: price ?? '',
    paid: line.paid ?? '',
    taxable: line.taxable !== false,
    inventoryDisposition: disposition,
    supplierId: supplierId ? String(supplierId) : '',
    inventoryItemId: inventoryItemId ? String(inventoryItemId) : '',
  };
}

export function linesFromJob(job) {
  const charges = (Array.isArray(job.chargeLines) ? job.chargeLines : [])
    .map((line) => formLine(line, line.price ?? ''));
  const legacy = (Array.isArray(job.parts) ? job.parts : [])
    .map((line) => formLine(line, line.sold ?? ''));
  const lines = [...charges, ...legacy];
  return lines.length ? lines : [emptyLine()];
}

export function editorForPage(customer, jobPage) {
  const jobId = jobPage?.jobId || 'new';
  const record = jobId === 'new'
    ? null
    : (customer.serviceJobs || []).find((job) => String(job._id) === String(jobId)) || null;
  const serverForm = record ? jobFromRecord(record) : emptyJob(customer);
  const draft = loadJobDraft(customer._id, jobId);
  const form = draft?.form || serverForm;
  return {
    form,
    openLines: draft?.openLines
      ? new Set(draft.openLines)
      : editableLineIndexes(form.chargeLines),
    editingJobId: jobId === 'new' ? null : (record?._id || jobId),
    baseline: JSON.stringify(serverForm),
  };
}

export function jobFromRecord(job) {
  return {
    name: job.name || '',
    siteName: job.siteName || '',
    siteAddress: job.siteAddress || '',
    siteCity: job.siteCity || '',
    workType: job.workType || DEFAULT_PROJECT_WORK_TYPE,
    status: job.status || DEFAULT_SERVICE_JOB_STATUS,
    scheduledDate: toDateInput(job.scheduledDate),
    completedDate: toDateInput(job.completedDate),
    hoursWorked: job.hoursWorked ?? '',
    hourlyRate: job.hourlyRate ?? '',
    travelPay: job.travelPay ?? '',
    paidAmount: job.paidAmount ?? '',
    paidDate: toDateInput(job.paidDate),
    taxRate: job.taxRate ?? '',
    bidId: job.bidId || '',
    chargeLines: linesFromJob(job),
  };
}

export const emptyBid = () => ({
  name: '',
  description: '',
  status: DEFAULT_BID_STATUS,
  quotedAmount: 0,
  quotedEdited: false,
  estimatedHours: '',
  hourlyRate: '',
  markupPercent: 30,
  notes: '',
  lines: [emptyBidLine()],
});

export function priceBidLine(line, markupPercent) {
  const price = priceFromCostAndMarkup(line?.paid, markupPercent);
  if (price == null) return line;
  return { ...line, estimate: price };
}

export function bidSuggestedQuote(form) {
  return suggestedQuotedAmount({
    lines: form.lines,
    estimatedHours: form.estimatedHours,
    hourlyRate: form.hourlyRate,
  });
}

export function bidFormWithQuote(prev, patch) {
  const next = { ...prev, ...patch };
  if (prev.quotedEdited || patch.quotedEdited) return next;
  return { ...next, quotedAmount: bidSuggestedQuote(next) };
}

export function bidFormWithLines(prev, lines) {
  return bidFormWithQuote(prev, { lines });
}

export function bidFromRecord(bid) {
  const lines = Array.isArray(bid.lines) && bid.lines.length > 0
    ? bid.lines.map((line) => priceBidLine({
      description: line.description || '',
      sku: line.sku || '',
      lineId: line._id ? String(line._id) : '',
      quantity: line.quantity ?? '',
      paid: line.paid ?? '',
      estimate: line.estimate ?? '',
    }, bid.markupPercent == null || bid.markupPercent === '' ? 30 : bid.markupPercent))
    : [emptyBidLine()];
  const estimatedHours = bid.estimatedHours == null || bid.estimatedHours === ''
    ? ''
    : bid.estimatedHours;
  // A stored zero means the company default should fill when the editor opens.
  const hourlyRate = Number(bid.hourlyRate) > 0 ? bid.hourlyRate : '';
  const suggested = suggestedQuotedAmount({ lines, estimatedHours, hourlyRate });
  const stored = bid.quotedAmount ?? '';
  return {
    name: bid.name || '',
    description: bid.description || '',
    status: bid.status || DEFAULT_BID_STATUS,
    estimatedHours,
    hourlyRate,
    markupPercent: bid.markupPercent == null || bid.markupPercent === '' ? 30 : bid.markupPercent,
    quotedAmount: stored === '' ? suggested : stored,
    quotedEdited: stored !== '' && Number(stored) !== suggested,
    notes: bid.notes || '',
    lines,
  };
}

export const fieldClass = 'field';
export const compactFieldClass = 'w-full p-2 border border-slate-300 rounded bg-white text-slate-900';

export function withFieldTone(tone) {
  const toneClass = fieldToneClass(tone);
  return toneClass ? `${fieldClass} ${toneClass}` : fieldClass;
}

export function cuedCompact(tone) {
  const toneClass = fieldToneClass(tone);
  if (!toneClass) return compactFieldClass;
  return `w-full p-2 border rounded text-slate-900 ${toneClass}`;
}

export function storedAmount(value, fallback) {
  if (value == null || value === '') return fallback;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : fallback;
}

export function jobMoneyFromRecord(job) {
  const computed = computeServiceJobTotals(job);
  const paidRaw = job?.paidAmount;
  const hasPaid = !(paidRaw === '' || paidRaw == null);
  const amountDue = storedAmount(job?.amountDue, computed.amountDue);
  const paid = hasPaid ? (Number(paidRaw) || 0) : null;
  return {
    linesTotal: storedAmount(job?.linesTotal, computed.linesTotal),
    laborPay: storedAmount(job?.laborPay, computed.laborPay),
    travelPay: storedAmount(job?.travelPay, computed.travelPay),
    tax: storedAmount(job?.tax, computed.tax),
    amountDue,
    paid,
    balance: amountDue - (paid || 0),
  };
}
