/**
 * Red means the job needs that value now.
 * Yellow means the step is not completed yet.
 * Green means the value is filled in and that step is done.
 * An unused blank line is left alone. A started line stays yellow until
 * description, quantity, price, SKU, and line paid are filled, then green.
 * Price is yellow when blank or zero. A positive price is green.
 * Line paid is yellow when blank and green when entered (including zero).
 * A supplier is yellow when the line is being purchased and none is chosen.
 * A scheduled job needs a date. A completed, invoiced, or paid job needs a
 * completed date. Invoiced and paid need the amount received. Paid needs the
 * paid date. A customer labor rate is missing once the job has a name or a line.
 * An unset tax rate is yellow until the job is closed, then red. Zero means
 * tax exempt and is green. A positive rate is green.
 * A new job copies the customer's one saved site. A blank site field is yellow
 * until the job is started, then red. A filled site field is green.
 * Hours are yellow until the work is completed, then red until a time entry
 * is logged, then green. A project bill is missing once the project is
 * completed or billed. A material cost is missing when the line is on the job
 * and Paid was left blank.
 */

export const MISSING_FIELD_CLASS = 'bg-red-100 border-red-300';
export const INCOMPLETE_FIELD_CLASS = 'bg-yellow-100 border-yellow-300';
export const POPULATED_FIELD_CLASS = 'bg-emerald-200 border-emerald-600';

/** Red, yellow, or green for one workflow step. A string or { missing, incomplete, populated }. */
export function fieldToneClass(tone = '') {
  const name = typeof tone === 'string'
    ? tone
    : tone?.missing
      ? 'missing'
      : tone?.incomplete
        ? 'incomplete'
        : (tone?.populated || tone?.done)
          ? 'done'
          : '';
  if (name === 'missing') return MISSING_FIELD_CLASS;
  if (name === 'incomplete') return INCOMPLETE_FIELD_CLASS;
  if (name === 'done' || name === 'populated') return POPULATED_FIELD_CLASS;
  return '';
}

export function hasFieldValue(value) {
  return !(value == null || String(value).trim() === '');
}

function siteText(value) {
  return String(value || '').trim();
}

/** Distinct sites already saved on this customer's jobs. */
export function knownSites(jobs = []) {
  const sites = [];
  (Array.isArray(jobs) ? jobs : []).forEach((job) => {
    const site = {
      siteName: siteText(job?.siteName),
      siteAddress: siteText(job?.siteAddress),
      siteCity: siteText(job?.siteCity),
    };
    if (!site.siteName && !site.siteAddress && !site.siteCity) return;
    const key = [site.siteName, site.siteAddress, site.siteCity].join('|').toLowerCase();
    if (sites.some((item) => [item.siteName, item.siteAddress, item.siteCity].join('|').toLowerCase() === key)) return;
    sites.push(site);
  });
  return sites;
}

export function siteKey(site = {}) {
  return [site.siteName, site.siteAddress, site.siteCity].map(siteText).join('|').toLowerCase();
}

export function siteLabel(site = {}) {
  return [site.siteName, site.siteAddress, site.siteCity].map(siteText).filter(Boolean).join(' · ') || 'Site';
}

/**
 * One saved site is copied onto the new job.
 * Several sites stay blank until one is chosen.
 * No saved site uses the customer address for the street only.
 */
export function siteForNewJob(customer = {}, jobs = []) {
  const sites = knownSites(jobs);
  if (sites.length === 1) return { ...sites[0], sites };
  return {
    siteName: '',
    siteAddress: sites.length === 0 ? siteText(customer.address) : '',
    siteCity: '',
    sites,
  };
}

function blank(value) {
  return value == null || String(value).trim() === '';
}

function lineStarted(line = {}) {
  return !blank(line.description) || !blank(line.sku) || !blank(line.price) || !blank(line.paid);
}

