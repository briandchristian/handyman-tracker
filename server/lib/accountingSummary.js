/**
 * Read-only accounting totals derived from jobs, POs, payments, expenses, labor, and categorized checking lines.
 * Does not post new ledger rows — it summarizes source records.
 * Direct vs Indirect is derived; remaining overhead is not allocated onto jobs.
 */

import {
  classifyExpense,
  classifyLabor,
  expenseAmount,
  laborAmount,
  expenseCostCenterCode,
  indirectCostCenterForLabor,
} from './costClassification.js';
import { COST_CENTERS, costCenterName } from './costCenters.js';
import { asCalendarDay, isInInclusiveDateRange, projectActivityDate } from './dateRange.js';
import { paymentForWorkOrder, brinksDepositVariance } from './brinksReceipts.js';
import { normalizeProjectWorkType } from './projectWorkTypes.js';
import { formatCustomerLabel, formatJobLabel } from './jobIdentity.js';
import { partPaidTotal } from './jobParts.js';
import { lineTracksInventory, serviceJobLines } from './customerWork.js';
import { checkingBooksEffect, checkingInventoryPosition } from './checkingCategories.js';
import { displayStatusForJob, jobProfitIsComplete } from './jobStatus.js';
import { missingProfitFields } from './jobFields.js';
import { subcontractorLaborCost, subcontractorLaborVariance } from './subcontractorWorkOrders.js';

/** Qty × unit cost from job materials used only. Never billed, bid, markup, or bid worksheet. */
export function materialCost(project) {
  return (project?.materials || []).reduce((sum, line) => {
    const qty = Number(line.quantity) || 0;
    const cost = line.cost != null && line.cost !== '' ? Number(line.cost) : Number(line.paid) || 0;
    return sum + qty * (Number.isFinite(cost) ? cost : 0);
  }, 0);
}

/** Qty × sold price on material lines. Added to invoice revenue. Blank sold is not revenue. */
export function partsSold(project) {
  return roundMoney((project?.materials || []).reduce((sum, line) => {
    if (line?.sold === '' || line?.sold == null) return sum;
    return sum + (Number(line.quantity) || 0) * (Number(line.sold) || 0);
  }, 0));
}

/** Qty × estimate on the bid worksheet. Quote only — not Job Profit material cost. */
export function bidWorksheetTotal(project) {
  return (project?.bidMaterials || []).reduce((sum, line) => {
    const qty = Number(line.quantity) || 0;
    const estimate = Number(line.estimate) || 0;
    return sum + qty * estimate;
  }, 0);
}

/** Invoice / Job Profit revenue. Never the bid — a quote is not billed. */
export function jobBilledAmount(project) {
  const billed = Number(project?.billAmount);
  return Number.isFinite(billed) && billed > 0 ? billed : 0;
}

/** Bid / quote only. Not used as cost or as Job Profit revenue. */
export function jobQuotedAmount(project) {
  const quoted = Number(project?.bidAmount);
  return Number.isFinite(quoted) && quoted > 0 ? quoted : 0;
}

/** Quoted dollars from the bid a service job was imported from. Charge lines are not the quote. */
function quotedAmountForServiceJob(job, customer) {
  const bidId = String(job?.bidId || '').trim();
  if (!bidId) return 0;
  const bid = (Array.isArray(customer?.bids) ? customer.bids : [])
    .find((item) => String(item?._id || '') === bidId);
  return jobQuotedAmount({ bidAmount: bid?.quotedAmount });
}

/**
 * A service-job ticket charges amountDue and collects paidAmount.
 * A scheduled ticket with no payment is not revenue yet.
 * When the job is linked to a bid, Quoted is that bid's quotedAmount.
 * Hours times the customer labor rate are already inside amount due.
 * That charge is revenue. Labor cost comes only from time-entry pay rates.
 * The quote stays off billed revenue and profit.
 * Sales tax is already inside amount due, so this record does not apply the rate again.
 * Returns null when there is nothing for accounting to post.
 */
