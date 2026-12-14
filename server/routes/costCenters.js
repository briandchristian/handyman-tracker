/** Ledger cost centers. */
import { isDuplicateKeyError } from '../lib/inventoryStock.js';
import { normalizeCostCenterCode } from '../lib/costCenters.js';
import { ensureCostCenters } from '../lib/seedCostCenters.js';
import { CostCenter } from '../models/index.js';
import { adminMiddleware, authMiddleware, staffMiddleware } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

export function registerCostCenterRoutes(app) {
  app.get('/api/cost-centers', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const centers = await ensureCostCenters(CostCenter);
      res.json(centers);
    }, { log: 'Error listing cost centers:' }));

  app.post('/api/cost-centers', authMiddleware, adminMiddleware, async (req, res) => {
    try {
      const code = normalizeCostCenterCode(req.body?.code);
      const name = String(req.body?.name || '').trim();
      if (!code || !name) {
        return res.status(400).json({ msg: 'code and name are required' });
      }
      const center = await CostCenter.create({
        code,
        name,
        defaultClass: req.body?.defaultClass === 'direct' ? 'direct' : 'indirect',
        active: req.body?.active !== false,
      });
      res.status(201).json(center);
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        return res.status(400).json({ msg: 'Cost center code already exists' });
      }
      console.error('Error creating cost center:', err);
      res.status(500).json({ msg: 'Server error', error: err.message });
    }
  });
}