/** Gaps on a started line. Blank unused lines have none. */
function linePertinentGaps(line = {}) {
  if (!lineStarted(line)) {
    return {
      description: false,
      quantity: false,
      price: false,
      paid: false,
      sku: false,
      supplier: false,
    };
  }
  const buying = line.inventoryDisposition === 'stock' || line.inventoryDisposition === 'used';
  const quantity = Number(line.quantity);
  const price = Number(line.price);
  return {
    description: blank(line.description),
    quantity: blank(line.quantity) || !Number.isFinite(quantity) || quantity <= 0,
    price: blank(line.price) || !Number.isFinite(price) || price <= 0,
    paid: blank(line.paid),
    sku: blank(line.sku),
    supplier: buying && blank(line.supplierId),
  };
}

export function lineNeedsAttention(line = {}) {
  const gaps = linePertinentGaps(line);
  return {
    description: gaps.description,
    quantity: gaps.quantity,
    price: gaps.price,
    paid: gaps.paid,
    supplier: gaps.supplier,
  };
}

export function lineCardNeedsAttention(line = {}) {
  return Object.values(linePertinentGaps(line)).some(Boolean);
}

export function lineFieldTone(line = {}, field) {
  if (!lineStarted(line)) return 'neutral';
  const buying = line.inventoryDisposition === 'stock' || line.inventoryDisposition === 'used';
  if (field === 'supplier' && !buying) return 'neutral';
  const gaps = linePertinentGaps(line);
  if (gaps[field]) return 'incomplete';
  if (field === 'quantity') return Number(line.quantity) > 0 ? 'done' : 'incomplete';
  if (field === 'price') return Number(line.price) > 0 ? 'done' : 'incomplete';
  if (field === 'supplier') return hasFieldValue(line.supplierId) ? 'done' : 'neutral';
  if (field === 'paid' || field === 'sku' || field === 'description') {
    return hasFieldValue(line[field]) ? 'done' : 'incomplete';
  }
  return hasFieldValue(line[field]) ? 'done' : 'neutral';
}

export function lineCardTone(line = {}) {
  if (!lineStarted(line)) return 'neutral';
  if (lineCardNeedsAttention(line)) return 'incomplete';
  return 'done';
}

function stepTone(filled, dueNow) {
  if (filled) return 'done';
  return dueNow ? 'missing' : 'incomplete';
}

export function serviceJobFieldTones(job = {}, { timeEntryCount = 0 } = {}) {
  const status = String(job.status || '').trim().toLowerCase();
  const started = !blank(job.name) || (Array.isArray(job.chargeLines) ? job.chargeLines : []).some(lineStarted);
  const closed = status === 'completed' || status === 'invoiced' || status === 'paid';
  const hoursLogged = Number(timeEntryCount) > 0;
  return {
    name: blank(job.name) ? 'missing' : 'done',
    laborRate: !started && blank(job.hourlyRate) ? 'neutral' : (blank(job.hourlyRate) ? 'missing' : 'done'),
    scheduledDate: stepTone(hasFieldValue(job.scheduledDate), status === 'scheduled' || closed),
    completedDate: stepTone(hasFieldValue(job.completedDate), closed),
    received: stepTone(hasFieldValue(job.paidAmount), status === 'invoiced' || status === 'paid'),
    paidDate: stepTone(hasFieldValue(job.paidDate), status === 'paid'),
    taxRate: blank(job.taxRate)
      ? (closed ? 'missing' : 'incomplete')
      : 'done',
    siteName: hasFieldValue(job.siteName) ? 'done' : (started ? 'missing' : 'incomplete'),
    siteAddress: hasFieldValue(job.siteAddress) ? 'done' : (started ? 'missing' : 'incomplete'),
    siteCity: hasFieldValue(job.siteCity) ? 'done' : (started ? 'missing' : 'incomplete'),
    time: hoursLogged ? 'done' : (closed ? 'missing' : 'incomplete'),
    travel: knownNumber(job.travelPay) ? 'done' : 'incomplete',
  };
}

function knownNumber(value) {
  if (value === '' || value == null) return false;
  const amount = Number(value);
  return Number.isFinite(amount);
}

export function chargeLineTones(line = {}) {
  return {
    description: lineFieldTone(line, 'description'),
    quantity: lineFieldTone(line, 'quantity'),
    price: lineFieldTone(line, 'price'),
    paid: lineFieldTone(line, 'paid'),
    supplier: lineFieldTone(line, 'supplier'),
    sku: lineFieldTone(line, 'sku'),
  };
}

