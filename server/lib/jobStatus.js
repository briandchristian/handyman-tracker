/**
 * Status moves one way.
 * A project goes Pending, Bidded, Scheduled, Completed, then Billed.
 * A service ticket goes scheduled, completed, invoiced, then paid.
 * A Brinks ticket goes assigned, scheduled, completed, invoiced, then paid.
 * Saving an earlier step keeps the later status and still saves the other fields.
 * Job profit is green only on that last step, when the bill and the costs are known.
 * Other colors match the step the job is actually on.
 */

export const PROJECT_STATUS_FLOW = ['Pending', 'Bidded', 'Scheduled', 'Completed', 'Billed'];
export const SERVICE_STATUS_FLOW = ['scheduled', 'completed', 'invoiced', 'paid'];
export const SUBCONTRACTOR_STATUS_FLOW = ['assigned', 'scheduled', 'completed', 'invoiced', 'paid'];

const SERVICE_LABEL = {
  scheduled: 'Scheduled',
  completed: 'Completed',
  invoiced: 'Invoiced',
  paid: 'Paid',
};

const SUBCONTRACTOR_LABEL = {
  assigned: 'Assigned',
  scheduled: 'Scheduled',
  completed: 'Completed',
  invoiced: 'Invoiced',
  paid: 'Paid',
};

const PROJECT_LABEL = {
  pending: 'Pending',
  bidded: 'Bidded',
  scheduled: 'Scheduled',
  completed: 'Completed',
  billed: 'Billed',
};

export const JOB_PROFIT_TONE_CLASS = {
  complete: 'bg-emerald-200 text-emerald-950',
  pending: 'bg-slate-100 text-slate-700',
  bid: 'bg-purple-100 text-purple-900',
  scheduled: 'bg-amber-100 text-amber-900',
  done: 'bg-blue-100 text-blue-900',
  invoiced: 'bg-sky-100 text-sky-900',
  billed: 'bg-indigo-100 text-indigo-900',
  paid: 'bg-orange-100 text-orange-900',
};

function money(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/** Keep the further of the two statuses. An unknown next step does not rewind. */
export function advanceStatus(current, next, flow) {
  const steps = Array.isArray(flow) ? flow : [];
  const cur = steps.indexOf(String(current || '').trim());
  const nxt = steps.indexOf(String(next || '').trim());
  if (nxt < 0) return cur >= 0 ? steps[cur] : (steps[0] || '');
  if (cur < 0) return steps[nxt];
  return steps[Math.max(cur, nxt)];
}

/** Status choices from the saved step through the end. A new record can use the whole list. */
export function forwardChoices(choices, current) {
  const list = Array.isArray(choices) ? choices : [];
  const index = list.findIndex((item) => item?.value === current);
  if (index < 0) return list;
  return list.slice(index);
}

export function displayStatusForJob({ recordKind, workflowStatus, status } = {}) {
  const raw = String(workflowStatus || status || '').trim().toLowerCase();
  if (recordKind === 'service') return SERVICE_LABEL[raw] || 'Pending';
  if (recordKind === 'subcontractor') return SUBCONTRACTOR_LABEL[raw] || 'Assigned';
  return PROJECT_LABEL[raw] || (String(status || '').trim() || 'Pending');
}

/**
 * Green profit needs the last status, a bill, and costs that are filled in.
 * A service or Brinks ticket ends at paid. A project ends at Billed.
 * Hours on a service ticket need a time entry. A blank part cost is not known.
 */
export function jobProfitIsComplete(input = {}) {
  const kind = input.recordKind || 'project';
  const step = String(input.workflowStatus || input.status || '').trim().toLowerCase();
  const billed = Number(input.billed ?? input.billAmount) || 0;
  if (billed <= 0) return false;
  if (input.materialsMissingCost) return false;
  if (input.laborRequired && !input.laborKnown) return false;
  if (kind === 'service' || kind === 'subcontractor') return step === 'paid';
  return step === 'billed';
}

export function jobProfitTone(job = {}) {
  if (job.profitComplete) return 'complete';
  const display = String(job.displayStatus || job.status || 'Pending').trim().toLowerCase();
  if (display === 'bidded') return 'bid';
  if (display === 'scheduled') return 'scheduled';
  if (display === 'completed') return 'done';
  if (display === 'invoiced') return 'invoiced';
  if (display === 'billed') return 'billed';
  if (display === 'paid') return 'paid';
  if (display === 'assigned') return 'pending';
  return 'pending';
}

/** Contribution from jobs whose profit is green. */
export function completedJobProfit(jobs = []) {
  return money((Array.isArray(jobs) ? jobs : []).reduce((sum, job) => {
    if (jobProfitTone(job) !== 'complete') return sum;
    return sum + (Number(job.contribution ?? job.profit) || 0);
  }, 0));
}