export function serviceJobForAccounting(job = {}, customer = {}) {
  const due = roundMoney(job.amountDue);
  const inventoryLines = serviceJobLines(job).filter(lineTracksInventory);
  const partsPaid = partPaidTotal(inventoryLines);
  const partsRevenue = roundMoney(inventoryLines.reduce((sum, line) => {
    if (line?.price === '' || line?.price == null) return sum;
    return sum + (Number(line.quantity) || 0) * (Number(line.price) || 0);
  }, 0));
  const hasPaid = !(job.paidAmount === '' || job.paidAmount == null);
  const status = String(job.status || '').trim().toLowerCase();
  const recognized = status === 'completed' || status === 'invoiced' || status === 'paid' || hasPaid;
  // Tax is already inside amount due. Carry the dollars for tax collected,
  // and leave taxRate at 0 so the summary does not add the rate again.
  // A scheduled ticket is not an invoice yet, so it has not collected tax.
  const salesTax = recognized ? roundMoney(job.tax) : 0;
  if ((!recognized || due <= 0) && partsPaid <= 0 && partsRevenue <= 0) return null;
  const billedDue = recognized && due > 0 ? due : partsRevenue;
  const paid = hasPaid ? roundMoney(job.paidAmount) : (status === 'paid' ? billedDue : 0);
  const hours = Number(job.hoursWorked) || 0;
  const materialsMissingCost = inventoryLines.some((line) => {
    const qty = Number(line.quantity) || 0;
    if (qty <= 0) return false;
    const paid = line?.paid ?? line?.cost;
    return paid === '' || paid == null;
  });
  const storedLabor = Number(job.laborPay);
  const ratedLabor = roundMoney(hours * (Number(job.hourlyRate) || 0));
  const laborPay = Number.isFinite(storedLabor) && storedLabor > 0 ? roundMoney(storedLabor) : ratedLabor;
  const activityAt = job.paidDate || job.completedDate || job.scheduledDate || job.createdAt || null;
  let accountingStatus = 'Pending';
  if (status === 'completed' && !hasPaid) accountingStatus = 'Completed';
  if (status === 'invoiced' || status === 'paid' || hasPaid) accountingStatus = 'Billed';
  return {
    _id: job._id,
    customerId: customer._id || customer.customerId || job.customerId || '',
    customerName: customer.name || customer.customerName || '',
    accountNumber: customer.accountNumber || '',
    name: job.name || '',
    jobNumber: job.jobNumber || '',
    workType: job.workType,
    status: accountingStatus,
    workflowStatus: status,
    recordKind: 'service',
    materialsMissingCost,
    laborRequired: hours > 0,
    billAmount: billedDue,
    bidAmount: quotedAmountForServiceJob(job, customer),
    laborPay,
    laborHours: laborPay > 0 ? hours : 0,
    paidToDate: paid,
    taxRate: 0,
    salesTax,
    partsIncludedInBill: true,
    materials: inventoryLines.map((line) => {
      const hasPrice = !(line?.price === '' || line?.price == null);
      return {
        quantity: Number(line.quantity) || 0,
        cost: Number(line.paid ?? line.cost) || 0,
        ...(hasPrice ? { sold: Number(line.price) || 0 } : {}),
      };
    }),
    createdAt: activityAt,
    completedAt: activityAt,
  };
}

export function isOpenReceivable(project) {
  const billed = jobBilledAmount(project);
  if (billed <= 0) return false;
  const status = project?.status || '';
  return status === 'Billed' || status === 'Completed';
}

export function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/** Service tickets store the tax amount. Older project rows store a rate. */
function recordedTax(project, billed) {
  if (project && Object.prototype.hasOwnProperty.call(project, 'salesTax') && project.salesTax != null && project.salesTax !== '') {
    return roundMoney(project.salesTax);
  }
  const taxRate = Number(project?.taxRate) || 0;
  return roundMoney((Number(billed) || 0) * (taxRate / 100));
}

function materialsAreMissingCost(project) {
  if (project?.recordKind === 'service' || project?.recordKind === 'subcontractor') {
    return project.materialsMissingCost === true;
  }
  return (project?.materials || []).some((line) => {
    const qty = Number(line.quantity) || 0;
    if (qty <= 0) return false;
    const costBlank = line.cost === '' || line.cost == null;
    const paidBlank = line.paid === '' || line.paid == null;
    return costBlank && paidBlank;
  });
}

function sameId(a, b) {
  return String(a ?? '') === String(b ?? '');
}

function projectIdOf(project) {
  return project?._id || project?.projectId || project?.id || '';
}

