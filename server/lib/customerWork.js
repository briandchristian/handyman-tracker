/**
 * Customer jobs are single tickets. Each line has a price.
 * Paid is optional and is the cost once the item is bought.
 * Keep in inventory purchases the line onto the shelf. Use on this job purchases it and then uses it.
 * The supplier is who the part was bought from. A price alone stays a charge.
 * Amount due is hours × rate + travel + line prices + sales tax.
 * Sales tax is the job's tax rate on taxable lines, hours, and travel.
 * A Tennessee repair of tangible personal property taxes parts, labor, and mileage.
 * A line marked off stays out. Tax rate stays unset until a rate or tax-exempt zero is chosen.
 * A line is taxable unless it is marked off. Balance is amount due minus what the customer paid.
 * A bid is a separate quote until it is imported into a job. A project only groups tickets.
 * A bid line stores the cost in Paid. The bid's markup percent is the customer price:
 * cost plus that percent, rounded in cents. 30% is the starting markup.
 * A line with no cost keeps its stored estimate. A quoted amount entered by hand is kept.
 * A part added from inventory keeps its part number. The shelf is not drawn until the quote is a job.
 * With none, the quote is the customer price of each line
 * plus estimated hours times the company hourly rate stored on the bid.
 * Estimated hours and that rate are editable on the bid.
 * Job notes are a list. A single saved sentence stays as the first note.
 * Archive a finished bid so it leaves the inventory jump list. Archive a
 * paid job the same way. Restore puts either one back on the working lists.
 */

import { priceFromCostAndMarkup } from './linePrice.js';
import { laborPay, reconcileVariance } from './subcontractorWorkOrders.js';
import { partIdentity, partPaidTotal } from './jobParts.js';
import { PROJECT_WORK_TYPE_VALUES, DEFAULT_PROJECT_WORK_TYPE } from './projectWorkTypes.js';

export const SERVICE_JOB_STATUSES = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'completed', label: 'Completed' },
  { value: 'invoiced', label: 'Invoiced' },
  { value: 'paid', label: 'Paid' },
];

export const SERVICE_JOB_STATUS_VALUES = SERVICE_JOB_STATUSES.map((status) => status.value);
export const DEFAULT_SERVICE_JOB_STATUS = 'scheduled';

/** A record with an archive date is off the working lists until it is restored. */
export function isArchived(record = {}) {
  return Boolean(record?.archivedAt);
}

/** A job can be archived after the ticket is paid. */
export function canArchiveJob(job = {}) {
  return String(job?.status || '').trim().toLowerCase() === 'paid' && !isArchived(job);
}

export function activeRecords(records = []) {
  return (Array.isArray(records) ? records : []).filter((record) => !isArchived(record));
}

export function archivedRecords(records = []) {
  return (Array.isArray(records) ? records : []).filter(isArchived);
}

/** A recorded payment counts as paid even when the ticket status was left on an earlier step. */
/** A job note is one written entry. Older jobs stored that entry as a single string. */
export function normalizeServiceJobNotes(value) {
  if (typeof value === 'string') {
    const text = value.trim();
    return text ? [{ text }] : [];
  }
  if (!Array.isArray(value)) return [];
  return value.flatMap((note) => {
    if (typeof note === 'string') {
      const text = note.trim();
      return text ? [{ text }] : [];
    }
    const text = String(note?.text || '').trim();
    if (!text) return [];
    const entry = { text };
    if (note?._id) entry._id = note._id;
    if (note?.addedAt) entry.addedAt = note.addedAt;
    return [entry];
  });
}

/**
 * Add, edit, or remove one note. A previous single string is kept as the first note.
 * noteId matches a saved id, or the position of a note that has no id yet.
 */
export function changeServiceJobNotes(current, { type, noteId, text } = {}) {
  const notes = normalizeServiceJobNotes(current);
  const trimmed = String(text || '').trim();
  if (type === 'add') {
    if (!trimmed) return { error: 'Note text is required' };
    return { notes: [...notes, { text: trimmed }] };
  }
  const index = notes.findIndex((note, position) => String(note._id ?? position) === String(noteId));
  if (index < 0) return { error: 'Note not found' };
  if (type === 'delete') return { notes: notes.filter((_, position) => position !== index) };
  if (!trimmed) return { error: 'Note text is required' };
  const next = notes.slice();
  next[index] = { ...next[index], text: trimmed };
  return { notes: next };
}

