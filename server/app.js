// Load .env first. `override: true` so project .env wins over stale MONGO_* vars in Windows User/System
// environment (default dotenv does not override existing vars — a common cause of persistent "bad auth").
import dotenv from 'dotenv';
import { shouldOverrideDotenv } from './lib/envConfig.js';
dotenv.config({ override: shouldOverrideDotenv(process.env) });

import express from 'express';
import { startLocalDatabase } from './db.js';
import { installApiMiddleware } from './http.js';
import { Customer } from './models/index.js';
import { authMiddleware, staffMiddleware } from './middleware/auth.js';
import { syncServiceJobParts } from './lib/inventoryMutations.js';
import {
  onServiceJobEvent,
  prepareServiceJob,
  recordServiceJobHistory,
} from './lib/serviceJobHooks.js';
import { registerCustomerWorkRoutes } from './lib/customerWorkRoutes.js';
import { registerCustomerPeopleRoutes } from './lib/customerPeople.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerCustomerPortalRoutes } from './routes/customerPortal.js';
import { registerAdminUserRoutes } from './routes/adminUsers.js';
import { registerCustomerRoutes } from './routes/customers.js';
import { registerSupplierRoutes } from './routes/suppliers.js';
import { registerPurchaseOrderRoutes } from './routes/purchaseOrders.js';
import { registerInventoryRoutes } from './routes/inventory.js';
import { registerQuickPickRoutes } from './routes/quickPicks.js';
import { registerBuildBidStepsRoutes } from './routes/buildBidSteps.js';
import { registerBrinksPriceListRoutes } from './routes/brinksPriceList.js';
import { registerCostCenterRoutes } from './routes/costCenters.js';
import { registerAccountingRoutes } from './routes/accounting.js';
import { registerLaborRoutes } from './routes/labor.js';
import { registerSubcontractorWorkOrderRoutes } from './routes/subcontractorWorkOrders.js';
import { registerBrinksReceiptRoutes } from './routes/brinksReceipts.js';

/**
 * API entry. Connects to Mongo and registers the route modules.
 * Handlers live under server/routes. Document shapes live under server/models.
 */
const app = express();
const debugApi = installApiMiddleware(app);
startLocalDatabase();

registerHealthRoutes(app);
registerAuthRoutes(app);
registerSettingsRoutes(app);
registerCustomerPortalRoutes(app);
registerAdminUserRoutes(app);
registerCustomerRoutes(app);
registerSupplierRoutes(app);
registerPurchaseOrderRoutes(app);
registerInventoryRoutes(app);
registerQuickPickRoutes(app);
registerBuildBidStepsRoutes(app);
registerBrinksPriceListRoutes(app);
registerCostCenterRoutes(app);
registerAccountingRoutes(app);
registerLaborRoutes(app);
registerSubcontractorWorkOrderRoutes(app);
registerBrinksReceiptRoutes(app);

registerCustomerWorkRoutes(app, {
  Customer,
  authMiddleware,
  adminMiddleware: staffMiddleware,
  syncInventory: syncServiceJobParts,
  onServiceJobSaved: recordServiceJobHistory,
  prepareServiceJob,
  onServiceJobEvent,
});
registerCustomerPeopleRoutes(app, {
  Customer,
  authMiddleware,
  adminMiddleware: staffMiddleware,
});

// Catch-all: no route matched. When DEBUG_API is on, return path info in response so you can see it in F12 → Network.
app.use((req, res) => {
  if (debugApi) {
    return res.status(404).json({
      msg: 'Not found',
      debug: {
        path: req.path,
        url: req.url,
        originalUrl: req.originalUrl,
        queryPath: req.query?.path,
        method: req.method,
        hint: 'Enable DEBUG_API on server to see this. Check Vercel Logs for [DEBUG_API] request/response lines.',
      },
    });
  }
  res.status(404).json({ msg: 'Not found' });
});

const PORT = process.env.PORT || 5000;

// Only start the server if not in Vercel (serverless) environment
if (process.env.VERCEL !== '1') {
  app.listen(PORT, '::', () => {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`🚀 Server running on port ${PORT} (accessible on LAN)`);
    console.log(`📝 Authentication logging: ENABLED (with IP detection)`);
    console.log(`   - Login attempts will be logged`);
    console.log(`   - Token validation will be tracked`);
    console.log(`   - Client IP addresses will be recorded`);
    console.log(`   - Trust proxy: ENABLED for LAN clients`);
    console.log(`${'='.repeat(60)}\n`);
  });
}

// Export for Vercel serverless functions
export default app;
