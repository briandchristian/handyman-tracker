/** Customers, installation projects, materials, bids, notes, and history. */
import mongoose from 'mongoose';

import { normalizeSku } from '../lib/inventoryStock.js';
import { PROJECT_STATUS_FLOW, advanceStatus } from '../lib/jobStatus.js';
import { reorderByIds } from '../../src/utils/bidMaterialsOrder.js';
import { inventoryItemsFromBidLines, inventoryConflictMessage } from '../../src/utils/inventoryFromBid.js';
import { supplierPriceLookupAccount } from '../../src/utils/adiIntegration.js';
import { projectInvoice } from '../lib/laborPricing.js';
import { normalizeProjectWorkType, serviceHistoryTypeFromProjectWorkType } from '../lib/projectWorkTypes.js';
import {
  collectAccountNumbers,
  collectJobNumbers,
  ensureJobIdentity,
  isUniqueNumber,
  nextAccountNumber,
  nextJobNumber,
  normalizeNumber,
} from '../lib/jobIdentity.js';
import { normalizeCustomerKind } from '../lib/customerPeople.js';
import {
  Customer,
  InventoryItem,
  LaborEntry,
  ServiceHistory,
  Supplier,
  User,
} from '../models/index.js';
import { authMiddleware, staffMiddleware } from '../middleware/auth.js';
import { recordActivity } from '../middleware/activity.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { findCustomerProject } from '../lib/jobRefs.js';
import { adiQuoteFromBody, applyAndRecordStockMovement, syncJobParts } from '../lib/inventoryMutations.js';