export function serviceJobHasPayment(job = {}) {
  return !(job.paidAmount === '' || job.paidAmount == null);
}

export function serviceJobMatchesStatus(job = {}, statusFilter = '') {
  const wanted = String(statusFilter || '').trim().toLowerCase();
  if (!wanted) return true;
  const status = String(job.status || '').trim().toLowerCase();
  if (wanted === 'paid') return status === 'paid' || serviceJobHasPayment(job);
  return status === wanted;
}

export const BID_STATUSES = [
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Sent' },
  { value: 'revised', label: 'Revised' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'declined', label: 'Declined' },
  { value: 'expired', label: 'Expired' },
];

export const BID_STATUS_VALUES = BID_STATUSES.map((status) => status.value);
export const DEFAULT_BID_STATUS = 'draft';

const RECORD_KIND = { bid: 'B', job: 'J', project: 'P' };
const RECORD_NUMBER_WIDTH = 4;

const WORK_TYPE_ALIASES = {
  install: 'installation',
  consult: 'consultation',
};

function money(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function asNonNegative(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return money(amount);
}

function optionalDate(value) {
  if (value == null || value === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { error: 'Invalid date' };
  return date;
}

function normalizeWorkType(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return DEFAULT_PROJECT_WORK_TYPE;
  const mapped = WORK_TYPE_ALIASES[raw] || raw;
  return PROJECT_WORK_TYPE_VALUES.includes(mapped) ? mapped : null;
}

function normalizeChoice(value, allowed, fallback) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return fallback;
  return allowed.includes(raw) ? raw : null;
}

export function chargeLineTotal(line = {}) {
  return money(asNonNegative(line.quantity) * asNonNegative(line.price));
}

export function linesTotal(lines = []) {
  return money((Array.isArray(lines) ? lines : []).reduce((sum, line) => sum + chargeLineTotal(line), 0));
}

function lineIsTaxable(line) {
  return line?.taxable !== false;
}

/** Sales tax uses line charges that are still taxable. Hours and travel are added in the job total. */
export function taxableLinesTotal(lines = []) {
  return money((Array.isArray(lines) ? lines : []).filter(lineIsTaxable).reduce((sum, line) => sum + chargeLineTotal(line), 0));
}

function blank(value) {
  return value === '' || value == null;
}

/** A SKU or a Paid amount is an inventory item. A price alone is only a charge. */
export function lineTracksInventory(line = {}) {
  if (String(line?.sku || '').trim()) return true;
  const paid = line?.paid ?? line?.cost;
  return !blank(paid);
}

function normalizedJobLine(line = {}, { priceFromSold = false } = {}) {
  const priceRaw = priceFromSold ? line?.sold : (line?.price != null ? line.price : line?.sold);
  const paidRaw = line?.paid ?? line?.cost;
  const hasPaid = !blank(paidRaw);
  const description = String(line?.description || '').trim();
  const sku = String(line?.sku || '').trim();
  const quantity = asNonNegative(line?.quantity);
  const price = blank(priceRaw) ? 0 : asNonNegative(priceRaw);
  if (!description && !sku && !quantity && !price && !hasPaid) return null;
  return {
    description,
    sku,
    quantity,
    price,
    ...(hasPaid ? { paid: asNonNegative(paidRaw) } : {}),
    ...(line?.taxable === false ? { taxable: false } : {}),
    ...(line?.inventoryDisposition === 'stock' || line?.inventoryDisposition === 'used' || line?.inventoryDisposition === 'draw'
      ? { inventoryDisposition: line.inventoryDisposition }
      : {}),
    ...(objectId(line?.supplierId) ? { supplierId: objectId(line.supplierId) } : {}),
    ...(objectId(line?.inventoryItemId) ? { inventoryItemId: objectId(line.inventoryItemId) } : {}),
  };
}

function objectId(value) {
  const id = String(value?._id || value || '').trim();
  return /^[a-f\d]{24}$/i.test(id) ? id : '';
}

/** One list. Older part rows are folded in, using Sold as the price. */
export function normalizeServiceJobLines(input = {}) {
  const charges = (Array.isArray(input.chargeLines) ? input.chargeLines : [])
    .map((line) => normalizedJobLine(line))
    .filter(Boolean);
  const legacy = (Array.isArray(input.parts) ? input.parts : [])
    .map((line) => normalizedJobLine(line, { priceFromSold: true }))
    .filter(Boolean);
  return [...charges, ...legacy];
}

/** Read a saved job, including parts that have not been folded in yet. */
export function serviceJobLines(job = {}) {
  const charges = (Array.isArray(job.chargeLines) ? job.chargeLines : []).map((line) => ({
    description: line?.description || '',
    sku: line?.sku || '',
    quantity: line?.quantity,
    price: line?.price,
    paid: line?.paid,
    ...(line?.taxable === false ? { taxable: false } : {}),
    inventoryDisposition: line?.inventoryDisposition || '',
    supplierId: line?.supplierId || '',
    inventoryItemId: line?.inventoryItemId,
  }));
  const legacy = (Array.isArray(job.parts) ? job.parts : []).map((line) => ({
    description: line?.description || '',
    sku: line?.sku || '',
    quantity: line?.quantity,
    price: line?.sold,
    paid: line?.paid,
    ...(line?.taxable === false ? { taxable: false } : {}),
    inventoryDisposition: line?.inventoryDisposition || '',
    supplierId: line?.supplierId || '',
    inventoryItemId: line?.inventoryItemId,
  }));
  return [...charges, ...legacy];
}

/** Copy inventory ids from the synced rows back onto the job lines. */
export function withInventoryIds(lines = [], synced = []) {
  const ids = new Map();
  (Array.isArray(synced) ? synced : []).forEach((line) => {
    if (!line?.inventoryItemId) return;
    const key = partIdentity(line);
    if (key) ids.set(key, line.inventoryItemId);
  });
  return (Array.isArray(lines) ? lines : []).map((line) => {
    const disposition = line?.inventoryDisposition;
    const tracked = lineTracksInventory(line) || disposition === 'stock' || disposition === 'used' || disposition === 'draw';
    if (!tracked) {
      const rest = { ...line };
      delete rest.inventoryItemId;
      return rest;
    }
    const id = ids.get(partIdentity(line));
    return id ? { ...line, inventoryItemId: id } : line;
  });
}

export function computeServiceJobTotals({ hoursWorked, hourlyRate, travelPay, chargeLines, parts, taxRate } = {}) {
  const lines = normalizeServiceJobLines({ chargeLines, parts });
  const labor = laborPay({ hoursWorked, hourlyRate });
  const travel = asNonNegative(travelPay);
  const charges = linesTotal(lines);
  const taxable = money(taxableLinesTotal(lines) + labor + travel);
  const lineCost = partPaidTotal(lines);
  const rate = asNonNegative(taxRate);
  const tax = money(taxable * (rate / 100));
  return {
    laborPay: labor,
    travelPay: travel,
    linesTotal: charges,
    taxableTotal: taxable,
    taxRate: rate,
    tax,
    lineCost,
    amountDue: money(labor + travel + charges + tax),
  };
}

/** Owed is the sum of amount due. Paid skips a ticket with no payment yet. */
export function customerJobMoney(jobs = []) {
  const list = Array.isArray(jobs) ? jobs : [];
  const owed = money(list.reduce((sum, job) => sum + (Number(job?.amountDue) || 0), 0));
  const paid = money(list.reduce((sum, job) => {
    const amount = job?.paidAmount;
    if (amount === '' || amount == null) return sum;
    return sum + (Number(amount) || 0);
  }, 0));
  return { owed, paid, balance: money(owed - paid) };
}

function readNonNegative(value, label) {
  if (value === '' || value == null) return 0;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    return { error: `${label} must be a non-negative number` };
  }
  return amount;
}

