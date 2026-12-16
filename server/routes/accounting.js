/** Checking import, expenses, sales tax, and the accounting summary. */
import mongoose from 'mongoose';

import { buildAccountingSummary, serviceJobForAccounting } from '../lib/accountingSummary.js';
import { buildTennesseeSalesTax, salesFromCustomers } from '../lib/tennesseeSalesTax.js';
import {
  categorizeCheckingLine,
  checkingStatementBook,
  inventoryReleaseError,
  noteOnCheckingLine,
  parseCheckingCsv,
  planCheckingImport,
  statementDateRange,
  statementFromStoredLines,
  withStoredStatement,
} from '../lib/checkingImport.js';
import { subcontractorJobForAccounting } from '../lib/jobParts.js';
import { normalizeCostCenterCode } from '../lib/costCenters.js';
import { ensureCostCenters } from '../lib/seedCostCenters.js';
import {
  BrinksReceipt,
  CheckingLine,
  CheckingStatement,
  CostCenter,
  Customer,
  Expense,
  LaborEntry,
  PurchaseOrder,
  SubcontractorWorkOrder,
  SupplierPayment,
} from '../models/index.js';
import {
  adminMiddleware,
  authMiddleware,
  isAdminRole,
  staffMiddleware,
} from '../middleware/auth.js';
import { recordActivity } from '../middleware/activity.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { assertJobRef, dateQuery, jobRefMoveError } from '../lib/jobRefs.js';
import { attachWorkerPayRates } from '../lib/workOrderPay.js';

