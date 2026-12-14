/**
 * Company labor rate, repricing a job after the time log changes,
 * and the pay-rate snapshot stored the first time hours are saved.
 */
import { computeServiceJobTotals } from './customerWork.js';
import {
  DEFAULT_COMPANY_LABOR_RATE,
  projectInvoice,
  serviceJobLabor,
  snapshotPayRate,
} from './laborPricing.js';
import {
  COMPANY_LABOR_KEY,
  CompanyLaborSettings,
  Customer,
  LaborEntry,
  User,
} from '../models/index.js';

export async function loadCompanyLaborRate() {
  const settings = await CompanyLaborSettings.findOne({ key: COMPANY_LABOR_KEY }).lean();
  const rate = Number(settings?.customerLaborRate);
  if (!Number.isFinite(rate) || rate < 0) return DEFAULT_COMPANY_LABOR_RATE;
  return rate;
}

export async function syncPricedJob(customerId, projectId) {
  if (!customerId || !projectId) return;
  const customer = await Customer.findById(customerId);
  if (!customer) return;
  const entries = await LaborEntry.find({ customerId: customer._id, projectId }).lean();
  const serviceJob = customer.serviceJobs.id(projectId);
  if (serviceJob) {
    // After a time-log change, billable hours follow the log (0 when the log is empty).
    const labor = entries.length
      ? serviceJobLabor(serviceJob, entries)
      : { hoursWorked: 0, laborPay: 0 };
    const totals = computeServiceJobTotals({
      hoursWorked: labor.hoursWorked,
      hourlyRate: serviceJob.hourlyRate,
      travelPay: serviceJob.travelPay,
      chargeLines: serviceJob.chargeLines,
      parts: serviceJob.parts,
      taxRate: serviceJob.taxRate,
    });
    serviceJob.hoursWorked = labor.hoursWorked;
    serviceJob.laborPay = totals.laborPay;
    serviceJob.travelPay = totals.travelPay;
    serviceJob.linesTotal = totals.linesTotal;
    serviceJob.tax = totals.tax;
    serviceJob.amountDue = totals.amountDue;
    await customer.save();
    return;
  }
  const project = customer.projects.id(projectId);
  if (!project) return;
  if (project.customerLaborRate == null) {
    project.customerLaborRate = await loadCompanyLaborRate();
  }
  project.laborPriced = true;
  project.billAmount = projectInvoice({
    billAmount: project.billAmount,
    materials: project.materials,
    entries,
    customerLaborRate: project.customerLaborRate,
    laborPriced: true,
  });
  await customer.save();
}

/** Keep the pay rate from the first time hours were saved. A blank rate copies the saver. */
export async function stampLaborCostRate(next, existing, userId) {
  const saved = existing?.laborCostRate;
  if (saved != null && saved !== '') return { ...next, laborCostRate: saved };
  if (!((Number(next?.hoursWorked) || 0) > 0)) return next;
  const workerId = existing?.createdBy || userId;
  const user = await User.findById(workerId).select('laborRate');
  return { ...next, laborCostRate: snapshotPayRate(user) };
}
