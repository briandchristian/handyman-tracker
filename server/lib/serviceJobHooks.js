/**
 * Side effects of saving a customer job ticket.
 * A finished job is logged once. New jobs pick up the company labor rate.
 */
import { rateForNewJob, serviceJobLabor } from './laborPricing.js';
import { serviceHistoryTypeFromProjectWorkType } from './projectWorkTypes.js';
import { LaborEntry, ServiceHistory } from '../models/index.js';
import { recordActivity } from '../middleware/activity.js';
import { loadCompanyLaborRate } from './jobPricingSync.js';

export const COMPLETED_SERVICE_JOB_STATUSES = new Set(['completed', 'invoiced', 'paid']);

/**
 * A finished service job belongs on the installation history.
 * Updating the same job again does not add a second row.
 */
export async function recordServiceJobHistory(customer, job) {
  if (!COMPLETED_SERVICE_JOB_STATUSES.has(String(job?.status || ''))) return;
  const existing = await ServiceHistory.findOne({
    customerId: customer._id,
    projectId: job._id,
  });
  if (existing) return;
  const site = [job.siteName, job.siteAddress, job.siteCity].map((part) => String(part || '').trim()).filter(Boolean);
  await ServiceHistory.create({
    customerId: customer._id,
    projectId: job._id,
    customerName: customer.name || '',
    customerPhone: customer.phone || '',
    customerAddress: customer.address || '',
    projectName: job.name || '',
    summary: site.join(', ') || job.name || '',
    details: job.jobNumber ? `Job ${job.jobNumber}` : '',
    type: serviceHistoryTypeFromProjectWorkType(job.workType),
    completedAt: job.completedDate || new Date(),
  });
}

export async function prepareServiceJob(customer, job, body, { creating } = {}) {
  const next = { ...(body || {}) };
  if (creating && (next.hourlyRate === '' || next.hourlyRate == null)) {
    next.hourlyRate = rateForNewJob(next.hourlyRate, await loadCompanyLaborRate());
  }
  if (!creating && job?._id) {
    const entries = await LaborEntry.find({ customerId: customer._id, projectId: job._id }).lean();
    if (entries.length) {
      const labor = serviceJobLabor(next, entries);
      next.hoursWorked = labor.hoursWorked;
    }
  }
  return next;
}

export async function onServiceJobEvent(req, customer, job, { action, detail }) {
  await recordActivity(req, {
    action,
    entityType: 'job',
    entityId: job?._id,
    detail,
    customerId: customer?._id,
    projectId: job?._id,
  });
}
