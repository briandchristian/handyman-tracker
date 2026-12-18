/** Saved part lines reused on the next job. */
import mongoose from 'mongoose';

import { matchingQuickPick, normalizeQuickPick, orderQuickPicks } from '../../src/utils/quickPicks.js';
import { QuickPick } from '../models/index.js';
import { authMiddleware } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

export function registerQuickPickRoutes(app) {
  app.get('/api/quick-picks', authMiddleware, asyncHandler(async (req, res) => {
      const picks = await QuickPick.find({}).lean();
      res.json({ quickPicks: orderQuickPicks(picks) });
    }, { log: 'Error listing quick picks:' }));

  app.put('/api/quick-picks/order', authMiddleware, asyncHandler(async (req, res) => {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((id) => String(id)) : [];
      const picks = await QuickPick.find({}).lean();
      const known = new Set(picks.map((pick) => String(pick._id)));
      const unique = new Set(ids);
      const valid = ids.length === picks.length
        && unique.size === ids.length
        && ids.every((id) => known.has(id) && mongoose.Types.ObjectId.isValid(id));
      if (!valid) return res.status(400).json({ msg: 'Quick pick order must include every saved part' });
      await Promise.all(ids.map((id, index) => QuickPick.updateOne({ _id: id }, { sortOrder: index })));
      const next = await QuickPick.find({}).lean();
      res.json({ quickPicks: orderQuickPicks(next) });
    }, { log: 'Error ordering quick picks:' }));

  // Adjust one saved part. Changing its SKU updates this record.
  // A SKU or description that already belongs to a different part is refused.
  app.put('/api/quick-picks/:id', authMiddleware, asyncHandler(async (req, res) => {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ msg: 'Quick pick not found' });
      }
      const current = await QuickPick.findById(req.params.id).lean();
      if (!current) return res.status(404).json({ msg: 'Quick pick not found' });
      const checked = normalizeQuickPick(req.body);
      if (!checked.ok) return res.status(400).json({ msg: checked.error });
      const others = (await QuickPick.find({}).lean())
        .filter((pick) => String(pick._id) !== String(current._id));
      if (matchingQuickPick(others, checked.value)) {
        return res.status(400).json({ msg: 'Another quick pick already uses that part' });
      }
      const saved = await QuickPick.findByIdAndUpdate(current._id, {
        description: checked.value.description,
        sku: checked.value.sku,
        price: checked.value.price,
        paid: checked.value.paid,
        laborHours: checked.value.laborHours,
        updatedAt: new Date(),
      }, { new: true });
      res.json(saved);
    }, { log: 'Error updating quick pick:' }));

  app.post('/api/quick-picks', authMiddleware, asyncHandler(async (req, res) => {
      const checked = normalizeQuickPick(req.body);
      if (!checked.ok) return res.status(400).json({ msg: checked.error });
      const existing = matchingQuickPick(await QuickPick.find({}).lean(), checked.value);
      const sku = existing?.sku && String(existing.sku).trim().toLowerCase() === checked.value.sku.toLowerCase()
        ? existing.sku
        : checked.value.sku;
      const fields = {
        description: checked.value.description,
        sku,
        price: checked.value.price,
        paid: checked.value.paid,
        laborHours: checked.value.laborHours,
        updatedAt: new Date(),
      };
      if (existing) {
        const saved = await QuickPick.findByIdAndUpdate(existing._id, fields, { new: true });
        return res.json(saved);
      }
      const created = await QuickPick.create(fields);
      res.status(201).json(created);
    }, { log: 'Error saving quick pick:' }));

  app.delete('/api/quick-picks/:id', authMiddleware, asyncHandler(async (req, res) => {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(404).json({ msg: 'Quick pick not found' });
      }
      const removed = await QuickPick.findByIdAndDelete(req.params.id);
      if (!removed) return res.status(404).json({ msg: 'Quick pick not found' });
      res.json({ msg: 'Quick pick removed' });
    }, { log: 'Error removing quick pick:' }));
}
