/** Shelf counts, stock movements, and adding a part to a job or bid. */
import mongoose from 'mongoose';

import {
  applyJobUsageToProject,
  applyStockChange,
  jobAssignmentError,
  reconcileCount,
} from '../lib/inventoryStock.js';
import { lineForInventoryOnJob, totalsForJobLines } from '../lib/inventoryJobLine.js';
import { bidWithInventoryLine, lineForInventoryOnBid } from '../lib/inventoryBidLine.js';
import { normalizeServiceJobLines, serviceJobLines } from '../lib/customerWork.js';
import { mergedInventoryFields } from '../../src/utils/inventoryIdentity.js';
import { Customer, InventoryItem, InventoryMovement } from '../models/index.js';
import { authMiddleware } from '../middleware/auth.js';
import { recordActivity } from '../middleware/activity.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  adiQuoteFromBody,
  applyAndRecordStockMovement,
  ensureUniqueInventorySku,
  inventoryConflictResponse,
  inventoryPayloadFromBody,
  priceChangeFromBody,
  syncServiceJobParts,
} from '../lib/inventoryMutations.js';

export function registerInventoryRoutes(app) {
  // Get inventory items (with low stock alert)
  app.get('/api/inventory', authMiddleware, asyncHandler(async (req, res) => {
      const { lowStock } = req.query;
      let query = {};

      if (lowStock === 'true') {
        // Find items where currentStock < parLevel
        const items = await InventoryItem.find({
          parLevel: { $gt: 0 }
        }).populate('preferredSupplier', 'name adiAccount');

        const lowStockItems = items.filter(item => item.currentStock < item.parLevel);
        return res.json(lowStockItems);
      }

      const items = await InventoryItem.find(query)
        .populate('preferredSupplier', 'name adiAccount')
        .sort({ name: 1 });
      res.json(items);
    }, { log: 'Error fetching inventory:' }));

  // Create inventory item
  app.post('/api/inventory', authMiddleware, async (req, res) => {
    try {
      const data = inventoryPayloadFromBody(req.body);
      if (!data.name) {
        return res.status(400).json({ msg: 'Item name is required' });
      }
      if (!Number.isFinite(data.currentStock) || data.currentStock < 0) {
        return res.status(400).json({ msg: 'Stock cannot be negative' });
      }
      await ensureUniqueInventorySku(data.sku);
      if (data.sku == null) delete data.sku;
      const item = new InventoryItem(data);
      if (req.body.adiQuote) item.adiQuote = adiQuoteFromBody(req.body.adiQuote);
      await item.save();
      await item.populate('preferredSupplier', 'name adiAccount');
      await recordActivity(req, {
        action: 'added',
        entityType: 'inventory',
        entityId: item._id,
        detail: `inventory item ${item.name}`,
      });
      res.status(201).json(item);
    } catch (err) {
      if (inventoryConflictResponse(res, err)) return;
      console.error('Error creating inventory item:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  app.put('/api/inventory/:id', authMiddleware, async (req, res) => {
    try {
      const data = inventoryPayloadFromBody(req.body);
      if (!data.name) {
        return res.status(400).json({ msg: 'Item name is required' });
      }
      if (!Number.isFinite(data.currentStock) || data.currentStock < 0) {
        return res.status(400).json({ msg: 'Stock cannot be negative' });
      }
      await ensureUniqueInventorySku(data.sku, req.params.id);

      const existing = await InventoryItem.findById(req.params.id);
      if (!existing) {
        return res.status(404).json({ msg: 'Inventory item not found' });
      }

      existing.name = data.name;
      // A blank barcode is unset. Calling $unset on the document throws and blocks the save.
      if (data.sku == null) {
        existing.sku = undefined;
      } else {
        existing.sku = data.sku;
      }
      existing.supplierPartNumber = data.supplierPartNumber;
      existing.description = data.description;
      existing.category = data.category;
      existing.unit = data.unit;
      existing.parLevel = data.parLevel;
      existing.lastPrice = data.lastPrice;
      existing.autoReorder = data.autoReorder;
      existing.preferredSupplier = data.preferredSupplier;
      existing.currentStock = data.currentStock;
      if (req.body.adiQuote) {
        existing.adiQuote = adiQuoteFromBody(req.body.adiQuote);
      }
      if (req.body.replacePriceHistory === true) {
        const replacement = Array.isArray(req.body.priceHistory) ? req.body.priceHistory : [];
        existing.priceHistory = replacement.map(priceChangeFromBody).filter(Boolean);
      } else {
        const priceChange = priceChangeFromBody(req.body.priceChange);
        if (priceChange) {
          existing.priceHistory = [priceChange, ...(existing.priceHistory || [])];
        }
      }
      await existing.save();
      await existing.populate('preferredSupplier', 'name adiAccount');
      await recordActivity(req, {
        action: 'updated',
        entityType: 'inventory',
        entityId: existing._id,
        detail: `inventory item ${existing.name}`,
      });
      res.json(existing);
    } catch (err) {
      if (inventoryConflictResponse(res, err)) return;
      console.error('Error updating inventory item:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  app.post('/api/inventory/:id/stock', authMiddleware, async (req, res) => {
    try {
      const item = await InventoryItem.findById(req.params.id);
      if (!item) {
        return res.status(404).json({ msg: 'Inventory item not found' });
      }
      const { type, quantity, reason, unitCost, source, customerId, projectId } = req.body || {};
      const preview = applyStockChange(item.currentStock, { type, quantity });
      if (preview.error) {
        return res.status(400).json({ msg: preview.error });
      }

      const assignmentError = jobAssignmentError(preview.delta, { customerId, projectId, type });
      if (assignmentError) {
        return res.status(400).json({ msg: assignmentError });
      }

      let customer = null;
      let project = null;
      if (customerId && projectId) {
        customer = await Customer.findById(customerId);
        if (!customer) {
          return res.status(404).json({ msg: 'Customer not found' });
        }
        project = customer.projects.id(projectId);
        if (!project) {
          return res.status(404).json({ msg: 'Project not found' });
        }
      }

      const usedQty = type === 'untracked'
        ? Number(quantity)
        : (preview.delta < 0 ? -preview.delta : 0);
      const jobLabel = project ? `${customer.name} — ${project.name}` : '';
      let movementReason = reason != null ? String(reason) : '';
      if (!movementReason) {
        if (type === 'untracked' && jobLabel) movementReason = `Used on ${jobLabel}, never received into inventory`;
        else if (jobLabel && usedQty) movementReason = `Used on ${jobLabel}`;
        else if (type === 'set') movementReason = 'Physical count';
      }

      const result = await applyAndRecordStockMovement({
        item,
        type,
        quantity,
        reason: movementReason,
        unitCost,
        source: project
          ? { kind: 'job', id: `${customer._id}:${project._id}` }
          : (source || { kind: type === 'set' ? 'count' : 'manual' }),
        userId: req.user.id,
      });

      let jobMaterial = null;
      if (project && usedQty > 0) {
        jobMaterial = applyJobUsageToProject(project, item, usedQty, {
          chargedFromStock: type !== 'untracked',
        });
        await customer.save();
      }

      await result.item.populate('preferredSupplier', 'name adiAccount');
      const payload = { item: result.item, movement: result.movement };
      if (type === 'set') {
        const counted = reconcileCount(preview.previousStock, quantity);
        if (!counted.error) payload.reconcile = counted;
      }
      if (jobMaterial) payload.jobMaterial = jobMaterial;
      res.json(payload);
    } catch (err) {
      if (inventoryConflictResponse(res, err)) return;
      console.error('Error adjusting inventory stock:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  app.post('/api/inventory/:id/add-to-job', authMiddleware, async (req, res) => {
    try {
      const item = await InventoryItem.findById(req.params.id);
      if (!item) return res.status(404).json({ msg: 'Inventory item not found' });
      const built = lineForInventoryOnJob(item, req.body || {});
      if (built.error) return res.status(400).json({ msg: built.error });

      const customerId = String(req.body?.customerId || '');
      const jobId = String(req.body?.jobId || '');
      if (!mongoose.Types.ObjectId.isValid(customerId) || !mongoose.Types.ObjectId.isValid(jobId)) {
        return res.status(400).json({ msg: 'Choose a job' });
      }
      const customer = await Customer.findById(customerId);
      if (!customer) return res.status(404).json({ msg: 'Customer not found' });
      const job = customer.serviceJobs.id(jobId);
      if (!job) return res.status(404).json({ msg: 'Job not found' });

      const previous = serviceJobLines(job);
      const next = [...previous, built.line];
      const synced = await syncServiceJobParts({
        previous,
        next,
        source: { kind: 'service-job', id: `${customer._id}:${job._id}` },
        reason: job.name,
        userId: req.user.id,
      });
      const chargeLines = normalizeServiceJobLines({ chargeLines: synced?.lines || next });
      const totals = totalsForJobLines(job, chargeLines);
      job.chargeLines = chargeLines;
      job.parts = [];
      job.laborPay = totals.laborPay;
      job.linesTotal = totals.linesTotal;
      job.tax = totals.tax;
      job.amountDue = totals.amountDue;
      job.variance = totals.variance;
      await customer.save();
      const savedItem = await InventoryItem.findById(item._id);
      res.status(201).json({ job, item: savedItem });
    } catch (err) {
      if (err.statusCode === 400) return res.status(400).json({ msg: err.message });
      console.error('Error adding inventory to a job:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  app.post('/api/inventory/:id/add-to-bid', authMiddleware, asyncHandler(async (req, res) => {
      const item = await InventoryItem.findById(req.params.id);
      if (!item) return res.status(404).json({ msg: 'Inventory item not found' });

      const customerId = String(req.body?.customerId || '');
      const bidId = String(req.body?.bidId || '');
      if (!mongoose.Types.ObjectId.isValid(customerId) || !mongoose.Types.ObjectId.isValid(bidId)) {
        return res.status(400).json({ msg: 'Choose a bid' });
      }
      const customer = await Customer.findById(customerId);
      if (!customer) return res.status(404).json({ msg: 'Customer not found' });
      const bid = customer.bids.id(bidId);
      if (!bid) return res.status(404).json({ msg: 'Bid not found' });

      const built = lineForInventoryOnBid(item, {
        quantity: req.body?.quantity,
        markupPercent: bid.markupPercent,
      });
      if (built.error) return res.status(400).json({ msg: built.error });

      const updated = bidWithInventoryLine(bid, built.line);
      bid.lines = updated.lines;
      bid.linesTotal = updated.linesTotal;
      bid.quotedAmount = updated.quotedAmount;
      await customer.save();
      const savedItem = await InventoryItem.findById(item._id);
      res.status(201).json({ bid, item: savedItem });
    }, { log: 'Error adding inventory to a bid:' }));

  app.get('/api/inventory/:id/movements', authMiddleware, asyncHandler(async (req, res) => {
      const item = await InventoryItem.findById(req.params.id);
      if (!item) {
        return res.status(404).json({ msg: 'Inventory item not found' });
      }
      const movements = await InventoryMovement.find({ itemId: item._id }).sort({ createdAt: -1 });
      res.json(movements);
    }, { log: 'Error fetching inventory movements:' }));

  app.post('/api/inventory/merge', authMiddleware, async (req, res) => {
    try {
      const keeperId = String(req.body?.keeperId || '');
      const removeId = String(req.body?.removeId || '');
      if (!keeperId || !removeId || keeperId === removeId) {
        return res.status(400).json({ msg: 'Choose two different inventory items to merge' });
      }
      const keeper = await InventoryItem.findById(keeperId);
      const other = await InventoryItem.findById(removeId);
      if (!keeper || !other) {
        return res.status(404).json({ msg: 'Inventory item not found' });
      }
      const merged = mergedInventoryFields(keeper, other);
      if (merged.sku) {
        await ensureUniqueInventorySku(merged.sku, keeper._id);
        keeper.sku = merged.sku;
      } else {
        keeper.sku = undefined;
      }
      keeper.supplierPartNumber = merged.supplierPartNumber;
      keeper.currentStock = merged.currentStock;
      if (!(Number(keeper.lastPrice) > 0) && merged.lastPrice) keeper.lastPrice = merged.lastPrice;
      if (!String(keeper.description || '').trim() && merged.description) keeper.description = merged.description;
      await keeper.save();
      if (!merged.sku) {
        await InventoryItem.updateOne({ _id: keeper._id }, { $unset: { sku: 1 } });
      }
      await InventoryMovement.updateMany({ itemId: other._id }, { $set: { itemId: keeper._id } });
      await InventoryItem.findByIdAndDelete(other._id);
      await keeper.populate('preferredSupplier', 'name adiAccount');
      res.json(keeper);
    } catch (err) {
      if (inventoryConflictResponse(res, err)) return;
      console.error('Error merging inventory items:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  app.delete('/api/inventory/:id', authMiddleware, asyncHandler(async (req, res) => {
      const item = await InventoryItem.findByIdAndDelete(req.params.id);
      if (!item) {
        return res.status(404).json({ msg: 'Inventory item not found' });
      }
      await InventoryMovement.deleteMany({ itemId: item._id });
      await recordActivity(req, {
        action: 'deleted',
        entityType: 'inventory',
        entityId: item._id,
        detail: `inventory item ${item.name}`,
      });
      res.json({ msg: 'Inventory item deleted' });
    }, { log: 'Error deleting inventory item:' }));
}
