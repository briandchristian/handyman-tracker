/**
 * Brinks / national-account subcontractor work-order tracker.
 *
 * These are principal tickets (work orders), not Christian Security customer
 * install jobs. Amount due is posted to Job profit: principal labor, travel,
 * and reimbursable parts. Labor cost is hours times the worker's pay rate,
 * snapshotted when the hours are first saved. Labor variance is principal
 * labor minus that cost. A later change to the person's pay rate does not
 * rewrite the ticket.
 *
 * Amount due from the principal:
 *   laborPay (hours * hourlyRate) + travelPay + reimbursable equipment
 *
 * Brinks reconciliation (paid vs work done):
 *   A Brinks receipt records one bulk payment and the date on that receipt.
 *   The receipt splits across one or more work orders. Paid on a ticket is
 *   the sum of the receipts that include it. A ticket with no receipt keeps
 *   the paid amount typed on that ticket. Variance is paid − due
 *   (null until paid is entered). Amount due is not changed by reconciling.
 *
 * A completion/close number from the principal is required before a work
 * order can be marked completed, invoiced, or paid.
 */

export const DEFAULT_PRINCIPAL = 'Brinks';

export const SUBCONTRACTOR_JOB_TYPES = [
  { value: 'install', label: 'Install' },
  { value: 'service', label: 'Service' },
  { value: 'takeover', label: 'Takeover' },
  { value: 'other', label: 'Other' },
];

export const SUBCONTRACTOR_JOB_TYPE_VALUES = SUBCONTRACTOR_JOB_TYPES.map((type) => type.value);

export const SUBCONTRACTOR_STATUSES = [
  { value: 'assigned', label: 'Assigned' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'completed', label: 'Completed' },
  { value: 'invoiced', label: 'Invoiced' },
  { value: 'paid', label: 'Paid' },
];

export const SUBCONTRACTOR_STATUS_VALUES = SUBCONTRACTOR_STATUSES.map((status) => status.value);

export const DEFAULT_SUBCONTRACTOR_STATUS = 'assigned';
export const DEFAULT_SUBCONTRACTOR_JOB_TYPE = 'install';

export const STATUSES_REQUIRING_COMPLETION_NUMBER = ['completed', 'invoiced', 'paid'];