export function bidLineTones(line = {}) {
  const started = hasFieldValue(line?.description)
    || knownNumber(line?.paid)
    || knownNumber(line?.estimate)
    || Number(line?.quantity) > 0;
  if (!started) {
    return { description: 'neutral', quantity: 'neutral', paid: 'neutral', estimate: 'neutral' };
  }
  const quantity = Number(line.quantity);
  return {
    description: hasFieldValue(line.description) ? 'done' : 'missing',
    quantity: Number.isFinite(quantity) && quantity > 0 ? 'done' : 'missing',
    paid: knownNumber(line.paid) ? 'done' : 'missing',
    estimate: knownNumber(line.estimate) ? 'done' : 'missing',
  };
}

export function bidFieldTones(bid = {}) {
  const lines = Array.isArray(bid.lines) ? bid.lines : [];
  const started = hasFieldValue(bid.name) || lines.some((line) => bidLineTones(line).description !== 'neutral');
  const quoted = Number(bid.quotedAmount);
  const hours = Number(bid.estimatedHours);
  const hasLabor = (Number.isFinite(hours) && hours > 0) || knownNumber(bid.hourlyRate);
  return {
    name: hasFieldValue(bid.name) ? 'done' : 'missing',
    description: hasFieldValue(bid.description) ? 'done' : 'incomplete',
    quoted: (Number.isFinite(quoted) && quoted > 0)
      || lines.some((line) => Number(line.quantity) > 0 && knownNumber(line.estimate))
      || hasLabor
      ? 'done'
      : (started ? 'missing' : 'incomplete'),
    estimatedHours: Number.isFinite(hours) && hours > 0 ? 'done' : 'incomplete',
    hourlyRate: knownNumber(bid.hourlyRate) ? 'done' : (hasLabor || started ? 'missing' : 'incomplete'),
    markup: knownNumber(bid.markupPercent) ? 'done' : (started ? 'missing' : 'incomplete'),
    lines: lines.map(bidLineTones),
  };
}

export function equipmentLineTones(line = {}) {
  const started = hasFieldValue(line?.description) || hasFieldValue(line?.sku)
    || knownNumber(line?.cost) || Number(line?.quantity) > 0;
  if (!started) {
    return { description: 'neutral', sku: 'neutral', quantity: 'neutral', cost: 'neutral', sold: 'neutral' };
  }
  const soldKnown = knownNumber(line.sold);
  return {
    description: hasFieldValue(line.description) ? 'done' : 'missing',
    sku: hasFieldValue(line.sku) ? 'done' : 'incomplete',
    quantity: Number(line.quantity) > 0 ? 'done' : 'missing',
    cost: knownNumber(line.cost) ? 'done' : 'missing',
    sold: soldKnown ? 'done' : (line.reimbursable === false ? 'incomplete' : 'missing'),
  };
}

export function subcontractorFieldTones(order = {}) {
  const status = String(order.status || 'assigned').trim().toLowerCase();
  const scheduledOrLater = ['scheduled', 'completed', 'invoiced', 'paid'].includes(status);
  const closed = ['completed', 'invoiced', 'paid'].includes(status);
  const paid = status === 'paid';
  const identified = hasFieldValue(order.workOrderNumber) || hasFieldValue(order.principal);
  const siteTone = (value) => (hasFieldValue(value) ? 'done' : (identified ? 'missing' : 'incomplete'));
  return {
    principal: hasFieldValue(order.principal) ? 'done' : 'missing',
    workOrderNumber: hasFieldValue(order.workOrderNumber) ? 'done' : 'missing',
    completionNumber: hasFieldValue(order.completionNumber) ? 'done' : (closed ? 'missing' : 'incomplete'),
    siteName: siteTone(order.siteName),
    siteAddress: siteTone(order.siteAddress),
    siteCity: siteTone(order.siteCity),
    scheduledDate: hasFieldValue(order.scheduledDate) ? 'done' : (scheduledOrLater ? 'missing' : 'incomplete'),
    completedDate: hasFieldValue(order.completedDate) ? 'done' : (closed ? 'missing' : 'incomplete'),
    hours: Number(order.hoursWorked) > 0 ? 'done' : (closed ? 'missing' : 'incomplete'),
    hourlyRate: knownNumber(order.hourlyRate) ? 'done' : 'missing',
    travel: knownNumber(order.travelPay) ? 'done' : 'incomplete',
    paidAmount: knownNumber(order.paidAmount) ? 'done' : (paid ? 'missing' : 'incomplete'),
    paidDate: hasFieldValue(order.paidDate) ? 'done' : (paid ? 'missing' : 'incomplete'),
    lines: (Array.isArray(order.equipmentLines) ? order.equipmentLines : []).map(equipmentLineTones),
  };
}

