/** One Brinks payment, split across the work orders it covers. */
import { validateBrinksReceipt, brinksDepositVariance } from '../lib/brinksReceipts.js';
import { BrinksReceipt, SubcontractorWorkOrder } from '../models/index.js';
import { adminMiddleware, authMiddleware } from '../middleware/auth.js';
import { recordActivity } from '../middleware/activity.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { syncWorkOrderPayments } from '../lib/workOrderPay.js';

export function registerBrinksReceiptRoutes(app) {
  app.post('/api/brinks-receipts', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const checked = validateBrinksReceipt(req.body || {});
      if (checked.error) return res.status(400).json({ msg: checked.error });
      const ids = checked.value.allocations.map((line) => line.workOrderId);
      const found = await SubcontractorWorkOrder.find({ _id: { $in: ids } }).select('_id').lean();
      if (found.length !== ids.length) return res.status(400).json({ msg: 'Work order not found' });
      const receipt = await BrinksReceipt.create({
        ...checked.value,
        createdBy: req.user.id,
      });
      await syncWorkOrderPayments(ids);
      const reference = checked.value.reference ? ` ${checked.value.reference}` : '';
      await recordActivity(req, {
        action: 'recorded',
        entityType: 'brinks-receipt',
        entityId: receipt._id,
        detail: `a $${checked.value.amount.toFixed(2)} Brinks receipt${reference} across ${ids.length} jobs`,
      });
      res.status(201).json(receipt);
    }, { log: 'Error recording Brinks receipt:' }));

  app.put('/api/brinks-receipts/:id', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      if (typeof req.body?.complete !== 'boolean') {
        return res.status(400).json({ msg: 'Decide whether the deposit is complete' });
      }
      const receipt = await BrinksReceipt.findById(req.params.id);
      if (!receipt) return res.status(404).json({ msg: 'Receipt not found' });
      receipt.complete = req.body.complete;
      receipt.variance = brinksDepositVariance(receipt.amount, receipt.allocations).variance;
      receipt.updatedAt = new Date();
      await receipt.save();
      const decision = receipt.complete ? 'complete' : 'open';
      await recordActivity(req, {
        action: 'updated',
        entityType: 'brinks-receipt',
        entityId: receipt._id,
        detail: `a Brinks deposit as ${decision}`,
      });
      res.json(receipt);
    }, { log: 'Error updating Brinks receipt:' }));

  app.delete('/api/brinks-receipts/:id', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const receipt = await BrinksReceipt.findById(req.params.id);
      if (!receipt) return res.status(404).json({ msg: 'Receipt not found' });
      const ids = (receipt.allocations || []).map((line) => line.workOrderId);
      await receipt.deleteOne();
      await syncWorkOrderPayments(ids);
      await recordActivity(req, {
        action: 'deleted',
        entityType: 'brinks-receipt',
        entityId: req.params.id,
        detail: 'a Brinks receipt',
      });
      res.json({ msg: 'Receipt deleted' });
    }, { log: 'Error deleting Brinks receipt:' }));
}
