/** Purchase orders: create, receive, pay, and spread landed cost. */
import { normalizeSku } from '../lib/inventoryStock.js';
import { purchaseOrderMoney } from '../lib/purchaseOrderMoney.js';
import { applyLandedCostToLines, landedCostShares } from '../lib/landedCost.js';
import { computeServiceJobTotals } from '../lib/customerWork.js';
import { reconcileVariance } from '../lib/subcontractorWorkOrders.js';
import {
  Customer,
  InventoryItem,
  PurchaseOrder,
  Supplier,
  SupplierPayment,
} from '../models/index.js';
import { authMiddleware } from '../middleware/auth.js';
import { recordActivity } from '../middleware/activity.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { applyAndRecordStockMovement } from '../lib/inventoryMutations.js';

async function rememberPurchaseOrderOnJob(po) {
  if (!po?.customerId || !po?.serviceJobId) return;
  const customer = await Customer.findById(po.customerId);
  if (!customer) return;
  const job = customer.serviceJobs.id(po.serviceJobId);
  if (!job) return;
  const already = (job.purchaseOrders || []).some(
    (entry) => String(entry.purchaseOrderId) === String(po._id),
  );
  if (already) return;
  job.purchaseOrders.push({ purchaseOrderId: po._id, poNumber: po.poNumber });
  await customer.save();
}