function money(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function asNonNegative(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return money(amount);
}

export function normalizePrincipal(value) {
  const principal = String(value || '').trim();
  return principal || DEFAULT_PRINCIPAL;
}

export function normalizeJobType(value) {
  return String(value || DEFAULT_SUBCONTRACTOR_JOB_TYPE).trim().toLowerCase();
}

export function isKnownJobType(value) {
  return SUBCONTRACTOR_JOB_TYPE_VALUES.includes(normalizeJobType(value));
}

export function normalizeStatus(value) {
  return String(value || DEFAULT_SUBCONTRACTOR_STATUS).trim().toLowerCase();
}

export function isKnownStatus(value) {
  return SUBCONTRACTOR_STATUS_VALUES.includes(normalizeStatus(value));
}

export function requiresCompletionNumber(status) {
  return STATUSES_REQUIRING_COMPLETION_NUMBER.includes(normalizeStatus(status));
}

export function laborPay({ hoursWorked, hourlyRate } = {}) {
  return money(asNonNegative(hoursWorked) * asNonNegative(hourlyRate));
}

/** Company cost of the hours. Null until the worker's pay rate is known. Zero is a known rate. */
export function subcontractorLaborCost({ hoursWorked, laborCostRate } = {}) {
  if (laborCostRate === '' || laborCostRate == null) return null;
  const rate = Number(laborCostRate);
  if (!Number.isFinite(rate) || rate < 0) return null;
  return money(asNonNegative(hoursWorked) * rate);
}

/** Principal labor minus the worker's pay. Null until that pay rate is known. */
export function subcontractorLaborVariance({ hoursWorked, hourlyRate, laborCostRate } = {}) {
  const cost = subcontractorLaborCost({ hoursWorked, laborCostRate });
  if (cost == null) return null;
  return money(laborPay({ hoursWorked, hourlyRate }) - cost);
}

function equipmentUnitCharge(line = {}) {
  const hasSold = !(line.sold === '' || line.sold == null);
  return hasSold ? asNonNegative(line.sold) : asNonNegative(line.cost);
}

export function equipmentLineTotal(line = {}) {
  if (line.reimbursable === false) return 0;
  return money(asNonNegative(line.quantity) * equipmentUnitCharge(line));
}

export function equipmentTotal(lines = []) {
  return money((Array.isArray(lines) ? lines : []).reduce((sum, line) => sum + equipmentLineTotal(line), 0));
}

export function amountDue({ hoursWorked, hourlyRate, travelPay, equipmentLines } = {}) {
  return money(laborPay({ hoursWorked, hourlyRate }) + asNonNegative(travelPay) + equipmentTotal(equipmentLines));
}

/** Paid minus amount due. Null until Brinks paid amount is entered. */
export function reconcileVariance(amountDueValue, paidAmount) {
  if (paidAmount === '' || paidAmount == null) return null;
  const paid = Number(paidAmount);
  if (!Number.isFinite(paid)) return null;
  return money(paid - (Number(amountDueValue) || 0));
}

export function computeWorkOrderTotals(input = {}) {
  const hoursWorked = asNonNegative(input.hoursWorked);
  const hourlyRate = asNonNegative(input.hourlyRate);
  const travel = asNonNegative(input.travelPay);
  const labor = laborPay({ hoursWorked, hourlyRate });
  const equipment = equipmentTotal(input.equipmentLines);
  return {
    hoursWorked,
    hourlyRate,
    travelPay: travel,
    laborPay: labor,
    equipmentTotal: equipment,
    amountDue: money(labor + travel + equipment),
  };
}

function normalizeEquipmentLines(lines) {
  return (Array.isArray(lines) ? lines : [])
    .map((line) => ({
      description: String(line?.description || '').trim(),
      sku: String(line?.sku || '').trim(),
      quantity: asNonNegative(line?.quantity),
      cost: asNonNegative(line?.cost ?? line?.paid),
      ...(line?.sold === '' || line?.sold == null ? {} : { sold: asNonNegative(line.sold) }),
      reimbursable: line?.reimbursable !== false,
    }))
    .filter((line) => line.description || line.sku || line.quantity || line.cost);
}

function optionalDate(value) {
  if (value == null || value === '') return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { error: 'Invalid date' };
  return date;
}

export function validateWorkOrder(input = {}) {
  const workOrderNumber = String(input.workOrderNumber || '').trim();
  if (!workOrderNumber) {
    return { error: 'Work order / ticket number is required' };
  }

  const jobType = normalizeJobType(input.jobType);
  if (!isKnownJobType(jobType)) {
    return { error: 'Invalid job type' };
  }

  const status = normalizeStatus(input.status);
  if (!isKnownStatus(status)) {
    return { error: 'Invalid status' };
  }

  const completionNumber = String(input.completionNumber || '').trim();
  if (requiresCompletionNumber(status) && !completionNumber) {
    return { error: 'Completion / close number is required to mark complete, invoiced, or paid' };
  }

  const hoursWorked = Number(input.hoursWorked === '' || input.hoursWorked == null ? 0 : input.hoursWorked);
  const hourlyRate = Number(input.hourlyRate === '' || input.hourlyRate == null ? 0 : input.hourlyRate);
  const travelPay = Number(input.travelPay === '' || input.travelPay == null ? 0 : input.travelPay);
  if (!Number.isFinite(hoursWorked) || hoursWorked < 0) {
    return { error: 'hoursWorked must be a non-negative number' };
  }
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
    return { error: 'hourlyRate must be a non-negative number' };
  }
  if (!Number.isFinite(travelPay) || travelPay < 0) {
    return { error: 'travelPay must be a non-negative number' };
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

  const equipmentLines = normalizeEquipmentLines(input.equipmentLines);
  const totals = computeWorkOrderTotals({
    hoursWorked,
    hourlyRate,
    travelPay,
    equipmentLines,
  });

  return {
    value: {
      principal: normalizePrincipal(input.principal),
      workOrderNumber,
      completionNumber,
      siteName: String(input.siteName || '').trim(),
      siteAddress: String(input.siteAddress || '').trim(),
      siteCity: String(input.siteCity || '').trim(),
      jobType,
      status,
      scheduledDate,
      completedDate,
      notes: String(input.notes || '').trim(),
      equipmentLines,
      paidAmount,
      paidDate,
      reconciliationNotes: String(input.reconciliationNotes || '').trim(),
      variance: reconcileVariance(totals.amountDue, paidAmount),
      ...totals,
    },
  };
}

export function filterWorkOrdersByStatus(orders = [], status) {
  const wanted = String(status || '').trim();
  if (!wanted) return Array.isArray(orders) ? orders : [];
  const normalized = normalizeStatus(wanted);
  return (Array.isArray(orders) ? orders : []).filter((order) => normalizeStatus(order?.status) === normalized);
}

/** A work order is reconciled once Brinks paid amount has been recorded. */
export function workOrderIsReconciled(order = {}) {
  const paid = order?.paidAmount;
  if (paid === '' || paid == null) return false;
  return Number.isFinite(Number(paid));
}

/** Labor and travel stay off the books until Brinks pays. Equipment does not wait here. */
export function waitingOnPrincipal(order = {}) {
  if (workOrderIsReconciled(order)) return null;
  const waiting = money((Number(order?.laborPay) || 0) + (Number(order?.travelPay) || 0));
  return waiting > 0 ? waiting : null;
}

function labeledChoice(choices, value, normalize) {
  const normalized = normalize(value);
  return choices.find((choice) => choice.value === normalized)?.label || '';
}

function collectSearchText(value, into) {
  if (value == null) return;
  if (Array.isArray(value)) {
    value.forEach((item) => collectSearchText(item, into));
    return;
  }
  if (value instanceof Date) {
    into.push(value.toISOString());
    return;
  }
  if (typeof value === 'object') {
    Object.values(value).forEach((item) => collectSearchText(item, into));
    return;
  }
  into.push(String(value));
}

/**
 * Free-text search across the work order: numbers, site, notes, equipment, and status labels.
 * An empty query keeps every order.
 */
export function searchWorkOrders(orders = [], query = '') {
  const list = Array.isArray(orders) ? orders : [];
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return list;
  return list.filter((order) => {
    const parts = [];
    collectSearchText(order, parts);
    parts.push(labeledChoice(SUBCONTRACTOR_STATUSES, order?.status, normalizeStatus));
    parts.push(labeledChoice(SUBCONTRACTOR_JOB_TYPES, order?.jobType, normalizeJobType));
    return parts.join(' ').toLowerCase().includes(needle);
  });
}

/** Status filter and free-text search together. */
export function filterWorkOrders(orders = [], { status = '', query = '' } = {}) {
  return searchWorkOrders(filterWorkOrdersByStatus(orders, status), query);
}
