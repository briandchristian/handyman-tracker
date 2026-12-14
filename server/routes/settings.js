/** Company labor rate, bid wording, activity, and bid-alert emails. */
import mongoose from 'mongoose';

import { MAX_BID_ALERT_RECIPIENTS, getSmtpConfig, parseRecipientEmails } from '../lib/bidNotify.js';
import { normalizeBidTemplate } from '../../src/utils/bidTemplate.js';
import {
  Activity,
  BidAlertSent,
  BidAlertSettings,
  BID_ALERT_SETTINGS_KEY,
  BID_TEMPLATE_KEY,
  COMPANY_LABOR_KEY,
  CompanyLaborSettings,
  BidTemplateSettings,
} from '../models/index.js';
import { adminMiddleware, authMiddleware, staffMiddleware } from '../middleware/auth.js';
import { recordActivity } from '../middleware/activity.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { loadBidAlertRecipients, loadSentBidAlerts } from '../lib/bidAlertDelivery.js';
import { loadCompanyLaborRate } from '../lib/jobPricingSync.js';

export function registerSettingsRoutes(app) {
  app.get('/api/settings/company-labor', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const customerLaborRate = await loadCompanyLaborRate();
      res.json({ customerLaborRate });
    }, { log: 'Error loading company labor rate:' }));

  app.put('/api/settings/company-labor', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const customerLaborRate = Number(req.body?.customerLaborRate);
      if (!Number.isFinite(customerLaborRate) || customerLaborRate < 0) {
        return res.status(400).json({ msg: 'customerLaborRate must be a non-negative number' });
      }
      const settings = await CompanyLaborSettings.findOneAndUpdate(
        { key: COMPANY_LABOR_KEY },
        { key: COMPANY_LABOR_KEY, customerLaborRate },
        { upsert: true, new: true },
      );
      await recordActivity(req, {
        action: 'set the company labor rate to',
        entityType: 'company-labor',
        entityId: settings._id,
        detail: `$${customerLaborRate}`,
      });
      res.json({ customerLaborRate: settings.customerLaborRate });
    }, { log: 'Error saving company labor rate:' }));

  app.get('/api/settings/bid-template', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const settings = await BidTemplateSettings.findOne({ key: BID_TEMPLATE_KEY }).lean();
      res.json({ template: normalizeBidTemplate(settings?.template) });
    }, { log: 'Error loading bid template:', message: 'Server error loading the bid template', includeError: false }));

  app.put('/api/settings/bid-template', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const template = normalizeBidTemplate(req.body?.template);
      const settings = await BidTemplateSettings.findOneAndUpdate(
        { key: BID_TEMPLATE_KEY },
        { key: BID_TEMPLATE_KEY, template },
        { upsert: true, new: true },
      );
      await recordActivity(req, {
        action: 'updated the bid template',
        entityType: 'bid-template',
        entityId: settings._id,
      });
      res.json({ template: normalizeBidTemplate(settings.template), msg: 'Bid template saved.' });
    }, { log: 'Error saving bid template:', message: 'Server error saving the bid template', includeError: false }));

  app.get('/api/activity', authMiddleware, staffMiddleware, asyncHandler(async (req, res) => {
      const filter = {};
      if (req.query.customerId) filter.customerId = req.query.customerId;
      const rows = await Activity.find(filter).sort({ at: -1 }).limit(200).lean();
      res.json(rows);
    }, { log: 'Error listing activity:' }));

  // Staff-editable list of addresses emailed on Request a Bid.
  app.get('/api/settings/bid-alerts', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const recipients = await loadBidAlertRecipients();
      const sent = await loadSentBidAlerts();
      res.json({
        recipients,
        sent,
        smtpConfigured: getSmtpConfig(process.env).enabled,
      });
    }, { log: 'Error loading bid alert settings:', message: 'Server error loading bid alert emails', includeError: false }));

  app.put('/api/settings/bid-alerts', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const parsed = parseRecipientEmails(req.body?.recipients);
      if (parsed.invalid.length > 0) {
        return res.status(400).json({
          msg: `Invalid email: ${parsed.invalid.join(', ')}`,
          invalid: parsed.invalid,
        });
      }
      if (parsed.recipients.length > MAX_BID_ALERT_RECIPIENTS) {
        return res.status(400).json({
          msg: `You can save at most ${MAX_BID_ALERT_RECIPIENTS} notification emails.`,
        });
      }
      const settings = await BidAlertSettings.findOneAndUpdate(
        { key: BID_ALERT_SETTINGS_KEY },
        { key: BID_ALERT_SETTINGS_KEY, recipients: parsed.recipients },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      res.json({
        recipients: settings.recipients,
        smtpConfigured: getSmtpConfig(process.env).enabled,
        msg: parsed.recipients.length
          ? 'Bid alert emails saved.'
          : 'Bid alert emails cleared. No notification will be sent until you add an address.',
      });
    }, { log: 'Error saving bid alert settings:', message: 'Server error saving bid alert emails', includeError: false }));

  // Remove chosen sent-email records. Does not delete the customer those emails described.
  app.delete('/api/settings/bid-alerts/sent', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((id) => String(id)) : [];
      if (ids.length === 0) {
        return res.status(400).json({ msg: 'Select a sent email to delete.' });
      }
      const objectIds = ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
      if (objectIds.length > 0) {
        await BidAlertSent.deleteMany({ _id: { $in: objectIds } });
      }
      const sent = await loadSentBidAlerts();
      res.json({
        sent,
        msg: ids.length === 1 ? 'Sent email deleted.' : 'Sent emails deleted.',
      });
    }, { log: 'Error deleting sent bid alerts:', message: 'Server error deleting sent emails', includeError: false }));
}
