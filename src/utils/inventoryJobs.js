/**
 * Build the Adjust Stock job picker: existing projects, with jobs that
 * already used this inventory item listed first.
 */

import { materialMatchesInventoryItem } from '../../server/lib/inventoryStock.js';
import { formatCustomerLabel, formatJobLabel } from '../../server/lib/jobIdentity.js';
import { isArchived } from '../../server/lib/customerWork.js';

export function jobsFromCustomers(customers = [], item) {
  const jobs = [];
  for (const customer of customers || []) {
    for (const project of customer.projects || []) {
      const usedQuantity = (project.materials || []).reduce((sum, material) => (
        materialMatchesInventoryItem(material, item)
          ? sum + (Number(material.quantity) || 0)
          : sum
      ), 0);
      const customerName = formatCustomerLabel({
        name: customer.name,
        accountNumber: customer.accountNumber,
      });
      const projectName = formatJobLabel({
        name: project.name,
        jobNumber: project.jobNumber,
      });
      jobs.push({
        customerId: String(customer._id),
        projectId: String(project._id),
        value: `${customer._id}:${project._id}`,
        customerName,
        projectName,
        jobNumber: project.jobNumber || '',
        accountNumber: customer.accountNumber || '',
        status: project.status || '',
        usedThisItem: usedQuantity > 0,
        usedQuantity,
        label: usedQuantity > 0
          ? `${projectName} (${customerName}, already used ${usedQuantity})`
          : `${projectName} (${customerName})`,
      });
    }
  }
  jobs.sort((a, b) => {
    if (a.usedThisItem !== b.usedThisItem) return a.usedThisItem ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
  return jobs;
}

export function filterJobs(jobs = [], query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return jobs;
  return jobs.filter((job) =>
    String(job.label || '').toLowerCase().includes(q)
    || String(job.customerName || '').toLowerCase().includes(q)
    || String(job.projectName || '').toLowerCase().includes(q)
    || String(job.jobName || '').toLowerCase().includes(q)
    || String(job.jobNumber || '').toLowerCase().includes(q)
    || String(job.accountNumber || '').toLowerCase().includes(q)
  );
}

/** Service jobs a part can be added to. Older project records stay out of this list. Archived jobs stay out. */
export function serviceJobsForInventory(customers = []) {
  const jobs = [];
  for (const customer of customers || []) {
    const customerName = formatCustomerLabel({
      name: customer.name,
      accountNumber: customer.accountNumber,
    });
    for (const job of customer.serviceJobs || []) {
      if (isArchived(job)) continue;
      const jobName = formatJobLabel({ name: job.name, jobNumber: job.jobNumber });
      jobs.push({
        customerId: String(customer._id),
        jobId: String(job._id),
        value: `${customer._id}:${job._id}`,
        customerName,
        jobName,
        name: String(job.name || '').trim(),
        jobNumber: job.jobNumber || '',
        accountNumber: customer.accountNumber || '',
        status: job.status || '',
        label: `${jobName} (${customerName})`,
      });
    }
  }
  jobs.sort((a, b) => a.label.localeCompare(b.label));
  return jobs;
}

/**
 * Bids a part can be quoted on. The shelf is not drawn.
 * Older projects and service jobs stay out of this list.
 * Archived bids stay out so the jump list stays current work.
 */
export function bidsForInventory(customers = []) {
  const bids = [];
  for (const customer of customers || []) {
    const customerName = formatCustomerLabel({
      name: customer.name,
      accountNumber: customer.accountNumber,
    });
    for (const bid of customer.bids || []) {
      if (isArchived(bid)) continue;
      const named = formatJobLabel({ name: bid.name, jobNumber: bid.quoteNumber });
      const bidLabel = named === 'Untitled job' ? 'Untitled bid' : named;
      const rawMarkup = bid.markupPercent;
      const markup = Number(rawMarkup);
      const markupPercent = rawMarkup === '' || rawMarkup == null || !Number.isFinite(markup) || markup < 0
        ? 30
        : markup;
      bids.push({
        customerId: String(customer._id),
        bidId: String(bid._id),
        value: `${customer._id}:${bid._id}`,
        customerName,
        bidName: String(bid.name || '').trim(),
        quoteNumber: bid.quoteNumber || '',
        accountNumber: customer.accountNumber || '',
        status: bid.status || '',
        markupPercent,
        label: `${bidLabel} (${customerName})`,
      });
    }
  }
  bids.sort((a, b) => a.label.localeCompare(b.label));
  return bids;
}