export function validateServiceJob(input = {}) {
  const name = String(input.name || '').trim();
  if (!name) return { error: 'Job name is required' };

  const workType = normalizeWorkType(input.workType);
  if (!workType) return { error: 'Invalid work type' };

  const status = normalizeChoice(input.status, SERVICE_JOB_STATUS_VALUES, DEFAULT_SERVICE_JOB_STATUS);
  if (!status) return { error: 'Invalid status' };

  const hoursWorked = readNonNegative(input.hoursWorked, 'hoursWorked');
  if (hoursWorked?.error) return hoursWorked;
  const hourlyRate = readNonNegative(input.hourlyRate, 'hourlyRate');
  if (hourlyRate?.error) return hourlyRate;
  const travelPay = readNonNegative(input.travelPay, 'travelPay');
  if (travelPay?.error) return travelPay;
  const taxRaw = input.taxRate;
  const taxUnset = taxRaw === '' || taxRaw == null;
  let taxRate = null;
  if (!taxUnset) {
    const amount = Number(taxRaw);
    if (!Number.isFinite(amount) || amount < 0) {
      return { error: 'taxRate must be a non-negative number' };
    }
    taxRate = money(amount);
  }

  const paidRaw = input.paidAmount;
  const hasPaid = !(paidRaw === '' || paidRaw == null);
  const paidAmount = hasPaid ? Number(paidRaw) : null;
  if (hasPaid && (!Number.isFinite(paidAmount) || paidAmount < 0)) {
    return { error: 'paidAmount must be a non-negative number' };
  }

  const scheduledDate = optionalDate(input.scheduledDate);
  if (scheduledDate?.error) return { error: scheduledDate.error };
  const completedDate = optionalDate(input.completedDate);
  if (completedDate?.error) return { error: completedDate.error };
  const paidDate = optionalDate(input.paidDate);
  if (paidDate?.error) return { error: paidDate.error };

  const chargeLines = normalizeServiceJobLines(input);
  const totals = computeServiceJobTotals({
    hoursWorked,
    hourlyRate,
    travelPay,
    chargeLines,
    taxRate: taxRate ?? 0,
  });

  const value = {
    name,
    siteName: String(input.siteName || '').trim(),
    siteAddress: String(input.siteAddress || '').trim(),
    siteCity: String(input.siteCity || '').trim(),
    workType,
    status,
    scheduledDate,
    completedDate,
    chargeLines,
    parts: [],
    paidAmount,
    paidDate,
    variance: reconcileVariance(totals.amountDue, paidAmount),
    planId: String(input.planId || '').trim(),
    bidId: String(input.bidId || '').trim(),
    hoursWorked: asNonNegative(hoursWorked),
    hourlyRate: asNonNegative(hourlyRate),
    ...totals,
    // Keep unset tax distinct from an explicit tax-exempt zero.
    taxRate,
  };
  if (Object.prototype.hasOwnProperty.call(input, 'notes')) {
    value.notes = normalizeServiceJobNotes(input.notes);
  }
  return { value };
}