export function registerAccountingRoutes(app) {
  app.get('/api/accounting/checking-lines', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const lines = await CheckingLine.find({}).sort({ postedDate: -1, createdAt: -1 });
      res.json(lines);
    }, { log: 'Error listing checking lines:' }));

  app.get('/api/accounting/checking-statements', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const docs = await CheckingStatement.find({}).lean();
      const book = checkingStatementBook(docs);
      if (book.current) return res.json(book);
      const lines = await CheckingLine.find({}).select('postedDate createdAt').lean();
      res.json(withStoredStatement(book, lines));
    }, { log: 'Error listing checking statements:' }));

  app.post('/api/accounting/checking-import', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const csv = req.body?.csv;
      if (csv == null || !String(csv).trim()) {
        return res.status(400).json({ msg: 'csv is required' });
      }
      const parsed = parseCheckingCsv(String(csv));
      if (parsed.error) return res.status(400).json({ msg: parsed.error });
      const [storedLines, expenses, supplierPayments] = await Promise.all([
        CheckingLine.find({}).lean(),
        Expense.find({}).lean(),
        SupplierPayment.find({}).lean(),
      ]);
      const planned = planCheckingImport({
        rows: parsed.rows,
        storedLines,
        expenses,
        supplierPayments,
      });
      const fresh = planned.filter((row) => row.disposition !== 'duplicate');
      const docs = fresh.map((row) => ({
        fingerprint: row.fingerprint,
        postedDate: new Date(`${row.postedDate}T12:00:00.000Z`),
        description: row.description,
        amount: row.amount,
        checkNumber: row.checkNumber,
        status: row.disposition === 'suggested' ? 'suggested' : 'uncategorized',
        suggestion: row.suggestion || undefined,
      }));
      let imported = 0;
      if (docs.length) {
        try {
          const created = await CheckingLine.insertMany(docs, { ordered: false });
          imported = created.length;
        } catch (err) {
          imported = Array.isArray(err.insertedDocs) ? err.insertedDocs.length : 0;
          if (!err.writeErrors && err.code !== 11000) throw err;
        }
      }
      const range = statementDateRange(parsed.rows);
      let statement;
      if (range) {
        const currentCount = await CheckingStatement.countDocuments({ status: 'current' });
        if (!currentCount) {
          const prior = statementFromStoredLines(storedLines);
          if (prior) {
            await CheckingStatement.create({
              from: prior.from,
              to: prior.to,
              status: 'history',
              ...(prior.enteredAt ? { enteredAt: new Date(prior.enteredAt) } : {}),
            });
          }
        }
        await CheckingStatement.updateMany({ status: 'current' }, { $set: { status: 'history' } });
        await CheckingStatement.create({
          from: range.from,
          to: range.to,
          status: 'current',
          enteredAt: new Date(),
        });
        statement = checkingStatementBook(await CheckingStatement.find({}).lean());
      }
      res.status(201).json({
        imported,
        duplicates: planned.length - imported,
        suggested: docs.filter((row) => row.status === 'suggested').length,
        skipped: parsed.skipped || 0,
        ...(statement ? { statement } : {}),
      });
    }, { log: 'Error importing checking CSV:' }));

  app.put('/api/accounting/checking-lines/:id', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const line = await CheckingLine.findById(req.params.id);
      if (!line) return res.status(404).json({ msg: 'Checking line not found' });
      const body = req.body || {};
      const noteOnly = Object.prototype.hasOwnProperty.call(body, 'note')
        && body.categoryCode == null
        && !body.confirmMatch;
      if (noteOnly) {
        line.note = noteOnCheckingLine(line, body.note).note;
        await line.save();
        return res.json(line);
      }
      const requestedCode = normalizeCostCenterCode(body.categoryCode);
      let catalog = {};
      if (!body.confirmMatch && requestedCode === 'SALES') {
        const [lots, otherSales] = await Promise.all([
          CheckingLine.find({ status: 'categorized', categoryCode: 'INVENTORY' }).lean(),
          CheckingLine.find({
            status: 'categorized',
            categoryCode: 'SALES',
            _id: { $ne: line._id },
          }).lean(),
        ]);
        catalog = {
          inventoryLines: lots,
          soldInventoryIds: otherSales.flatMap((sale) => sale.inventoryLineIds || []),
        };
      }
      const result = categorizeCheckingLine({
        _id: line._id,
        description: line.description,
        amount: line.amount,
        status: line.status,
        categoryCode: line.categoryCode,
        suggestion: line.suggestion,
        match: line.match,
        customerId: line.customerId,
        projectId: line.projectId,
        subcontractorWorkOrderId: line.subcontractorWorkOrderId,
        note: line.note,
      }, body, catalog);
      if (result.error) return res.status(400).json({ msg: result.error });
      if (line.categoryCode === 'INVENTORY') {
        const holders = await CheckingLine.find({
          inventoryLineIds: String(line._id),
          categoryCode: 'SALES',
          status: 'categorized',
        }).select('inventoryLineIds').lean();
        const releaseError = inventoryReleaseError(line, result.value.categoryCode, holders);
        if (releaseError) return res.status(400).json({ msg: releaseError });
      }
      const next = result.value;
      if (next.subcontractorWorkOrderId) {
        if (!mongoose.Types.ObjectId.isValid(next.subcontractorWorkOrderId)) {
          return res.status(400).json({ msg: 'Invalid work order' });
        }
        const order = await SubcontractorWorkOrder.findById(next.subcontractorWorkOrderId);
        if (!order) return res.status(404).json({ msg: 'Work order not found' });
        line.subcontractorWorkOrderId = order._id;
        line.customerId = undefined;
        line.projectId = undefined;
      } else {
        line.subcontractorWorkOrderId = undefined;
      }
      if (!next.subcontractorWorkOrderId && (next.customerId || next.projectId)) {
        const job = await assertJobRef(next.customerId, next.projectId);
        if (job.error) return res.status(job.error.status).json({ msg: job.error.msg });
        line.customerId = job.customerId;
        line.projectId = job.projectId;
      } else {
        line.customerId = undefined;
        line.projectId = undefined;
      }
      line.status = next.status;
      line.categoryCode = next.categoryCode || '';
      line.inventoryLineIds = next.inventoryLineIds || [];
      line.note = next.note || '';
      line.match = next.match
        ? { kind: next.match.kind, id: String(next.match.id), label: next.match.label || '' }
        : undefined;
      line.suggestion = next.suggestion
        ? { kind: next.suggestion.kind, id: String(next.suggestion.id), label: next.suggestion.label || '' }
        : undefined;
      await line.save();
      res.json(line);
    }, { log: 'Error updating checking line:' }));

  app.get('/api/expenses', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const filter = {};
      if (req.query.customerId) filter.customerId = req.query.customerId;
      if (req.query.projectId) filter.projectId = req.query.projectId;
      if (req.query.costCenterCode) filter.costCenterCode = normalizeCostCenterCode(req.query.costCenterCode);
      const range = dateQuery(req.query.from, req.query.to);
      if (range) filter.date = range;
      // Company-wide expense lists are the books. Staff see the rows they saved, and the rows on a job they opened.
      if (!isAdminRole(req.user.role) && !req.query.projectId && !req.query.subcontractorWorkOrderId) {
        filter.createdBy = req.user.id;
      }
      const expenses = await Expense.find(filter)
        .populate('createdBy', 'username')
        .sort({ date: -1, createdAt: -1 });
      res.json(expenses);
    }, { log: 'Error listing expenses:' }));

  app.post('/api/expenses', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      await ensureCostCenters(CostCenter);
      const amount = Number(req.body?.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ msg: 'amount must be a positive number' });
      }
      const costCenterCode = normalizeCostCenterCode(req.body?.costCenterCode);
      if (!costCenterCode) {
        return res.status(400).json({ msg: 'costCenterCode is required' });
      }
      const center = await CostCenter.findOne({ code: costCenterCode, active: { $ne: false } });
      if (!center) {
        return res.status(400).json({ msg: 'Unknown cost center' });
      }
      const date = req.body?.date ? new Date(req.body.date) : new Date();
      if (Number.isNaN(date.getTime())) {
        return res.status(400).json({ msg: 'Invalid date' });
      }
      let customerId;
      let projectId;
      let subcontractorWorkOrderId;
      if (req.body?.subcontractorWorkOrderId) {
        if (!mongoose.Types.ObjectId.isValid(req.body.subcontractorWorkOrderId)) {
          return res.status(400).json({ msg: 'Invalid work order' });
        }
        const order = await SubcontractorWorkOrder.findById(req.body.subcontractorWorkOrderId);
        if (!order) return res.status(404).json({ msg: 'Work order not found' });
        subcontractorWorkOrderId = order._id;
      } else {
        const job = await assertJobRef(req.body?.customerId, req.body?.projectId);
        if (job.error) return res.status(job.error.status).json({ msg: job.error.msg });
        customerId = job.customerId;
        projectId = job.projectId;
      }

      const expense = await Expense.create({
        date,
        amount,
        payee: String(req.body?.payee || '').trim(),
        description: String(req.body?.description || '').trim(),
        costCenterCode,
        customerId,
        projectId,
        subcontractorWorkOrderId,
        purchaseOrderId: req.body?.purchaseOrderId || undefined,
        createdBy: req.user.id,
      });
      const saved = await Expense.findById(expense._id).populate('createdBy', 'username');
      await recordActivity(req, {
        action: 'added',
        entityType: 'expense',
        entityId: expense._id,
        detail: `a $${amount} expense`,
        customerId,
        projectId,
      });
      res.status(201).json(saved);
    }, { log: 'Error creating expense:' }));

  app.put('/api/expenses/:id', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const expense = await Expense.findById(req.params.id);
      if (!expense) return res.status(404).json({ msg: 'Expense not found' });

      const moveErr = jobRefMoveError(expense, req.body || {});
      if (moveErr) return res.status(moveErr.status).json({ msg: moveErr.msg });

      if (req.body?.amount != null && req.body.amount !== '') {
        const amount = Number(req.body.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          return res.status(400).json({ msg: 'amount must be a positive number' });
        }
        expense.amount = amount;
      }
      if (req.body?.costCenterCode != null && req.body.costCenterCode !== '') {
        await ensureCostCenters(CostCenter);
        const costCenterCode = normalizeCostCenterCode(req.body.costCenterCode);
        const center = await CostCenter.findOne({ code: costCenterCode, active: { $ne: false } });
        if (!center) {
          return res.status(400).json({ msg: 'Unknown cost center' });
        }
        expense.costCenterCode = costCenterCode;
      }
      if (req.body?.date) {
        const date = new Date(req.body.date);
        if (Number.isNaN(date.getTime())) {
          return res.status(400).json({ msg: 'Invalid date' });
        }
        expense.date = date;
      }
      if (req.body?.payee != null) expense.payee = String(req.body.payee).trim();
      if (req.body?.description != null) expense.description = String(req.body.description).trim();

      await expense.save();
      await recordActivity(req, {
        action: 'updated',
        entityType: 'expense',
        entityId: expense._id,
        detail: `a $${expense.amount} expense`,
        customerId: expense.customerId,
        projectId: expense.projectId,
      });
      res.json(expense);
    }, { log: 'Error updating expense:' }));

  app.delete('/api/expenses/:id', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const expense = await Expense.findByIdAndDelete(req.params.id);
      if (!expense) return res.status(404).json({ msg: 'Expense not found' });
      await recordActivity(req, {
        action: 'deleted',
        entityType: 'expense',
        entityId: expense._id,
        detail: `a $${expense.amount} expense`,
        customerId: expense.customerId,
        projectId: expense.projectId,
      });
      res.json({ msg: 'Expense deleted' });
    }, { log: 'Error deleting expense:' }));

  app.get('/api/accounting/tennessee-sales-tax', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const customers = await Customer.find({}).lean();
      res.json(buildTennesseeSalesTax({
        jobs: salesFromCustomers(customers),
        from: req.query.from || null,
        to: req.query.to || null,
      }));
    }, { log: 'Error building Tennessee sales tax:' }));

  app.get('/api/accounting/summary', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const customers = await Customer.find({}).lean();
      const projects = customers.flatMap((customer) => [
        ...(customer.projects || []).map((project) => ({
          ...project,
          customerName: customer.name,
          accountNumber: customer.accountNumber,
          customerId: customer._id,
        })),
        ...(customer.serviceJobs || [])
          .map((job) => serviceJobForAccounting(job, customer))
          .filter(Boolean),
      ]);
      const purchaseOrders = await PurchaseOrder.find({}).lean();
      const supplierPayments = await SupplierPayment.find({}).lean();
      const expenses = await Expense.find({}).lean();
      const laborEntries = await LaborEntry.find({}).lean();
      const checkingLines = await CheckingLine.find({}).lean();
      const brinksReceipts = await BrinksReceipt.find({}).lean();
      const workOrders = await attachWorkerPayRates(await SubcontractorWorkOrder.find({}).lean());
      const expensesOnWorkOrders = new Set(
        expenses
          .filter((expense) => expense.subcontractorWorkOrderId)
          .map((expense) => String(expense.subcontractorWorkOrderId))
      );
      projects.push(...workOrders.map((order) => subcontractorJobForAccounting(order, {
        includeWithoutParts: expensesOnWorkOrders.has(String(order._id)),
      })).filter(Boolean));
      const from = req.query.from || null;
      const to = req.query.to || null;
      res.json(buildAccountingSummary({
        projects,
        purchaseOrders,
        supplierPayments,
        expenses,
        laborEntries,
        checkingLines,
        brinksReceipts,
        from,
        to,
      }));
    }, { log: 'Error building accounting summary:' }));
}