const PROJECT_FLOW = ['Pending', 'Bidded', 'Scheduled', 'Completed', 'Billed'];

export function projectWorkflowTones(project = {}) {
  const status = String(project.status || 'Pending').trim();
  const at = PROJECT_FLOW.indexOf(status);
  const reached = (name) => at >= PROJECT_FLOW.indexOf(name);
  return {
    bid: Number(project.bidAmount) > 0 ? 'done' : (reached('Bidded') ? 'missing' : 'incomplete'),
    bill: Number(project.billAmount) > 0 ? 'done' : (reached('Completed') ? 'missing' : 'incomplete'),
    tax: knownNumber(project.taxRate) ? 'done' : (reached('Completed') ? 'missing' : 'incomplete'),
    paid: Number(project.paidToDate) > 0 ? 'done' : 'incomplete',
    schedule: hasFieldValue(project.scheduleDate) ? 'done' : (reached('Scheduled') ? 'missing' : 'incomplete'),
  };
}

export function serviceJobFieldsNeedAttention(job = {}, options = {}) {
  const tones = serviceJobFieldTones(job, options);
  return Object.fromEntries(Object.entries(tones).map(([field, tone]) => [field, tone === 'missing']));
}

export function hoursWorkflowTone({ status, timeEntryCount = 0, recordKind = 'service' } = {}) {
  if (Number(timeEntryCount) > 0) return 'done';
  const step = String(status || '').trim().toLowerCase();
  const closed = recordKind === 'project'
    ? step === 'completed' || step === 'billed'
    : step === 'completed' || step === 'invoiced' || step === 'paid';
  return closed ? 'missing' : 'incomplete';
}

export function hoursWorkflowMessage(tone) {
  if (tone === 'done') return '';
  if (tone === 'missing') return 'No hours logged yet. Add the hours for this job.';
  return 'No hours logged yet. Hours are not completed.';
}

export function projectBillTone(project = {}) {
  if (Number(project.billAmount) > 0) return 'done';
  const status = String(project.status || '').trim();
  if (status === 'Completed' || status === 'Billed') return 'missing';
  if (status) return 'incomplete';
  return 'neutral';
}

export function materialCostTone(line = {}) {
  if (materialCostNeedsAttention(line)) return 'missing';
  if (blank(line.item) && !(Number(line.quantity) > 0)) return 'neutral';
  return 'done';
}

export function projectBillNeedsAttention(project = {}) {
  const status = String(project.status || '').trim();
  if (status !== 'Completed' && status !== 'Billed') return false;
  const amount = Number(project.billAmount);
  return !(Number.isFinite(amount) && amount > 0);
}

export function materialCostNeedsAttention(line = {}) {
  if (blank(line.item) && !(Number(line.quantity) > 0)) return false;
  return line.cost === '' || line.cost == null;
}

/** Fields on a Job profit row that still need a number. */
export function missingProfitFields({
  recordKind = 'project',
  workflowStatus,
  status,
  billed,
  materialsMissingCost = false,
  laborRequired = false,
  laborKnown = true,
} = {}) {
  const step = String(workflowStatus || status || '').trim().toLowerCase();
  const expectsBill = recordKind === 'service' || recordKind === 'subcontractor'
    ? step === 'completed' || step === 'invoiced' || step === 'paid'
    : step === 'completed' || step === 'billed';
  const missing = [];
  if (expectsBill && !(Number(billed) > 0)) missing.push('billed');
  if (materialsMissingCost) missing.push('materialCost');
  if (laborRequired && !laborKnown) missing.push('labor');
  return missing;
}