/** Receipts whose date falls in the period, with the jobs that payment covered. */
function brinksReceiptRows(receipts, projects, from, to) {
  return (Array.isArray(receipts) ? receipts : [])
    .filter((receipt) => isInInclusiveDateRange(receipt?.receiptDate, from, to))
    .map((receipt) => ({
      id: receipt._id ? String(receipt._id) : '',
      receiptDate: asCalendarDay(receipt.receiptDate) || null,
      reference: receipt.reference || '',
      note: receipt.note || '',
      amount: roundMoney(receipt.amount),
      ...brinksDepositVariance(receipt.amount, receipt.allocations),
      complete: receipt.complete === true,
      allocations: (receipt.allocations || []).map((line) => {
        const job = projects.find((project) => sameId(projectIdOf(project), line.workOrderId));
        const billed = job ? roundMoney(jobBilledAmount(job)) : null;
        const placed = roundMoney(line.amount);
        return {
          workOrderId: String(line.workOrderId || ''),
          amount: placed,
          jobLabel: job ? formatJobLabel({ name: job.name, jobNumber: job.jobNumber }) : '',
          customerLabel: job
            ? formatCustomerLabel({ name: job.customerName, accountNumber: job.accountNumber })
            : '',
          billed,
          variance: billed == null ? null : roundMoney(placed - billed),
        };
      }),
    }))
    .sort((a, b) => String(a.receiptDate || '').localeCompare(String(b.receiptDate || '')));
}

/**
 * Money recorded as paid by Brinks. A receipt counts on its date.
 * A payment typed on a ticket counts on its paid date, or on the job date
 * when the paid date is blank. A bank deposit does not count.
 * A job named on a receipt is not counted again from the amount on the ticket.
 */
function recordedBrinksPaid(projects, receipts, from, to) {
  const covered = new Set();
  let total = 0;
  (Array.isArray(receipts) ? receipts : []).forEach((receipt) => {
    (receipt?.allocations || []).forEach((line) => {
      const id = String(line?.workOrderId || '');
      if (id) covered.add(id);
    });
    if (!isInInclusiveDateRange(receipt?.receiptDate, from, to)) return;
    const placed = brinksDepositVariance(receipt?.amount, receipt?.allocations).assigned;
    total += placed;
  });
  (Array.isArray(projects) ? projects : []).forEach((project) => {
    if (project?.recordKind !== 'subcontractor') return;
    const id = String(projectIdOf(project) || '');
    if (id && covered.has(id)) return;
    const paid = Number(project.paidToDate) || 0;
    if (!(paid > 0)) return;
    const when = project.paidDate || projectActivityDate(project);
    if (!isInInclusiveDateRange(when, from, to)) return;
    total += paid;
  });
  return roundMoney(total);
}

function recordsForJob(records, project) {
  const pid = projectIdOf(project);
  const cid = project?.customerId;
  return (records || []).filter((record) => {
    if (record.subcontractorWorkOrderId) return sameId(record.subcontractorWorkOrderId, pid);
    if (!sameId(record.projectId, pid)) return false;
    if (record.customerId && cid && !sameId(record.customerId, cid)) return false;
    return true;
  });
}

function emptyDirect() {
  return { materials: 0, labor: 0, expenses: 0, total: 0, laborHours: 0 };
}

function emptyIndirect() {
  return { labor: 0, expenses: 0, total: 0, laborHours: 0, byCostCenter: [] };
}

function rateOrNull(numerator, denominator) {
  if (!denominator) return null;
  return roundMoney(numerator / denominator);
}

