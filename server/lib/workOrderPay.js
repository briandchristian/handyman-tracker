/**
 * Brinks ticket pay. Hours keep the worker rate from the first save.
 * A receipt writes the paid amount back onto each allocated work order.
 */
import { snapshotPayRate } from './laborPricing.js';
import { reconcileVariance } from './subcontractorWorkOrders.js';
import { paymentForWorkOrder } from './brinksReceipts.js';
import { BrinksReceipt, SubcontractorWorkOrder, User } from '../models/index.js';

/** Older tickets have hours and no snapshot. Use the creator's current pay rate for the books. */
export async function attachWorkerPayRates(orders) {
  const list = Array.isArray(orders) ? orders : [];
  const missing = list.filter((order) => (
    (Number(order?.hoursWorked) || 0) > 0
    && (order.laborCostRate == null || order.laborCostRate === '')
    && order.createdBy
  ));
  if (!missing.length) return list;
  const workers = await User.find({
    _id: { $in: missing.map((order) => order.createdBy) },
  }).select('laborRate').lean();
  const rates = new Map(workers.map((worker) => [String(worker._id), snapshotPayRate(worker)]));
  missing.forEach((order) => {
    if (!rates.has(String(order.createdBy))) return;
    order.laborCostRate = rates.get(String(order.createdBy));
  });
  return list;
}

/** Write each job's paid amount from the receipts that include it. */
export async function syncWorkOrderPayments(workOrderIds) {
  const ids = [...new Set((workOrderIds || []).map((id) => String(id || '')).filter(Boolean))];
  if (!ids.length) return;
  const receipts = await BrinksReceipt.find({
    'allocations.workOrderId': { $in: ids },
  }).lean();
  for (const id of ids) {
    const order = await SubcontractorWorkOrder.findById(id);
    if (!order) continue;
    const payment = paymentForWorkOrder(id, receipts);
    if (payment) {
      order.paidAmount = payment.paidAmount;
      order.paidDate = payment.paidDate;
      order.variance = reconcileVariance(order.amountDue, payment.paidAmount);
    } else {
      order.paidAmount = null;
      order.paidDate = null;
      order.variance = null;
    }
    order.updatedAt = new Date();
    await order.save();
  }
}
