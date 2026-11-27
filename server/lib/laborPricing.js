/**
 * One time log, two rates.
 *
 * Pay rate is what the company owes the person. It is copied onto the time
 * entry as hourlyCost and stays there if the person's rate changes later.
 *
 * Customer labor rate is what the customer is charged for billable hours
 * (install, service, consult). Warranty on a job and overhead (bidding,
 * admin, misc) cost the company the pay rate and are not billed.
 *
 * The customer labor charge is revenue inside the invoice. It is never
 * a labor cost. A job with no time entries keeps its stored hours.
 * The company default is copied onto a new job. Changing the default
 * does not change jobs that already have a rate.
 */

import { classifyLabor, laborAmount } from './costClassification.js';

export const DEFAULT_COMPANY_LABOR_RATE = 120;

export function money(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function snapshotPayRate(person) {
  const rate = Number(person?.laborRate);
  if (!Number.isFinite(rate) || rate < 0) return 0;
  return money(rate);
}

export function billableHours(entries = []) {
  return (Array.isArray(entries) ? entries : []).reduce((sum, entry) => {
    if (!classifyLabor(entry).billable) return sum;
    return sum + (Number(entry.hours) || 0);
  }, 0);
}

export function companyLaborCost(entries = []) {
  return money((Array.isArray(entries) ? entries : []).reduce(
    (sum, entry) => sum + laborAmount(entry),
    0,
  ));
}

export function customerLaborCharge(entries = [], customerLaborRate = 0) {
  return money(billableHours(entries) * (Number(customerLaborRate) || 0));
}

function entryUserId(entry) {
  return String(entry?.userId?._id || entry?.userId || '');
}

export function dayCharge(entries = [], userId) {
  const mine = (Array.isArray(entries) ? entries : []).filter(
    (entry) => entryUserId(entry) === String(userId || ''),
  );
  const hours = mine.reduce((sum, entry) => sum + (Number(entry.hours) || 0), 0);
  return { hours: money(hours), amount: companyLaborCost(mine) };
}

/**
 * Hours and customer labor charge for a service job.
 * Time entries replace typed hours. No entries keeps the stored ticket.
 */
export function serviceJobLabor(job = {}, entries = []) {
  const list = Array.isArray(entries) ? entries : [];
  const customerLaborRate = Number(job.hourlyRate) || 0;
  if (list.length === 0) {
    const hoursWorked = Number(job.hoursWorked) || 0;
    const stored = Number(job.laborPay);
    const laborPay = Number.isFinite(stored) && stored > 0
      ? money(stored)
      : money(hoursWorked * customerLaborRate);
    return { hoursWorked, laborPay, customerLaborRate };
  }
  const hoursWorked = billableHours(list);
  return {
    hoursWorked,
    laborPay: customerLaborCharge(list, customerLaborRate),
    customerLaborRate,
  };
}

export function materialsSoldTotal(materials = []) {
  return money((Array.isArray(materials) ? materials : []).reduce((sum, line) => {
    if (line?.sold === '' || line?.sold == null) return sum;
    return sum + (Number(line.quantity) || 0) * (Number(line.sold) || 0);
  }, 0));
}

/**
 * Older project invoices stay as saved until labor is priced.
 * After that, the bill is materials sold plus billable hours × customer rate.
 */
export function projectInvoice({
  billAmount,
  materials,
  entries,
  customerLaborRate,
  laborPriced,
} = {}) {
  if (!laborPriced) return money(billAmount);
  return money(materialsSoldTotal(materials) + customerLaborCharge(entries, customerLaborRate));
}

/** A new job copies the company rate when the caller did not send one. Zero is an explicit rate. */
export function rateForNewJob(hourlyRate, companyRate = DEFAULT_COMPANY_LABOR_RATE) {
  if (hourlyRate === '' || hourlyRate == null) {
    const company = Number(companyRate);
    return Number.isFinite(company) && company >= 0 ? company : DEFAULT_COMPANY_LABOR_RATE;
  }
  const rate = Number(hourlyRate);
  if (!Number.isFinite(rate) || rate < 0) return DEFAULT_COMPANY_LABOR_RATE;
  return rate;
}

/** Shared history line. Pay rates stay off this sentence. */
export function activityLine({ username, action, detail } = {}) {
  const who = String(username || 'Someone').trim() || 'Someone';
  const did = String(action || 'updated').trim();
  const what = String(detail || '').trim();
  return [who, did, what].filter(Boolean).join(' ');
}

export function redactLaborEntry(entry, viewer = {}) {
  const plain = entry && typeof entry.toObject === 'function' ? entry.toObject() : { ...(entry || {}) };
  const viewerId = String(viewer.id || '');
  const ownerId = String(plain.userId?._id || plain.userId || '');
  const isAdmin = viewer.role === 'admin' || viewer.role === 'super-admin';
  if (!isAdmin && ownerId !== viewerId) {
    delete plain.hourlyCost;
  }
  return plain;
}
