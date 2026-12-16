/** Brinks dealer price sheet. Import replaces the whole list. */
import { filterBrinksPriceList, parseBrinksPriceCsv } from '../lib/brinksPriceList.js';
import { BrinksPriceItem } from '../models/index.js';
import { authMiddleware } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

export function registerBrinksPriceListRoutes(app) {
  app.get('/api/brinks-price-list', authMiddleware, asyncHandler(async (req, res) => {
      const items = await BrinksPriceItem.find({}).sort({ sku: 1 }).lean();
      res.json({ items: filterBrinksPriceList(items, req.query.q) });
    }, { log: 'Error listing Brinks price list:' }));

  app.post('/api/brinks-price-list/import', authMiddleware, asyncHandler(async (req, res) => {
      let rows;
      if (typeof req.body?.csv === 'string') {
        const parsed = parseBrinksPriceCsv(req.body.csv);
        if (parsed.error) return res.status(400).json({ msg: parsed.error });
        rows = parsed.value;
      } else if (Array.isArray(req.body?.rows)) {
        rows = req.body.rows;
      } else {
        return res.status(400).json({ msg: 'Send csv text or rows to import' });
      }
      const importedAt = new Date();
      const docs = rows
        .map((row) => ({
          sku: String(row?.sku || '').trim(),
          description: String(row?.description || '').trim(),
          bhsPrice: Number(row?.bhsPrice),
          manufacturer: String(row?.manufacturer || '').trim(),
          importedAt,
        }))
        .filter((row) => row.sku && Number.isFinite(row.bhsPrice) && row.bhsPrice >= 0);
      await BrinksPriceItem.deleteMany({});
      if (docs.length) await BrinksPriceItem.insertMany(docs);
      const items = await BrinksPriceItem.find({}).sort({ sku: 1 }).lean();
      res.json({ count: items.length, items });
    }, { log: 'Error importing Brinks price list:' }));

  app.delete('/api/brinks-price-list', authMiddleware, asyncHandler(async (req, res) => {
      await BrinksPriceItem.deleteMany({});
      res.json({ msg: 'Brinks price list deleted', count: 0, items: [] });
    }, { log: 'Error deleting Brinks price list:' }));
}