export const DEFAULT_BID_MARKUP_PERCENT = 30;

/**
 * Cost plus the bid markup is the customer price. A line with no cost keeps
 * the estimate already stored, so an older quote is not rewritten.
 */
function normalizeBidLines(lines, markupPercent) {
  const normalized = [];
  for (const line of Array.isArray(lines) ? lines : []) {
    const description = String(line?.description || '').trim();
    const sku = String(line?.sku || '').trim();
    const quantity = asNonNegative(line?.quantity);
    const paidBlank = line?.paid === '' || line?.paid == null;
    let paid;
    if (!paidBlank) {
      const amount = Number(line.paid);
      if (!Number.isFinite(amount) || amount < 0) {
        return { error: 'Line paid must be a non-negative number' };
      }
      paid = money(amount);
    }
    const markedUp = paidBlank ? null : priceFromCostAndMarkup(paid, markupPercent);
    const estimate = markedUp == null ? asNonNegative(line?.estimate) : markedUp;
    if (!description && !sku && !quantity && !estimate && paidBlank) continue;
    const stored = { description, quantity, estimate };
    if (sku) stored.sku = sku;
    if (!paidBlank) stored.paid = paid;
    normalized.push(stored);
  }
  return { lines: normalized };
}

function bidLinesTotal(lines = []) {
  return money((Array.isArray(lines) ? lines : []).reduce((sum, line) => (
    sum + money(asNonNegative(line.quantity) * asNonNegative(line.estimate))
  ), 0));
}

/** Labor on a bid is estimated hours times the company hourly rate stored on that bid. */
export function bidLaborAmount({ estimatedHours = 0, hourlyRate = 0 } = {}) {
  return money(asNonNegative(estimatedHours) * asNonNegative(hourlyRate));
}

