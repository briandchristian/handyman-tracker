/**
 * A Brinks receipt is one payment Brinks says it sent.
 * The date is the date on that receipt. The amount is the bulk deposit.
 * Job amounts are the part a person has placed on each job.
 * Variance is the deposit minus those amounts. The receipt stays open
 * until a person marks the deposit complete.
 * A job with no receipt keeps the paid amount typed on the ticket.
 * A job on a receipt is paid the sum of those receipts.
 */

import { reconcileVariance } from './subcontractorWorkOrders.js';

function money(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function asDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (value == null || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function plainOrder(order) {
  if (order && typeof order.toObject === 'function') return order.toObject();
  return { ...(order || {}) };
}

export function brinksDepositVariance(amount, allocations = []) {
  const assigned = money((Array.isArray(allocations) ? allocations : []).reduce(
    (sum, line) => sum + (Number(line?.amount) || 0),
    0
  ));
  return {
    assigned,
    variance: money((Number(amount) || 0) - assigned),
  };
}

export function validateBrinksReceipt(input = {}) {
  const receiptDate = asDate(input.receiptDate);
  if (input.receiptDate == null || input.receiptDate === '') {
    return { error: 'Enter the date on the Brinks receipt' };
  }
  if (!receiptDate) return { error: 'Invalid date' };

  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { error: 'Enter the amount Brinks paid' };
  }

  const allocations = Array.isArray(input.allocations) ? input.allocations : [];
  if (!allocations.length) return { error: 'Choose at least one job for this receipt' };

  const seen = new Set();
  const lines = [];
  for (const line of allocations) {
    const workOrderId = String(line?.workOrderId || '').trim();
    if (!workOrderId) return { error: 'Choose a job for each amount' };
    if (seen.has(workOrderId)) return { error: 'A job can only be on a receipt once' };
    seen.add(workOrderId);
    const lineAmount = Number(line?.amount);
    if (!Number.isFinite(lineAmount) || lineAmount <= 0) {
      return { error: 'Each job needs an amount Brinks paid' };
    }
    lines.push({ workOrderId, amount: money(lineAmount) });
  }

  const deposit = brinksDepositVariance(amount, lines);
  return {
    value: {
      receiptDate,
      reference: String(input.reference || '').trim(),
      note: String(input.note || '').trim(),
      amount: money(amount),
      assigned: deposit.assigned,
      variance: deposit.variance,
      complete: input.complete === true,
      allocations: lines,
    },
  };
}

/** Sum of every receipt line for one work order. Null when no receipt includes it. */
export function paymentForWorkOrder(workOrderId, receipts = []) {
  const id = String(workOrderId || '');
  if (!id) return null;
  const lines = [];
  (Array.isArray(receipts) ? receipts : []).forEach((receipt) => {
    (receipt?.allocations || []).forEach((allocation) => {
      if (String(allocation?.workOrderId || '') !== id) return;
      lines.push({
        receiptId: receipt._id ? String(receipt._id) : '',
        receiptDate: receipt.receiptDate || null,
        reference: receipt.reference || '',
        amount: money(allocation.amount),
      });
    });
  });
  if (!lines.length) return null;
  const paidDate = lines
    .map((line) => asDate(line.receiptDate))
    .filter(Boolean)
    .sort((a, b) => a.getTime() - b.getTime())
    .at(-1) || null;
  return {
    paidAmount: money(lines.reduce((sum, line) => sum + line.amount, 0)),
    paidDate,
    lines,
  };
}

/** Receipt payments replace the paid amount stored on the ticket. */
export function ordersWithReceiptPayments(orders = [], receipts = []) {
  return (Array.isArray(orders) ? orders : []).map((order) => {
    const plain = plainOrder(order);
    const payment = paymentForWorkOrder(plain._id, receipts);
    if (!payment) return { ...plain, receiptPayments: [] };
    return {
      ...plain,
      paidAmount: payment.paidAmount,
      paidDate: payment.paidDate,
      variance: reconcileVariance(plain.amountDue, payment.paidAmount),
      receiptPayments: payment.lines,
    };
  });
}
