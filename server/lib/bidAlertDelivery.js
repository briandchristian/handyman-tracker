/**
 * Staff email when a public bid arrives.
 * The send is awaited, because Vercel freezes the function once the response is sent.
 * A mail failure is logged and does not change the bid response.
 */
import { bidAlertSentRecord, sendBidAlert } from './bidNotify.js';
import { BidAlertSent, BidAlertSettings, BID_ALERT_SETTINGS_KEY } from '../models/index.js';

export async function loadBidAlertRecipients() {
  const settings = await BidAlertSettings.findOne({ key: BID_ALERT_SETTINGS_KEY }).lean();
  return Array.isArray(settings?.recipients) ? settings.recipients : [];
}

export async function loadSentBidAlerts() {
  const docs = await BidAlertSent.find().sort({ sentAt: -1 }).limit(100).lean();
  return docs.map((doc) => ({
    id: String(doc._id),
    sentAt: doc.sentAt,
    recipients: doc.recipients || [],
    subject: doc.subject || '',
    name: doc.name || '',
    email: doc.email || '',
    phone: doc.phone || '',
    address: doc.address || '',
    projectName: doc.projectName || '',
    projectDescription: doc.projectDescription || '',
  }));
}

/**
 * Send the staff alert and wait for it. Vercel freezes the function as soon as
 * the HTTP response is sent, so a detached promise never reaches SMTP.
 * A mail failure is logged and does not change the bid response.
 */
export async function notifyStaffOfBid(bid) {
  try {
    await deliverStaffBidAlert(bid);
  } catch (err) {
    console.error('Bid alert email failed:', err?.message || err);
  }
}

export async function deliverStaffBidAlert(bid) {
  const recipients = await loadBidAlertRecipients();
  const result = await sendBidAlert({ recipients, bid });
  if (result?.sent) {
    const record = result.record || bidAlertSentRecord(bid, result.recipients);
    await BidAlertSent.create(record);
  }
  if (result?.reason === 'smtp-not-configured') {
    console.warn('Bid alert skipped: SMTP is not configured (set SMTP_HOST and SMTP_FROM).');
  } else if (result && !result.sent && result.reason !== 'no-recipients') {
    console.error('Bid alert email failed:', result.reason, result.error || '');
  }
  return result;
}
