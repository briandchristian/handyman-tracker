/** Brinks work orders. Separate from customer installation projects. */
import { SUBCONTRACTOR_STATUS_FLOW, advanceStatus } from '../lib/jobStatus.js';
import {
  filterWorkOrdersByStatus,
  isKnownStatus,
  reconcileVariance,
  validateWorkOrder,
} from '../lib/subcontractorWorkOrders.js';
import { ordersWithReceiptPayments, paymentForWorkOrder } from '../lib/brinksReceipts.js';
import { BrinksReceipt, Customer, SubcontractorWorkOrder } from '../models/index.js';
import { authMiddleware, staffMiddleware } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { stampLaborCostRate } from '../lib/jobPricingSync.js';
import { syncJobParts } from '../lib/inventoryMutations.js';
import { attachWorkerPayRates } from '../lib/workOrderPay.js';

export function registerSubcontractorWorkOrderRoutes(app) {
  // ===== SUBCONTRACTOR WORK ORDERS (Brinks tickets; not Customer.projects) =====

  app.get('/api/subcontractor-work-orders', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const orders = await attachWorkerPayRates(
        await SubcontractorWorkOrder.find({}).sort({ createdAt: -1, scheduledDate: -1 }).lean()
      );
      const receipts = await BrinksReceipt.find({}).lean();
      const status = req.query.status;
      if (status && !isKnownStatus(status)) {
        return res.status(400).json({ msg: 'Invalid status' });
      }
      res.json(filterWorkOrdersByStatus(ordersWithReceiptPayments(orders, receipts), status));
    }, { log: 'Error listing subcontractor work orders:' }));

  app.post('/api/subcontractor-work-orders', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const checked = validateWorkOrder(req.body || {});
      if (checked.error) return res.status(400).json({ msg: checked.error });
      const synced = await syncJobParts({
        previous: [],
        next: checked.value.equipmentLines,
        source: { kind: 'subcontractor', id: 'new' },
        reason: checked.value.workOrderNumber,
        userId: req.user.id,
      });
      const order = await SubcontractorWorkOrder.create({
        ...await stampLaborCostRate(checked.value, null, req.user.id),
        equipmentLines: synced.lines,
        createdBy: req.user.id,
      });
      res.status(201).json(order);
    }, { log: 'Error creating subcontractor work order:' }));

  app.put('/api/subcontractor-work-orders/:id', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const checked = validateWorkOrder(req.body || {});
      if (checked.error) return res.status(400).json({ msg: checked.error });
      const existing = await SubcontractorWorkOrder.findById(req.params.id);
      if (existing) {
        checked.value.status = advanceStatus(existing.status, checked.value.status, SUBCONTRACTOR_STATUS_FLOW);
      }
      if (!existing) return res.status(404).json({ msg: 'Work order not found' });
      const receipts = await BrinksReceipt.find({ 'allocations.workOrderId': existing._id }).lean();
      const payment = paymentForWorkOrder(existing._id, receipts);
      if (payment) {
        checked.value.paidAmount = payment.paidAmount;
        checked.value.paidDate = payment.paidDate;
        checked.value.variance = reconcileVariance(checked.value.amountDue, payment.paidAmount);
      }
      const synced = await syncJobParts({
        previous: existing.equipmentLines,
        next: checked.value.equipmentLines,
        source: { kind: 'subcontractor', id: String(existing._id) },
        reason: checked.value.workOrderNumber,
        userId: req.user.id,
      });
      const order = await SubcontractorWorkOrder.findByIdAndUpdate(
        req.params.id,
        {
          ...await stampLaborCostRate(checked.value, existing, req.user.id),
          equipmentLines: synced.lines,
          updatedAt: new Date(),
        },
        { new: true, runValidators: true }
      );
      if (!order) return res.status(404).json({ msg: 'Work order not found' });
      res.json(order);
    }, { log: 'Error updating subcontractor work order:' }));

  app.delete('/api/subcontractor-work-orders/:id', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const order = await SubcontractorWorkOrder.findById(req.params.id);
      if (!order) return res.status(404).json({ msg: 'Work order not found' });
      await syncJobParts({
        previous: order.equipmentLines,
        next: [],
        source: { kind: 'subcontractor', id: String(order._id) },
        reason: order.workOrderNumber,
        userId: req.user.id,
      });
      await order.deleteOne();
      res.json({ msg: 'Work order deleted' });
    }, { log: 'Error deleting subcontractor work order:' }));
}