export function registerPurchaseOrderRoutes(app) {
  // ===== PURCHASE ORDER ROUTES =====

  // Get all purchase orders
  app.get('/api/purchase-orders', authMiddleware, asyncHandler(async (req, res) => {
      const { status, supplierId } = req.query;
      let query = {};
      if (status) query.status = status;
      if (supplierId) query.supplier = supplierId;

      const pos = await PurchaseOrder.find(query)
        .populate('supplier', 'name adiAccount')
        .populate('createdBy', 'username')
        .sort({ orderDate: -1 });
      res.json(pos);
    }, { log: 'Error fetching purchase orders:' }));

  // Generate next PO number
  async function generatePONumber() {
    const year = new Date().getFullYear();
    const lastPO = await PurchaseOrder.findOne({
      poNumber: new RegExp(`^PO-${year}`)
    }).sort({ createdAt: -1 });

    if (!lastPO) {
      return `PO-${year}-0001`;
    }

    const lastNum = parseInt(lastPO.poNumber.split('-')[2]);
    const nextNum = (lastNum + 1).toString().padStart(4, '0');
    return `PO-${year}-${nextNum}`;
  }

  // Create purchase order
  app.post('/api/purchase-orders', authMiddleware, asyncHandler(async (req, res) => {
      const poNumber = await generatePONumber();
      const priced = Array.isArray(req.body?.items) && req.body.items.length
        ? purchaseOrderMoney(req.body)
        : {};
      const po = new PurchaseOrder({
        ...req.body,
        ...priced,
        poNumber,
        createdBy: req.user.id
      });
      await po.save();
      await rememberPurchaseOrderOnJob(po);

      // Update supplier's last order date and total spent
      await Supplier.findByIdAndUpdate(po.supplier, {
        lastOrderDate: po.orderDate,
        $inc: { totalSpent: po.total }
      });

      await recordActivity(req, {
        action: 'added',
        entityType: 'purchase-order',
        entityId: po._id,
        detail: `purchase order ${po.poNumber}`,
      });

      res.status(201).json(po);
    }, { log: 'Error creating purchase order:' }));

  // Update purchase order
  app.put('/api/purchase-orders/:id', authMiddleware, asyncHandler(async (req, res) => {
      const existing = await PurchaseOrder.findById(req.params.id);
      if (!existing) {
        return res.status(404).json({ msg: 'Purchase order not found' });
      }
      const patch = { ...req.body };
      delete patch.landedCostApplied;
      let nextTotal = null;
      if (Array.isArray(req.body?.items) && req.body.items.length) {
        const priced = purchaseOrderMoney(req.body);
        Object.assign(patch, priced);
        nextTotal = priced.total;
      }
      const previousStatus = existing.status;
      const nextStatus = patch.status || previousStatus;
      const previousTotal = Number(existing.total) || 0;
      const po = await PurchaseOrder.findByIdAndUpdate(
        req.params.id,
        patch,
        { new: true }
      ).populate('supplier', 'name');

      await recordActivity(req, {
        action: 'updated',
        entityType: 'purchase-order',
        entityId: po._id,
        detail: `purchase order ${po.poNumber || existing.poNumber}`,
      });

      if (existing.supplier) {
        let spendDelta = 0;
        if (previousStatus !== 'Cancelled' && nextStatus !== 'Cancelled' && nextTotal != null) {
          spendDelta = nextTotal - previousTotal;
        } else if (previousStatus !== 'Cancelled' && nextStatus === 'Cancelled') {
          spendDelta = -previousTotal;
        } else if (previousStatus === 'Cancelled' && nextStatus !== 'Cancelled') {
          spendDelta = nextTotal != null ? nextTotal : previousTotal;
        }
        if (spendDelta) {
          await Supplier.updateOne({ _id: existing.supplier }, { $inc: { totalSpent: spendDelta } });
        }
      }
      res.json(po);
    }, { log: 'Error updating purchase order:' }));

  app.post('/api/purchase-orders/:id/receive', authMiddleware, async (req, res) => {
    try {
      const po = await PurchaseOrder.findById(req.params.id);
      if (!po) {
        return res.status(404).json({ msg: 'Purchase order not found' });
      }
      if (po.status === 'Received' || po.status === 'Paid') {
        return res.status(400).json({ msg: 'Purchase order already received or paid' });
      }
      if (po.status === 'Cancelled') {
        return res.status(400).json({ msg: 'Cannot receive a cancelled purchase order' });
      }

      for (const line of po.items || []) {
        const sku = normalizeSku(line.sku);
        if (!sku) continue;
        const quantity = Number(line.quantity) || 0;
        if (quantity <= 0) continue;

        let item = await InventoryItem.findOne({ sku });
        if (!item) {
          item = await InventoryItem.create({
            name: line.description || sku,
            sku,
            currentStock: 0,
            lastPrice: Number(line.unitPrice) || 0,
            unit: line.unit || 'each',
          });
        }

        await applyAndRecordStockMovement({
          item,
          type: 'receive',
          quantity,
          unitCost: Number(line.unitPrice) || 0,
          reason: `Received ${po.poNumber}`,
          source: { kind: 'purchase-order', id: po._id.toString() },
          userId: req.user.id,
        });
      }

      po.status = 'Received';
      po.receivedDate = new Date();
      await po.save();
      await recordActivity(req, {
        action: 'received',
        entityType: 'purchase-order',
        entityId: po._id,
        detail: `purchase order ${po.poNumber}`,
      });
      const populated = await PurchaseOrder.findById(po._id).populate('supplier', 'name');
      res.json(populated);
    } catch (err) {
      if (err.statusCode === 400) {
        return res.status(400).json({ msg: err.message });
      }
      console.error('Error receiving purchase order:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  app.post('/api/purchase-orders/:id/pay', authMiddleware, asyncHandler(async (req, res) => {
      const po = await PurchaseOrder.findById(req.params.id);
      if (!po) {
        return res.status(404).json({ msg: 'Purchase order not found' });
      }
      if (po.status === 'Paid') {
        return res.status(400).json({ msg: 'Purchase order already paid' });
      }
      if (po.status !== 'Received') {
        return res.status(400).json({ msg: 'Receive the purchase order before recording payment' });
      }

      po.status = 'Paid';
      po.paidDate = new Date();
      await po.save();
      await recordActivity(req, {
        action: 'paid',
        entityType: 'purchase-order',
        entityId: po._id,
        detail: `purchase order ${po.poNumber}`,
      });

      const payment = await SupplierPayment.create({
        supplierId: po.supplier,
        purchaseOrderId: po._id,
        amount: Number(po.total) || 0,
        note: req.body?.note ? String(req.body.note) : '',
        paidAt: po.paidDate,
        createdBy: req.user.id,
      });

      const populated = await PurchaseOrder.findById(po._id).populate('supplier', 'name');
      res.json({ po: populated, payment });
    }, { log: 'Error paying purchase order:' }));

  function plainChargeLine(line) {
    const source = typeof line?.toObject === 'function' ? line.toObject() : (line || {});
    return {
      description: source.description || '',
      sku: source.sku || '',
      quantity: source.quantity,
      price: source.price,
      ...(source.paid != null && source.paid !== '' ? { paid: source.paid } : {}),
      ...(source.taxable === false ? { taxable: false } : {}),
      ...(source.inventoryDisposition ? { inventoryDisposition: source.inventoryDisposition } : {}),
      ...(source.supplierId ? { supplierId: source.supplierId } : {}),
      ...(source.inventoryItemId ? { inventoryItemId: source.inventoryItemId } : {}),
    };
  }

  app.post('/api/purchase-orders/:id/spread-landed-cost', authMiddleware, asyncHandler(async (req, res) => {
      const po = await PurchaseOrder.findById(req.params.id);
      if (!po) {
        return res.status(404).json({ msg: 'Purchase order not found' });
      }
      if (po.status !== 'Received' && po.status !== 'Paid') {
        return res.status(400).json({ msg: 'Receive the order before spreading tax and shipping' });
      }
      if (po.landedCostApplied) {
        return res.status(400).json({ msg: 'Tax and shipping are already on the part cost' });
      }
      const shares = landedCostShares(po.items, { tax: po.tax, shipping: po.shipping });
      if (!shares.some((share) => share.perUnit > 0)) {
        return res.status(400).json({ msg: 'This order has no tax or shipping to spread' });
      }

      let jobsUpdated = 0;
      const customers = await Customer.find({});
      for (const customer of customers) {
        let changed = false;
        for (const job of customer.serviceJobs || []) {
          const current = (job.chargeLines || []).map(plainChargeLine);
          const applied = applyLandedCostToLines(current, shares);
          if (!applied.updated) continue;
          const totals = computeServiceJobTotals({
            hoursWorked: job.hoursWorked,
            hourlyRate: job.hourlyRate,
            travelPay: job.travelPay,
            chargeLines: applied.lines,
            taxRate: job.taxRate,
          });
          job.chargeLines = applied.lines;
          job.laborPay = totals.laborPay;
          job.linesTotal = totals.linesTotal;
          job.tax = totals.tax;
          job.amountDue = totals.amountDue;
          job.variance = reconcileVariance(totals.amountDue, job.paidAmount);
          job.markModified('chargeLines');
          jobsUpdated += applied.updated;
          changed = true;
        }
        if (changed) await customer.save();
      }

      for (const share of shares) {
        if (!share.sku || !(share.perUnit > 0)) continue;
        await InventoryItem.updateOne({ sku: share.sku }, { $set: { lastPrice: share.landedUnit } });
      }

      po.landedCostApplied = true;
      await po.save();
      const populated = await PurchaseOrder.findById(po._id).populate('supplier', 'name');
      res.json({ po: populated, jobsUpdated });
    }, { log: 'Error spreading landed cost:' }));
}