/** Quote starts as line estimates plus bid labor unless a quoted amount is typed. */
export function suggestedQuotedAmount({ lines = [], estimatedHours = 0, hourlyRate = 0 } = {}) {
  return money(bidLinesTotal(lines) + bidLaborAmount({ estimatedHours, hourlyRate }));
}

/**
 * Copy a quote onto a new job. Bid lines become job lines at the customer price.
 * The line cost comes along when the bid stored one. A quote with no cost
 * leaves Paid blank, so inventory waits until a cost or SKU is added.
 * A lump-sum quote with no lines becomes one line for the quoted amount.
 * The bid's company hourly rate comes along; estimated hours stay on the bid.
 * Tax rate stays unset so staff still choose exempt or a rate.
 */
export function jobDraftFromBid(bid = {}) {
  const lines = (Array.isArray(bid.lines) ? bid.lines : [])
    .map((line) => {
      const charge = {
        description: String(line?.description || '').trim(),
        quantity: Number(line?.quantity) || 0,
        price: Number(line?.estimate) || 0,
      };
      const sku = String(line?.sku || '').trim();
      if (sku) charge.sku = sku;
      const paidBlank = line?.paid === '' || line?.paid == null;
      if (!paidBlank && Number.isFinite(Number(line.paid))) charge.paid = money(line.paid);
      return charge;
    })
    .filter((line) => line.description || line.quantity || line.price || line.paid);
  const quoted = Number(bid.quotedAmount);
  const name = String(bid.name || '').trim();
  const chargeLines = lines.length
    ? lines
    : (Number.isFinite(quoted) && quoted > 0
      ? [{ description: name || 'Bid', quantity: 1, price: quoted }]
      : []);
  const rate = Number(bid.hourlyRate);
  return {
    name,
    notes: normalizeServiceJobNotes(bid.description),
    planId: String(bid.planId || ''),
    bidId: bid._id ? String(bid._id) : '',
    workType: DEFAULT_PROJECT_WORK_TYPE,
    status: DEFAULT_SERVICE_JOB_STATUS,
    hoursWorked: 0,
    hourlyRate: Number.isFinite(rate) && rate >= 0 ? money(rate) : 0,
    travelPay: 0,
    taxRate: null,
    paidAmount: null,
    chargeLines,
    parts: [],
  };
}

export function validateBid(input = {}) {
  const name = String(input.name || '').trim();
  if (!name) return { error: 'Bid name is required' };

  const status = normalizeChoice(input.status, BID_STATUS_VALUES, DEFAULT_BID_STATUS);
  if (!status) return { error: 'Invalid bid status' };

  const hoursRaw = input.estimatedHours;
  const hoursBlank = hoursRaw === '' || hoursRaw == null;
  let estimatedHours = 0;
  if (!hoursBlank) {
    const hours = Number(hoursRaw);
    if (!Number.isFinite(hours) || hours < 0) {
      return { error: 'Estimated hours must be a non-negative number' };
    }
    estimatedHours = money(hours);
  }

  const rateRaw = input.hourlyRate;
  const rateBlank = rateRaw === '' || rateRaw == null;
  let hourlyRate = 0;
  if (!rateBlank) {
    const rate = Number(rateRaw);
    if (!Number.isFinite(rate) || rate < 0) {
      return { error: 'Hourly rate must be a non-negative number' };
    }
    hourlyRate = money(rate);
  }

  const markupRaw = input.markupPercent;
  const markupBlank = markupRaw === '' || markupRaw == null;
  let markupPercent = DEFAULT_BID_MARKUP_PERCENT;
  if (!markupBlank) {
    const markup = Number(markupRaw);
    if (!Number.isFinite(markup) || markup < 0) {
      return { error: 'Markup must be a non-negative number' };
    }
    markupPercent = money(markup);
  }

  const normalized = normalizeBidLines(input.lines, markupPercent);
  if (normalized.error) return { error: normalized.error };
  const lines = normalized.lines;
  const total = bidLinesTotal(lines);
  const rawQuote = input.quotedAmount;
  const quoteBlank = rawQuote === '' || rawQuote == null;
  let quotedAmount = suggestedQuotedAmount({ lines, estimatedHours, hourlyRate });
  if (!quoteBlank) {
    const amount = Number(rawQuote);
    if (!Number.isFinite(amount) || amount < 0) {
      return { error: 'Quoted amount must be a non-negative number' };
    }
    quotedAmount = money(amount);
  }

  return {
    value: {
      name,
      description: String(input.description || '').trim(),
      status,
      notes: String(input.notes || '').trim(),
      planId: String(input.planId || '').trim(),
      lines,
      linesTotal: total,
      markupPercent,
      estimatedHours,
      hourlyRate,
      quotedAmount,
    },
  };
}

