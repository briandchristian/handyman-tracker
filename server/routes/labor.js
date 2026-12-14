/** Time log. Saving hours reprices the job those hours belong to. */
import {
  DIRECT_LABOR_WORK_TYPES,
  INDIRECT_LABOR_WORK_TYPES,
  isKnownLaborWorkType,
  normalizeLaborWorkType,
} from '../lib/laborWorkTypes.js';
import { dayCharge, redactLaborEntry, snapshotPayRate } from '../lib/laborPricing.js';
import { LaborEntry, User } from '../models/index.js';
import {
  authMiddleware,
  isAdminRole,
  laborViewer,
  staffMiddleware,
} from '../middleware/auth.js';
import { recordActivity } from '../middleware/activity.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { assertJobRef, dateQuery, jobRefMoveError } from '../lib/jobRefs.js';
import { syncPricedJob } from '../lib/jobPricingSync.js';

export function registerLaborRoutes(app) {
  app.get('/api/labor-entries', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const filter = {};
      if (req.query.customerId) filter.customerId = req.query.customerId;
      if (req.query.projectId) filter.projectId = req.query.projectId;
      if (req.query.workType) filter.workType = normalizeLaborWorkType(req.query.workType);
      if (isAdminRole(req.user.role)) {
        if (req.query.userId) filter.userId = req.query.userId;
      } else if (!req.query.projectId) {
        filter.userId = req.user.id;
      }
      const range = dateQuery(req.query.from, req.query.to);
      if (range) filter.date = range;
      const entries = await LaborEntry.find(filter)
        .populate('userId', 'username')
        .sort({ date: -1, createdAt: -1 });
      const viewer = laborViewer(req);
      const rows = entries.map((entry) => redactLaborEntry(entry, viewer));
      if (req.query.day === '1') {
        const mineId = isAdminRole(req.user.role) && req.query.userId ? req.query.userId : req.user.id;
        return res.json({ entries: rows, day: dayCharge(rows, mineId) });
      }
      res.json(rows);
    }, { log: 'Error listing labor entries:' }));

  app.post('/api/labor-entries', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const hours = Number(req.body?.hours);
      if (!Number.isFinite(hours) || hours <= 0) {
        return res.status(400).json({ msg: 'hours must be a positive number' });
      }
      const workType = normalizeLaborWorkType(req.body?.workType);
      if (!isKnownLaborWorkType(workType)) {
        return res.status(400).json({ msg: 'Invalid workType' });
      }
      const userId = isAdminRole(req.user.role) ? (req.body?.userId || req.user.id) : req.user.id;
      const worker = await User.findById(userId);
      if (!worker) return res.status(404).json({ msg: 'User not found' });
      if (worker.role === 'customer') {
        return res.status(400).json({ msg: 'Customers do not log company time.' });
      }
      const hourlyCost = snapshotPayRate(worker);
      const date = req.body?.date ? new Date(req.body.date) : new Date();
      if (Number.isNaN(date.getTime())) {
        return res.status(400).json({ msg: 'Invalid date' });
      }
      const indirect = INDIRECT_LABOR_WORK_TYPES.includes(workType);
      let customerId;
      let projectId;
      if (!indirect) {
        if (!DIRECT_LABOR_WORK_TYPES.includes(workType)) {
          return res.status(400).json({ msg: 'Invalid workType' });
        }
        const job = await assertJobRef(req.body?.customerId, req.body?.projectId);
        if (job.error) return res.status(job.error.status).json({ msg: job.error.msg });
        if (!job.customerId || !job.projectId) {
          return res.status(400).json({ msg: 'A job is required for this work type' });
        }
        customerId = job.customerId;
        projectId = job.projectId;
      }

      const entry = await LaborEntry.create({
        date,
        userId: worker._id,
        hours,
        hourlyCost,
        workType,
        customerId,
        projectId,
        notes: String(req.body?.notes || '').trim(),
        createdBy: req.user.id,
      });
      await recordActivity(req, {
        action: 'logged',
        entityType: 'labor',
        entityId: entry._id,
        detail: `${hours} hours of ${workType}`,
        customerId,
        projectId,
      });
      await syncPricedJob(customerId, projectId);
      res.status(201).json(entry);
    }, { log: 'Error creating labor entry:' }));

  app.put('/api/labor-entries/:id', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const entry = await LaborEntry.findById(req.params.id);
      if (!entry) return res.status(404).json({ msg: 'Labor entry not found' });

      const moveErr = jobRefMoveError(entry, req.body || {});
      if (moveErr) return res.status(moveErr.status).json({ msg: moveErr.msg });

      if (req.body?.hours != null && req.body.hours !== '') {
        const hours = Number(req.body.hours);
        if (!Number.isFinite(hours) || hours <= 0) {
          return res.status(400).json({ msg: 'hours must be a positive number' });
        }
        entry.hours = hours;
      }
      if (req.body?.workType != null && req.body.workType !== '') {
        const workType = normalizeLaborWorkType(req.body.workType);
        if (!isKnownLaborWorkType(workType)) {
          return res.status(400).json({ msg: 'Invalid workType' });
        }
        entry.workType = workType;
      }
      if (req.body?.date) {
        const date = new Date(req.body.date);
        if (Number.isNaN(date.getTime())) {
          return res.status(400).json({ msg: 'Invalid date' });
        }
        entry.date = date;
      }
      if (req.body?.notes != null) entry.notes = String(req.body.notes).trim();

      await entry.save();
      await syncPricedJob(entry.customerId, entry.projectId);
      await recordActivity(req, {
        action: 'updated',
        entityType: 'labor',
        entityId: entry._id,
        detail: `${entry.hours} hours of ${entry.workType}`,
        customerId: entry.customerId,
        projectId: entry.projectId,
      });
      res.json(entry);
    }, { log: 'Error updating labor entry:' }));

  app.delete('/api/labor-entries/:id', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const entry = await LaborEntry.findByIdAndDelete(req.params.id);
      if (!entry) return res.status(404).json({ msg: 'Labor entry not found' });
      await syncPricedJob(entry.customerId, entry.projectId);
      await recordActivity(req, {
        action: 'deleted',
        entityType: 'labor',
        entityId: entry._id,
        detail: `${entry.hours} hours of ${entry.workType}`,
        customerId: entry.customerId,
        projectId: entry.projectId,
      });
      res.json({ msg: 'Labor entry deleted' });
    }, { log: 'Error deleting labor entry:' }));
}