export function buildAccountingSummary({
  projects = [],
  purchaseOrders = [],
  supplierPayments = [],
  expenses = [],
  laborEntries = [],
  checkingLines = [],
  brinksReceipts = [],
  from = null,
  to = null,
} = {}) {
  const rangedExpenses = expenses.filter((expense) =>
    isInInclusiveDateRange(expense.date || expense.createdAt, from, to)
  );
  const rangedLabor = laborEntries.filter((entry) =>
    isInInclusiveDateRange(entry.date || entry.createdAt, from, to)
  );
  const rangedProjects = projects.filter((project) =>
    isInInclusiveDateRange(projectActivityDate(project), from, to)
  );
  const rangedChecking = checkingLines.filter((line) =>
    isInInclusiveDateRange(line.postedDate || line.date, from, to)
  );

  let ticketLaborCost = 0;
  let ticketLaborHours = 0;
  const jobs = rangedProjects.map((project) => {
    const sold = partsSold(project);
    const billed = project.partsIncludedInBill
      ? roundMoney(jobBilledAmount(project))
      : roundMoney(jobBilledAmount(project) + sold);
    const quoted = jobQuotedAmount(project);
    const receiptPayment = project.recordKind === 'subcontractor'
      ? paymentForWorkOrder(projectIdOf(project), brinksReceipts)
      : null;
    const paid = receiptPayment ? receiptPayment.paidAmount : (Number(project.paidToDate) || 0);
    const materials = materialCost(project);
    const jobLabor = recordsForJob(rangedLabor, project).filter(
      (entry) => classifyLabor(entry).costClass === 'direct'
    );
    const jobExpenses = recordsForJob(rangedExpenses, project).filter(
      (expense) => classifyExpense(expense).costClass === 'direct'
    );
    const ticketCost = project.recordKind === 'subcontractor'
      ? subcontractorLaborCost({
        hoursWorked: project.laborHours,
        laborCostRate: project.laborCostRate,
      })
      : null;
    if (ticketCost != null) {
      ticketLaborCost += ticketCost;
      ticketLaborHours += Number(project.laborHours) || 0;
    }
    const laborVariance = project.recordKind === 'subcontractor'
      ? subcontractorLaborVariance({
        hoursWorked: project.laborHours,
        hourlyRate: project.hourlyRate,
        laborCostRate: project.laborCostRate,
      })
      : null;
    const laborCost = jobLabor.reduce((sum, entry) => sum + laborAmount(entry), 0) + (ticketCost || 0);
    const directExpenseCost = jobExpenses.reduce((sum, expense) => sum + expenseAmount(expense), 0);
    const jobCost = materials + laborCost + directExpenseCost;
    const tax = recordedTax(project, billed);
    const recordKind = project.recordKind || 'project';
    const workflowStatus = project.workflowStatus || project.status || '';
    const materialsMissingCost = materialsAreMissingCost(project);
    const laborKnown = !project.laborRequired || jobLabor.length > 0 || ticketCost != null;
    const profitComplete = jobProfitIsComplete({
      recordKind,
      workflowStatus,
      status: project.status,
      billed,
      materialsMissingCost,
      laborRequired: Boolean(project.laborRequired),
      laborKnown,
    });
    const displayStatus = displayStatusForJob({ recordKind, workflowStatus, status: project.status });
    const missingFields = missingProfitFields({
      recordKind,
      workflowStatus,
      status: project.status,
      billed,
      materialsMissingCost,
      laborRequired: Boolean(project.laborRequired),
      laborKnown,
    });
    return {
      customerId: project.customerId ? String(project.customerId) : '',
      projectId: projectIdOf(project) ? String(projectIdOf(project)) : '',
      customerName: project.customerName || '',
      accountNumber: project.accountNumber || '',
      customerLabel: formatCustomerLabel({
        name: project.customerName,
        accountNumber: project.accountNumber,
      }),
      projectName: project.name || '',
      jobNumber: project.jobNumber || '',
      jobLabel: formatJobLabel({ name: project.name, jobNumber: project.jobNumber }),
      status: project.status || '',
      displayStatus,
      profitComplete,
      missingFields,
      workType: normalizeProjectWorkType(project.workType),
      quoted: roundMoney(quoted),
      billed: roundMoney(billed),
      paid: roundMoney(paid),
      balance: roundMoney(billed - paid),
      partsSold: sold,
      materialCost: roundMoney(materials),
      laborCost: roundMoney(laborCost),
      laborVariance,
      directExpenseCost: roundMoney(directExpenseCost),
      jobCost: roundMoney(jobCost),
      profit: roundMoney(billed - materials),
      contribution: roundMoney(billed - jobCost),
      tax,
    };
  });

  // AR is a point-in-time balance: always from all projects, not the P&L range.
  const allJobsForAr = projects.map((project) => {
    const billed = jobBilledAmount(project);
    const paid = Number(project.paidToDate) || 0;
    return {
      billed: roundMoney(billed),
      paid: roundMoney(paid),
      tax: recordedTax(project, roundMoney(billed)),
      open: isOpenReceivable(project),
    };
  });
  const openAr = allJobsForAr.filter((job) => job.open);
  const arBilled = roundMoney(openAr.reduce((sum, job) => sum + job.billed, 0));
  const arPaid = roundMoney(openAr.reduce((sum, job) => sum + job.paid, 0));

  const apPaid = roundMoney(
    supplierPayments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  );
  const apOpen = roundMoney(
    purchaseOrders
      .filter((po) => po.status === 'Received')
      .reduce((sum, po) => sum + (Number(po.total) || 0), 0)
  );

  const direct = emptyDirect();
  direct.materials = roundMoney(jobs.reduce((sum, job) => sum + job.materialCost, 0));

  const indirectBuckets = new Map(
    COST_CENTERS.map((center) => [center.code, { code: center.code, name: center.name, expenses: 0, labor: 0, total: 0 }])
  );

  function addIndirectBucket(code, field, amount) {
    const key = code || 'OFFICE';
    if (!indirectBuckets.has(key)) {
      indirectBuckets.set(key, { code: key, name: costCenterName(key), expenses: 0, labor: 0, total: 0 });
    }
    const bucket = indirectBuckets.get(key);
    bucket[field] += amount;
    bucket.total += amount;
  }

  rangedLabor.forEach((entry) => {
    const amount = laborAmount(entry);
    const hours = Number(entry.hours) || 0;
    if (classifyLabor(entry).costClass === 'direct') {
      direct.labor += amount;
      direct.laborHours += hours;
    } else {
      addIndirectBucket(indirectCostCenterForLabor(entry), 'labor', amount);
    }
  });
  rangedExpenses.forEach((expense) => {
    const amount = expenseAmount(expense);
    if (classifyExpense(expense).costClass === 'direct') {
      direct.expenses += amount;
    } else {
      addIndirectBucket(expenseCostCenterCode(expense), 'expenses', amount);
    }
  });

  let otherIncome = 0;
  rangedChecking.forEach((line) => {
    const effect = checkingBooksEffect(line);
    otherIncome += effect.income;
    if (!effect.expense) return;
    if (effect.projectId) direct.expenses += effect.expense;
    else addIndirectBucket(effect.costCenterCode, 'expenses', effect.expense);
  });

  direct.labor = roundMoney(direct.labor + ticketLaborCost);
  direct.expenses = roundMoney(direct.expenses);
  direct.laborHours = roundMoney(direct.laborHours + ticketLaborHours);
  direct.total = roundMoney(direct.materials + direct.labor + direct.expenses);

  const byCostCenter = [...indirectBuckets.values()]
    .map((bucket) => ({
      ...bucket,
      expenses: roundMoney(bucket.expenses),
      labor: roundMoney(bucket.labor),
      total: roundMoney(bucket.total),
    }))
    .filter((bucket) => bucket.total !== 0)
    .sort((a, b) => a.code.localeCompare(b.code));

  const indirectLabor = roundMoney(byCostCenter.reduce((sum, bucket) => sum + bucket.labor, 0));
  const indirectExpenses = roundMoney(byCostCenter.reduce((sum, bucket) => sum + bucket.expenses, 0));
  const indirectHours = roundMoney(
    rangedLabor
      .filter((entry) => classifyLabor(entry).costClass === 'indirect')
      .reduce((sum, entry) => sum + (Number(entry.hours) || 0), 0)
  );

  const indirect = {
    labor: indirectLabor,
    expenses: indirectExpenses,
    total: roundMoney(indirectLabor + indirectExpenses),
    laborHours: indirectHours,
    byCostCenter,
  };

  const otherIncomeTotal = roundMoney(otherIncome);
  const subcontractorIncomeTotal = recordedBrinksPaid(projects, brinksReceipts, from, to);
  const inventory = checkingInventoryPosition(checkingLines, { from, to });
  const revenue = roundMoney(
    jobs.reduce((sum, job) => sum + job.billed, 0) + otherIncomeTotal + inventory.sales
  );
  const contribution = roundMoney(revenue - direct.total - inventory.cogs);

  return {
    ar: {
      billed: arBilled,
      paid: arPaid,
      balance: roundMoney(arBilled - arPaid),
    },
    ap: {
      receivedUnpaid: apOpen,
      paid: apPaid,
      balance: apOpen,
    },
    taxCollected: roundMoney(openAr.reduce((sum, job) => sum + job.tax, 0)),
    jobs,
    direct,
    indirect,
    checking: {
      uncategorized: rangedChecking.filter((line) => line.status === 'uncategorized').length,
      suggested: rangedChecking.filter((line) => line.status === 'suggested').length,
    },
    inventory: {
      onHand: inventory.onHand,
    },
    period: {
      from: from || null,
      to: to || null,
      revenue,
      otherIncome: otherIncomeTotal,
      subcontractorIncome: subcontractorIncomeTotal,
      brinksReceipts: brinksReceiptRows(brinksReceipts, projects, from, to),
      sales: inventory.sales,
      cogs: inventory.cogs,
      contribution,
      overheadRatePerHour: rateOrNull(indirect.total, direct.laborHours),
      overheadRateOnCost: rateOrNull(indirect.total, direct.total),
    },
  };
}