export function validatePlan(input = {}) {
  const name = String(input.name || '').trim();
  if (!name) return { error: 'Project name is required' };
  const targetDate = optionalDate(input.targetDate);
  if (targetDate?.error) return { error: targetDate.error };
  return {
    value: {
      name,
      description: String(input.description || '').trim(),
      targetDate,
    },
  };
}

/**
 * A-1001-J0001, A-1001-B0001, and A-1001-P0001.
 * The sequence belongs to that customer and that kind. Staff do not type it.
 */
export function nextCustomerRecordNumber(accountNumber, kind, existing = []) {
  const account = String(accountNumber || '').trim();
  if (!account) return { error: 'Customer account number is required' };
  const letter = RECORD_KIND[kind];
  if (!letter) return { error: 'Invalid record kind' };
  const escaped = account.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escaped}-${letter}(\\d+)$`, 'i');
  let max = 0;
  for (const value of existing) {
    const match = String(value || '').trim().match(pattern);
    if (!match) continue;
    const parsed = Number(match[1]);
    if (parsed > max) max = parsed;
  }
  return { value: `${account}-${letter}${String(max + 1).padStart(RECORD_NUMBER_WIDTH, '0')}` };
}

export function planRollup(planId, { jobs = [], bids = [] } = {}) {
  const id = String(planId || '');
  const attachedJobs = (Array.isArray(jobs) ? jobs : []).filter((job) => String(job?.planId || '') === id);
  const attachedBids = (Array.isArray(bids) ? bids : []).filter((bid) => String(bid?.planId || '') === id);
  const paid = attachedJobs.reduce((sum, job) => {
    if (job?.paidAmount == null || job.paidAmount === '') return sum;
    return sum + (Number(job.paidAmount) || 0);
  }, 0);
  return {
    jobCount: attachedJobs.length,
    bidCount: attachedBids.length,
    amountDue: money(attachedJobs.reduce((sum, job) => sum + (Number(job.amountDue) || 0), 0)),
    paid: money(paid),
    quoted: money(attachedBids.reduce((sum, bid) => sum + (Number(bid.quotedAmount) || 0), 0)),
  };
}

/** Part cost on the ticket. A price with no paid amount is only a charge. */
export function materialCostOnJob(job = {}) {
  return partPaidTotal(serviceJobLines(job).filter(lineTracksInventory));
}

/**
 * none: nothing received.
 * deposit: a partial receipt. The job is not paid in full.
 * paid: the status is paid, or the receipt covers the bill.
 * A recorded payment still recognizes the full bill in accounting.
 */
export function customerReceipt(job = {}) {
  const raw = job?.paidAmount;
  const status = String(job?.status || '').trim().toLowerCase();
  if (raw === '' || raw == null) {
    return { kind: status === 'paid' ? 'paid' : 'none', amount: null };
  }
  const amount = Number(raw) || 0;
  const due = Number(job?.amountDue) || 0;
  if (status === 'paid' || (due > 0 && amount + 0.009 >= due)) {
    return { kind: 'paid', amount };
  }
  if (amount > 0) return { kind: 'deposit', amount };
  return { kind: 'none', amount };
}

/**
 * While a ticket is scheduled, accounting posts part prices only.
 * A payment recognizes the whole bill, so say that instead.
 */
export function jobBooksNote(job = {}) {
  const status = String(job?.status || '').trim().toLowerCase();
  const closed = status === 'completed' || status === 'invoiced' || status === 'paid';
  if (!closed && customerReceipt(job).kind === 'deposit') {
    return 'Accounting counts the full bill because a payment is recorded.';
  }
  if (closed || serviceJobHasPayment(job)) return '';
  const tracked = serviceJobLines(job).filter(lineTracksInventory);
  if (!tracked.length) return '';
  return 'Accounting counts part prices only until this job is completed.';
}