export function registerCustomerRoutes(app) {
  // Customer Routes (admin only; customers use GET/PUT /api/customer/me)
  app.get('/api/customers', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      await ensureJobIdentity(Customer);
      const customers = await Customer.find();
      res.json(customers);
    }, { log: 'Error fetching customers:' }));

  app.get('/api/customers/:id', authMiddleware, staffMiddleware, async (req, res) => {
    try {
      const customerId = req.params.id.trim();

      // Validate MongoDB ObjectId format
      if (!mongoose.Types.ObjectId.isValid(customerId)) {
        console.error('Invalid customer ID format:', customerId);
        return res.status(400).json({ msg: 'Invalid customer ID format', id: customerId });
      }

      // Try multiple query methods
      let customer = null;

      // Method 1: Try findById with string
      customer = await Customer.findById(customerId);

      // Method 2: If not found, try with ObjectId conversion
      if (!customer) {
        try {
          const objectId = new mongoose.Types.ObjectId(customerId);
          customer = await Customer.findById(objectId);
        } catch (objIdErr) {
          console.error('Error converting to ObjectId:', objIdErr);
        }
      }

      // Method 3: Try findOne with _id field
      if (!customer) {
        customer = await Customer.findOne({ _id: customerId });
      }

      // Method 4: Try findOne with _id as ObjectId
      if (!customer) {
        try {
          const objectId = new mongoose.Types.ObjectId(customerId);
          customer = await Customer.findOne({ _id: objectId });
        } catch (objIdErr) {
          console.error('Error with ObjectId findOne:', objIdErr);
        }
      }

      if (!customer) {
        return res.status(404).json({ 
          msg: 'Customer not found'
        });
      }

      // Ensure projects array exists
      if (!customer.projects) {
        customer.projects = [];
      }
      await ensureJobIdentity(Customer);
      const refreshed = await Customer.findById(customer._id);
      res.json(refreshed || customer);
    } catch (err) {
      console.error('Error fetching customer:', err);
      console.error('Error stack:', err.stack);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  // Staff opened the "New Customer Bid!" link. Hide that notice. Keep obtainedVia.
  app.put('/api/customers/:id/hero-bid-notice', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customerId = String(req.params.id || '').trim();
      if (!mongoose.Types.ObjectId.isValid(customerId)) {
        return res.status(400).json({ msg: 'Invalid customer ID format' });
      }
      const customer = await Customer.findById(customerId);
      if (!customer) return res.status(404).json({ msg: 'Customer not found' });
      customer.heroBidUnread = false;
      await customer.save();
      res.json({ heroBidUnread: false, obtainedVia: customer.obtainedVia || '' });
    }, { log: 'Error clearing hero bid notice:' }));

  app.post('/api/customers', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customerData = { ...req.body };
      // Ensure projects array is initialized
      if (!customerData.projects) {
        customerData.projects = [];
      }
      const existingCustomers = await Customer.find({}).select('accountNumber projects.jobNumber');
      const requestedAccount = normalizeNumber(customerData.accountNumber);
      if (requestedAccount && !isUniqueNumber(requestedAccount, collectAccountNumbers(existingCustomers))) {
        return res.status(400).json({ msg: 'Account number is already in use' });
      }
      customerData.accountNumber = requestedAccount || nextAccountNumber(collectAccountNumbers(existingCustomers));
      if (customerData.kind !== undefined) {
        const kind = normalizeCustomerKind(customerData.kind);
        if (kind === null) {
          return res.status(400).json({ msg: 'Customer type must be a business or a private individual' });
        }
        customerData.kind = kind;
      }
      const jobNumbers = collectJobNumbers(existingCustomers);
      customerData.projects = (customerData.projects || []).map((project) => {
        const requestedJob = normalizeNumber(project.jobNumber);
        if (requestedJob && !isUniqueNumber(requestedJob, jobNumbers)) {
          return { ...project, jobNumber: nextJobNumber(jobNumbers) };
        }
        const jobNumber = requestedJob || nextJobNumber(jobNumbers);
        jobNumbers.push(jobNumber);
        return { ...project, jobNumber };
      });
      const customer = new Customer(customerData);
      await customer.save();
      res.json(customer);
    }, { log: 'Error creating customer:' }));

  app.put('/api/customers/:id', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.id);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }

      // Name stays required. Email and phone update whenever they are sent, including a blank value.
      if (req.body.name) customer.name = req.body.name;
      if (req.body.email !== undefined) customer.email = req.body.email;
      if (req.body.phone !== undefined) customer.phone = req.body.phone;
      if (req.body.address !== undefined) customer.address = req.body.address;
      if (req.body.accountNumber !== undefined) {
        const nextAccount = normalizeNumber(req.body.accountNumber);
        if (nextAccount) {
          const others = await Customer.find({ _id: { $ne: customer._id } }).select('accountNumber');
          if (!isUniqueNumber(nextAccount, collectAccountNumbers(others))) {
            return res.status(400).json({ msg: 'Account number is already in use' });
          }
          customer.accountNumber = nextAccount;
        }
      }
      if (req.body.kind !== undefined) {
        const kind = normalizeCustomerKind(req.body.kind);
        if (kind === null) {
          return res.status(400).json({ msg: 'Customer type must be a business or a private individual' });
        }
        customer.kind = kind;
      }
      if (req.body.taxExempt !== undefined) {
        customer.taxExempt = req.body.taxExempt === true;
      }

      await customer.save();
      console.log('Customer updated:', customer.name);
      res.json(customer);
    }, { log: 'Error updating customer:' }));

  app.delete('/api/customers/:id', authMiddleware, staffMiddleware, async (req, res) => {
    await Customer.findByIdAndDelete(req.params.id);
    res.json({ msg: 'Customer deleted' });
  });

  // Project Routes (nested under customer, admin only)
  app.post('/api/customers/:customerId/projects', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }
      const existingCustomers = await Customer.find({}).select('projects.jobNumber');
      const jobNumbers = collectJobNumbers(existingCustomers);
      const requestedJob = normalizeNumber(req.body?.jobNumber);
      if (requestedJob && !isUniqueNumber(requestedJob, jobNumbers)) {
        return res.status(400).json({ msg: 'Job number is already in use' });
      }
      customer.projects.push({
        ...req.body,
        jobNumber: requestedJob || nextJobNumber(jobNumbers),
      });
      await customer.save();
      // Return the newly created project (last one in the array)
      const newProject = customer.projects[customer.projects.length - 1];
      res.json(newProject);
    }, { log: 'Error creating project:' }));

  app.delete('/api/customers/:customerId/projects/:projectId', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }

      // Use pull instead of remove
      customer.projects.pull(req.params.projectId);
      await customer.save();

      console.log('Project deleted:', req.params.projectId);
      res.json({ msg: 'Project deleted' });
    }, { log: 'Error deleting project:' }));

  app.put('/api/customers/:customerId/projects/:projectId', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }
      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }
      const { name, description, equipmentCategories, workType, jobNumber } = req.body || {};
      if (name !== undefined) project.name = String(name).trim();
      if (description !== undefined) project.description = String(description).trim();
      if (workType !== undefined) project.workType = normalizeProjectWorkType(workType);
      if (jobNumber !== undefined) {
        const nextJob = normalizeNumber(jobNumber);
        if (nextJob) {
          const others = await Customer.find({}).select('projects.jobNumber');
          const used = collectJobNumbers(others).filter((value) => value !== project.jobNumber);
          if (!isUniqueNumber(nextJob, used)) {
            return res.status(400).json({ msg: 'Job number is already in use' });
          }
          project.jobNumber = nextJob;
        }
      }
      if (req.body?.customerLaborRate != null && req.body.customerLaborRate !== '') {
        const rate = Number(req.body.customerLaborRate);
        if (!Number.isFinite(rate) || rate < 0) {
          return res.status(400).json({ msg: 'customerLaborRate must be a non-negative number' });
        }
        const previous = Number(project.customerLaborRate);
        project.customerLaborRate = rate;
        project.laborPriced = true;
        const entries = await LaborEntry.find({
          customerId: customer._id,
          projectId: project._id,
        }).lean();
        project.billAmount = projectInvoice({
          billAmount: project.billAmount,
          materials: project.materials,
          entries,
          customerLaborRate: rate,
          laborPriced: true,
        });
        if (previous !== rate) {
          await recordActivity(req, {
            action: 'changed the customer labor rate',
            entityType: 'project',
            entityId: project._id,
            detail: `from $${Number.isFinite(previous) ? previous : 0} to $${rate} on ${project.name || 'a project'}`,
            customerId: customer._id,
            projectId: project._id,
          });
        }
      }
      if (equipmentCategories && typeof equipmentCategories === 'object') {
        const ec = equipmentCategories;
        if (!project.equipmentCategories) {
          project.equipmentCategories = {};
        }
        if (ec.burglarAlarm !== undefined) project.equipmentCategories.burglarAlarm = Boolean(ec.burglarAlarm);
        if (ec.fireAlarm !== undefined) project.equipmentCategories.fireAlarm = Boolean(ec.fireAlarm);
        if (ec.accessControl !== undefined) project.equipmentCategories.accessControl = Boolean(ec.accessControl);
        if (ec.cctv !== undefined) project.equipmentCategories.cctv = Boolean(ec.cctv);
        if (ec.monitoring !== undefined) project.equipmentCategories.monitoring = Boolean(ec.monitoring);
      }
      await customer.save();
      res.json({ msg: 'Project updated', project });
    }, { log: 'Error updating project:' }));

  app.put('/api/customers/:customerId/projects/:projectId/bid', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }
      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }
      project.bidAmount = req.body.bidAmount;
      project.status = advanceStatus(project.status, 'Bidded', PROJECT_STATUS_FLOW);
      await customer.save();
      res.json(project);
    }, { log: 'Error updating bid:' }));

  app.put('/api/customers/:customerId/projects/:projectId/bill', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }
      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }
      project.billAmount = req.body.billAmount;
      project.status = advanceStatus(project.status, 'Billed', PROJECT_STATUS_FLOW);
      await customer.save();
      res.json(project);
    }, { log: 'Error updating bill:' }));

  app.put('/api/customers/:customerId/projects/:projectId/paid', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }
      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }

      const paidToDate = Number(req.body?.paidToDate);
      if (!Number.isFinite(paidToDate) || paidToDate < 0) {
        return res.status(400).json({ msg: 'paidToDate must be a valid non-negative number' });
      }

      project.paidToDate = paidToDate;
      await customer.save();
      res.json(project);
    }, { log: 'Error updating paid to date:' }));

  app.put('/api/customers/:customerId/projects/:projectId/tax-rate', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }
      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }

      const taxRate = Number(req.body?.taxRate);
      if (!Number.isFinite(taxRate) || taxRate < 0) {
        return res.status(400).json({ msg: 'taxRate must be a valid non-negative number' });
      }

      project.taxRate = taxRate;
      await customer.save();
      res.json(project);
    }, { log: 'Error updating tax rate:' }));

  app.put('/api/customers/:customerId/projects/:projectId/schedule', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }
      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }
      project.scheduleDate = req.body.scheduleDate;
      project.status = advanceStatus(project.status, 'Scheduled', PROJECT_STATUS_FLOW);
      await customer.save();
      res.json(project);
    }, { log: 'Error updating schedule:' }));

  app.put('/api/customers/:customerId/projects/:projectId/complete', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      console.log('Marking project as complete - Customer ID:', req.params.customerId, 'Project ID:', req.params.projectId);

      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        console.error('Customer not found:', req.params.customerId);
        return res.status(404).json({ msg: 'Customer not found', customerId: req.params.customerId });
      }

      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        console.error('Project not found:', req.params.projectId);
        const availableProjects = customer.projects.map(p => ({ id: p._id.toString(), name: p.name }));
        console.log('Available projects:', availableProjects);
        return res.status(404).json({ 
          msg: 'Project not found', 
          projectId: req.params.projectId,
          availableProjects 
        });
      }

      const completedAt = project.completedAt || new Date();
      const alreadyCompleted = Boolean(project.completedAt);
      project.status = advanceStatus(project.status, 'Completed', PROJECT_STATUS_FLOW);
      project.completedAt = completedAt;
      await customer.save();

      if (alreadyCompleted) {
        res.json(project);
        return;
      }

      const historyEntry = new ServiceHistory({
        customerId: customer._id,
        projectId: project._id,
        customerName: customer.name,
        customerPhone: customer.phone || '',
        customerAddress: customer.address || '',
        projectName: project.name,
        summary: project.description || project.name,
        details: '',
        type: serviceHistoryTypeFromProjectWorkType(project.workType),
        completedAt,
        editHistory: []
      });
      await historyEntry.save();

      console.log('Project marked as completed:', project.name);
      res.json(project);
    }, { log: 'Error marking project as completed:' }));

  // Installation and Service History (Phase 1 & 2)
  app.get('/api/customers/:customerId/history', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const list = await ServiceHistory.find({ customerId: req.params.customerId })
        .sort({ completedAt: -1 })
        .lean();
      res.json(list);
    }, { log: 'Error fetching customer history:' }));

  // Export route must be defined before the general list route so /export is matched first
  app.get('/api/installation-history/export', authMiddleware, staffMiddleware, async (req, res) => {
    try {
      const idStrs = req.query.ids ? req.query.ids.split(',').map(id => id.trim()).filter(Boolean) : null;
      const objectIds = idStrs && idStrs.length > 0
        ? idStrs.filter(id => mongoose.Types.ObjectId.isValid(id)).map(id => new mongoose.Types.ObjectId(id))
        : [];
      const query = objectIds.length > 0 ? { _id: { $in: objectIds } } : {};
      const list = await ServiceHistory.find(query).sort({ completedAt: -1 }).lean();

      const headers = ['Customer Name', 'Phone', 'Address', 'Project Name', 'Summary', 'Type', 'Completed At', 'Details', 'Edit Count'];
      const escape = (v) => {
        const s = String(v == null ? '' : v);
        return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const rows = list.map(e => [
        escape(e.customerName),
        escape(e.customerPhone || ''),
        escape(e.customerAddress || ''),
        escape(e.projectName),
        escape(e.summary),
        escape(e.type),
        escape(e.completedAt ? new Date(e.completedAt).toISOString() : ''),
        escape(e.details),
        escape((e.editHistory && e.editHistory.length) || 0)
      ]);
      const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="installation-service-history.csv"');
      res.send(csv);
    } catch (err) {
      console.error('Error exporting history:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  app.get('/api/installation-history', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      let query = {};
      if (req.query.customerId) {
        const customerIdStr = req.query.customerId.trim();
        if (!mongoose.Types.ObjectId.isValid(customerIdStr)) {
          return res.status(400).json({ msg: 'Invalid customer ID format' });
        }
        query.customerId = new mongoose.Types.ObjectId(customerIdStr);
      }
      const list = await ServiceHistory.find(query).sort({ completedAt: -1 }).lean();
      res.json(list);
    }, { log: 'Error fetching installation history:' }));

  app.put('/api/installation-history/:id', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const entry = await ServiceHistory.findById(req.params.id);
      if (!entry) return res.status(404).json({ msg: 'History entry not found' });

      const changes = [];
      if (req.body.summary !== undefined && req.body.summary !== entry.summary) {
        changes.push(`summary: "${entry.summary}" → "${req.body.summary}"`);
        entry.summary = req.body.summary;
      }
      if (req.body.details !== undefined && req.body.details !== entry.details) {
        changes.push(`details: "${entry.details || ''}" → "${req.body.details}"`);
        entry.details = req.body.details;
      }
      if (req.body.completedAt !== undefined) {
        const oldVal = entry.completedAt ? entry.completedAt.toISOString() : '';
        const newVal = new Date(req.body.completedAt).toISOString();
        if (oldVal !== newVal) {
          changes.push(`completedAt: ${oldVal} → ${newVal}`);
          entry.completedAt = new Date(req.body.completedAt);
        }
      }

      if (changes.length > 0) {
        const user = await User.findById(req.user.id);
        entry.editHistory.push({
          editedBy: req.user.id,
          editedByUsername: user ? user.username : 'unknown',
          editedAt: new Date(),
          changes: changes.join('; ')
        });
      }
      await entry.save();
      res.json(entry);
    }, { log: 'Error updating history entry:' }));

  app.post('/api/customers/:customerId/projects/:projectId/materials', authMiddleware, staffMiddleware, async (req, res) => {
    try {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }

      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }

      const { item, quantity, cost, markup, taxable, sku, sold } = req.body || {};
      const qty = Number(quantity);
      const skuValue = normalizeSku(sku);
      let unitCost = cost === undefined || cost === null || cost === '' ? undefined : Number(cost);
      if (unitCost === undefined || Number.isNaN(unitCost)) {
        const priced = skuValue ? await InventoryItem.findOne({ sku: skuValue }) : null;
        unitCost = Number(priced?.lastPrice) || 0;
      }
      const hasSold = !(sold === '' || sold == null);
      const synced = await syncJobParts({
        previous: [],
        next: [{ description: item, sku: skuValue || '', quantity: qty, paid: unitCost }],
        source: { kind: 'job', id: `${customer._id}:${project._id}` },
        reason: project.name,
        userId: req.user.id,
      });
      const stamped = synced.lines[0] || {};

      project.materials.push({
        item,
        sku: skuValue || undefined,
        inventoryItemId: stamped.inventoryItemId,
        quantity: qty,
        cost: Number(unitCost || 0),
        ...(hasSold ? { sold: Number(sold) || 0 } : {}),
        markup: Number(markup || 0),
        taxable: taxable === undefined ? true : Boolean(taxable),
        purchasedForJob: true,
      });
      await customer.save();

      console.log('Material added to project:', project.name);
      res.json(project.materials);
    } catch (err) {
      if (err.statusCode === 400) {
        return res.status(400).json({ msg: err.message });
      }
      console.error('Error adding material:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  app.put('/api/customers/:customerId/projects/:projectId/materials/:materialId', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }

      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }

      const material = project.materials.id(req.params.materialId);
      if (!material) {
        return res.status(404).json({ msg: 'Material not found' });
      }

      const { item, quantity, cost, markup, taxable } = req.body;

      if (material.purchasedForJob && (quantity !== undefined || item !== undefined)) {
        await syncJobParts({
          previous: [{ description: material.item, sku: material.sku, quantity: material.quantity, paid: material.cost }],
          next: [{
            description: item !== undefined ? item : material.item,
            sku: material.sku,
            quantity: quantity !== undefined ? quantity : material.quantity,
            paid: cost !== undefined ? cost : material.cost,
          }],
          source: { kind: 'job', id: `${customer._id}:${project._id}` },
          reason: project.name,
          userId: req.user.id,
        });
      }

      if (item !== undefined) material.item = String(item).trim();
      if (quantity !== undefined) material.quantity = Number(quantity);
      if (cost !== undefined) material.cost = Number(cost);
      if (req.body?.sold !== undefined) material.sold = req.body.sold === '' ? undefined : Number(req.body.sold);
      if (markup !== undefined) material.markup = Number(markup);
      if (taxable !== undefined) material.taxable = Boolean(taxable);

      await customer.save();
      res.json({ msg: 'Material updated', materials: project.materials });
    }, { log: 'Error updating material:' }));

  app.delete('/api/customers/:customerId/projects/:projectId/materials/:materialId', authMiddleware, staffMiddleware, async (req, res) => {
    try {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }

      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }

      const material = project.materials.id(req.params.materialId);
      if (material?.purchasedForJob) {
        await syncJobParts({
          previous: [{ description: material.item, sku: material.sku, quantity: material.quantity, paid: material.cost }],
          next: [],
          source: { kind: 'job', id: `${customer._id}:${project._id}` },
          reason: project.name,
          userId: req.user.id,
        });
      } else if ((material?.sku || material?.inventoryItemId) && material.chargedFromStock !== false) {
        const stockItem = material.inventoryItemId
          ? await InventoryItem.findById(material.inventoryItemId)
          : await InventoryItem.findOne({ sku: normalizeSku(material.sku) });
        if (stockItem) {
          await applyAndRecordStockMovement({
            item: stockItem,
            type: 'add',
            quantity: Number(material.quantity) || 0,
            reason: `Removed from ${project.name}`,
            source: { kind: 'job', id: `${customer._id}:${project._id}` },
            userId: req.user.id,
          });
        }
      }

      project.materials.pull(req.params.materialId);
      await customer.save();

      console.log('Material deleted:', req.params.materialId);
      res.json({ msg: 'Material deleted', materials: project.materials });
    } catch (err) {
      if (err.statusCode === 400) {
        return res.status(400).json({ msg: err.message });
      }
      console.error('Error deleting material:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });

  app.post('/api/customers/:customerId/projects/:projectId/bid-materials', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      const found = findCustomerProject(customer, req.params.projectId);
      if (found.error) return res.status(found.error.status).json({ msg: found.error.msg });
      const { project } = found;
      if (!project.bidMaterials) project.bidMaterials = [];
      const item = String(req.body?.item || '').trim();
      const quantity = Number(req.body?.quantity);
      const estimate = Number(req.body?.estimate);
      if (!item || !Number.isFinite(quantity) || quantity <= 0) {
        return res.status(400).json({ msg: 'item and a positive quantity are required' });
      }
      project.bidMaterials.push({
        item,
        sku: req.body?.sku ? String(req.body.sku).trim() : undefined,
        quantity,
        estimate: Number.isFinite(estimate) && estimate >= 0 ? estimate : 0,
      });
      await customer.save();
      res.json(project.bidMaterials);
    }, { log: 'Error adding bid worksheet line:' }));

  app.post('/api/customers/:customerId/projects/:projectId/bid-materials/copy-to-job', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      const found = findCustomerProject(customer, req.params.projectId);
      if (found.error) return res.status(found.error.status).json({ msg: found.error.msg });
      const { project } = found;
      (project.bidMaterials || []).forEach((line) => {
        project.materials.push({
          item: line.item,
          sku: line.sku || undefined,
          quantity: Number(line.quantity) || 0,
          cost: Number(line.estimate) || 0,
          markup: 0,
          taxable: true,
          chargedFromStock: false,
        });
      });
      await customer.save();
      res.json({ materials: project.materials, bidMaterials: project.bidMaterials });
    }, { log: 'Error copying bid worksheet to job materials:' }));

  app.post('/api/customers/:customerId/projects/:projectId/bid-materials/reorder', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      const found = findCustomerProject(customer, req.params.projectId);
      if (found.error) return res.status(found.error.status).json({ msg: found.error.msg });
      const { project } = found;
      let ordered;
      try {
        ordered = reorderByIds([...(project.bidMaterials || [])], req.body?.orderedIds);
      } catch (err) {
        return res.status(400).json({ msg: err.message });
      }
      const stored = ordered.map((line) => (typeof line.toObject === 'function' ? line.toObject() : line));
      if (!project.bidMaterials) project.bidMaterials = [];
      project.bidMaterials.splice(0, project.bidMaterials.length, ...stored);
      await customer.save();
      res.json(project.bidMaterials);
    }, { log: 'Error reordering bid worksheet:' }));

  app.post('/api/customers/:customerId/projects/:projectId/bid-materials/send-to-inventory', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      const found = findCustomerProject(customer, req.params.projectId);
      if (found.error) return res.status(found.error.status).json({ msg: found.error.msg });
      const requestedIds = Array.isArray(req.body?.lineIds) ? req.body.lineIds.map((id) => String(id)) : null;
      const lines = (found.project.bidMaterials || []).filter((line) => (
        !requestedIds || requestedIds.includes(String(line._id))
      ));
      const existing = await InventoryItem.find().select('name sku supplierPartNumber currentStock');
      const overwrite = req.body?.overwrite === true;
      const supplierDocs = await Supplier.find().select('name adiAccount');
      const adiSupplier = supplierDocs.find((supplier) => supplierPriceLookupAccount(supplier));
      const plan = inventoryItemsFromBidLines(lines, existing, {
        overwrite,
        preferredSupplierId: adiSupplier?._id || null,
      });
      if (plan.conflicts.length) {
        return res.status(409).json({
          msg: inventoryConflictMessage(plan.conflicts),
          conflicts: plan.conflicts,
        });
      }
      const saved = [];
      for (const draft of plan.created) {
        const payload = { ...draft };
        if (payload.sku == null) delete payload.sku;
        const item = new InventoryItem(payload);
        await item.save();
        saved.push(item);
      }
      let updatedCount = 0;
      for (const update of plan.updates) {
        const item = await InventoryItem.findById(update._id);
        if (!item) continue;
        item.name = update.name;
        item.supplierPartNumber = update.supplierPartNumber;
        item.lastPrice = update.lastPrice;
        if (!item.preferredSupplier && adiSupplier?._id) item.preferredSupplier = adiSupplier._id;
        await item.save();
        updatedCount += 1;
      }
      res.json({
        createdCount: saved.length,
        updatedCount,
        createdParts: saved.map((item) => item.supplierPartNumber).filter(Boolean),
        updatedParts: plan.updates.map((update) => update.supplierPartNumber).filter(Boolean),
      });
    }, { log: 'Error sending bid worksheet to inventory:' }));

  app.put('/api/customers/:customerId/projects/:projectId/bid-materials/:bidMaterialId', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      const found = findCustomerProject(customer, req.params.projectId);
      if (found.error) return res.status(found.error.status).json({ msg: found.error.msg });
      const line = found.project.bidMaterials.id(req.params.bidMaterialId);
      if (!line) return res.status(404).json({ msg: 'Bid worksheet line not found' });
      if (req.body?.item !== undefined) {
        const item = String(req.body.item).trim();
        if (!item) return res.status(400).json({ msg: 'item and a positive quantity are required' });
        line.item = item;
      }
      if (req.body?.quantity !== undefined) {
        const quantity = Number(req.body.quantity);
        if (!Number.isFinite(quantity) || quantity <= 0) {
          return res.status(400).json({ msg: 'item and a positive quantity are required' });
        }
        line.quantity = quantity;
      }
      if (req.body?.estimate !== undefined) {
        const estimate = Number(req.body.estimate);
        line.estimate = Number.isFinite(estimate) && estimate >= 0 ? estimate : 0;
      }
      if (req.body?.sku !== undefined) {
        const nextSku = String(req.body.sku).trim();
        if (nextSku !== String(line.sku || '') && req.body?.adiQuote === undefined) {
          line.adiQuote = undefined;
        }
        line.sku = nextSku;
      }
      if (req.body?.adiQuote) line.adiQuote = adiQuoteFromBody(req.body.adiQuote);
      await customer.save();
      res.json({ msg: 'Bid worksheet line updated', bidMaterials: found.project.bidMaterials });
    }, { log: 'Error updating bid worksheet line:' }));

  app.delete('/api/customers/:customerId/projects/:projectId/bid-materials/:bidMaterialId', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      const found = findCustomerProject(customer, req.params.projectId);
      if (found.error) return res.status(found.error.status).json({ msg: found.error.msg });
      const line = found.project.bidMaterials.id(req.params.bidMaterialId);
      if (!line) return res.status(404).json({ msg: 'Bid worksheet line not found' });
      found.project.bidMaterials.pull(req.params.bidMaterialId);
      await customer.save();
      res.json({ msg: 'Bid worksheet line deleted', bidMaterials: found.project.bidMaterials });
    }, { log: 'Error deleting bid worksheet line:' }));

  app.post('/api/customers/:customerId/projects/:projectId/payments', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.params.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }
      const project = customer.projects.id(req.params.projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }
      const amount = Number(req.body?.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ msg: 'Payment amount must be greater than zero' });
      }
      if (!project.payments) project.payments = [];
      project.payments.push({
        amount,
        note: req.body?.note ? String(req.body.note) : '',
        paidAt: new Date(),
        createdBy: req.user.id,
      });
      project.paidToDate = project.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      await customer.save();
      res.status(201).json({
        paidToDate: project.paidToDate,
        payments: project.payments,
      });
    }, { log: 'Error recording project payment:' }));

  app.post('/api/customers/:customerId/projects/:projectId/notes', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const { customerId, projectId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(customerId)) {
        return res.status(400).json({ msg: 'Invalid customer ID format' });
      }
      if (!mongoose.Types.ObjectId.isValid(projectId)) {
        return res.status(400).json({ msg: 'Invalid project ID format' });
      }
      const customer = await Customer.findById(customerId);
      if (!customer) return res.status(404).json({ msg: 'Customer not found' });
      const project = customer.projects.id(projectId);
      if (!project) return res.status(404).json({ msg: 'Project not found' });
      const { text } = req.body;
      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ msg: 'Note text is required' });
      }
      if (!project.notes) project.notes = [];
      project.notes.push({ text: text.trim(), addedAt: new Date() });
      await customer.save();
      res.status(201).json(project.notes);
    }, { log: 'Error adding note:' }));

  app.put('/api/customers/:customerId/projects/:projectId/notes/:noteId', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const { customerId, projectId, noteId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(customerId)) {
        return res.status(400).json({ msg: 'Invalid customer ID format' });
      }
      if (!mongoose.Types.ObjectId.isValid(projectId)) {
        return res.status(400).json({ msg: 'Invalid project ID format' });
      }
      if (!mongoose.Types.ObjectId.isValid(noteId)) {
        return res.status(400).json({ msg: 'Invalid note ID format' });
      }

      const customer = await Customer.findById(customerId);
      if (!customer) return res.status(404).json({ msg: 'Customer not found' });

      const project = customer.projects.id(projectId);
      if (!project) return res.status(404).json({ msg: 'Project not found' });

      const note = project.notes.id(noteId);
      if (!note) return res.status(404).json({ msg: 'Note not found' });

      const { text } = req.body;
      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ msg: 'Note text is required' });
      }

      note.text = text.trim();
      await customer.save();
      res.json({ msg: 'Note updated', notes: project.notes });
    }, { log: 'Error updating note:' }));

  app.delete('/api/customers/:customerId/projects/:projectId/notes/:noteId', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const { customerId, projectId, noteId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(customerId)) {
        return res.status(400).json({ msg: 'Invalid customer ID format' });
      }
      if (!mongoose.Types.ObjectId.isValid(projectId)) {
        return res.status(400).json({ msg: 'Invalid project ID format' });
      }
      if (!mongoose.Types.ObjectId.isValid(noteId)) {
        return res.status(400).json({ msg: 'Invalid note ID format' });
      }

      const customer = await Customer.findById(customerId);
      if (!customer) return res.status(404).json({ msg: 'Customer not found' });

      const project = customer.projects.id(projectId);
      if (!project) return res.status(404).json({ msg: 'Project not found' });

      const note = project.notes.id(noteId);
      if (!note) return res.status(404).json({ msg: 'Note not found' });

      project.notes.pull(noteId);
      await customer.save();
      res.json({ msg: 'Note deleted', notes: project.notes });
    }, { log: 'Error deleting note:' }));
}
