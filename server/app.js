// Load .env first. `override: true` so project .env wins over stale MONGO_* vars in Windows User/System
// environment (default dotenv does not override existing vars — a common cause of persistent "bad auth").
import dotenv from 'dotenv';
import { shouldOverrideDotenv } from './lib/envConfig.js';
dotenv.config({ override: shouldOverrideDotenv(process.env) });
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import {
  applyMongoDatabaseName,
  mongoConnectionStringMissingDbName,
} from './lib/mongoUri.js';
import { fetchAdiPriceAndInventoryDetails } from './lib/suppliers/adiPriceInventory.js';
import crypto from 'crypto';
import { adiGenerateOrderLogLine, fetchAdiOrderGeneration } from './lib/suppliers/adiOrderGeneration.js';
import { adiOrderInquiryLogLine, fetchAdiOrderInquiry } from './lib/suppliers/adiOrderInquiry.js';
import { sendMetaLeadEvent } from './lib/metaCapi.js';
import {
  MAX_BID_ALERT_RECIPIENTS,
  bidAlertSentRecord,
  getSmtpConfig,
  parseRecipientEmails,
  sendBidAlert,
} from './lib/bidNotify.js';
import {
  applyJobUsageToProject,
  applyStockChange,
  isDuplicateKeyError,
  jobAssignmentError,
  normalizeSku,
  reconcileCount,
} from './lib/inventoryStock.js';
import { buildAccountingSummary, serviceJobForAccounting } from './lib/accountingSummary.js';
import { buildTennesseeSalesTax, salesFromCustomers } from './lib/tennesseeSalesTax.js';
import { categorizeCheckingLine, checkingStatementBook, inventoryReleaseError, noteOnCheckingLine, parseCheckingCsv, planCheckingImport, statementDateRange, statementFromStoredLines, withStoredStatement } from './lib/checkingImport.js';
import { subcontractorJobForAccounting, syncPartLines } from './lib/jobParts.js';
import { stockStillOwed, syncServiceJobInventory } from './lib/jobLineInventory.js';
import { lineForInventoryOnJob, totalsForJobLines } from './lib/inventoryJobLine.js';
import { bidWithInventoryLine, lineForInventoryOnBid } from './lib/inventoryBidLine.js';
import { purchaseOrderMoney } from './lib/purchaseOrderMoney.js';
import { applyLandedCostToLines, landedCostShares } from './lib/landedCost.js';
import { computeServiceJobTotals, nextCustomerRecordNumber, normalizeServiceJobLines, serviceJobLines, validateBid } from './lib/customerWork.js';
import {
  PROJECT_STATUS_FLOW,
  SERVICE_STATUS_FLOW,
  SUBCONTRACTOR_STATUS_FLOW,
  advanceStatus,
} from './lib/jobStatus.js';
import { reorderByIds } from '../src/utils/bidMaterialsOrder.js';
import { inventoryItemsFromBidLines, inventoryConflictMessage } from '../src/utils/inventoryFromBid.js';
import { mergedInventoryFields } from '../src/utils/inventoryIdentity.js';
import { supplierPriceLookupAccount } from '../src/utils/adiIntegration.js';
import { matchingQuickPick, normalizeQuickPick, orderQuickPicks } from '../src/utils/quickPicks.js';
import { normalizeBidTemplate } from '../src/utils/bidTemplate.js';
import {
  filterBrinksPriceList,
  parseBrinksPriceCsv,
} from './lib/brinksPriceList.js';
import { normalizeCostCenterCode } from './lib/costCenters.js';
import {
  DIRECT_LABOR_WORK_TYPES,
  INDIRECT_LABOR_WORK_TYPES,
  isKnownLaborWorkType,
  normalizeLaborWorkType,
} from './lib/laborWorkTypes.js';
import {
  DEFAULT_COMPANY_LABOR_RATE,
  activityLine,
  dayCharge,
  projectInvoice,
  rateForNewJob,
  redactLaborEntry,
  serviceJobLabor,
  snapshotPayRate,
} from './lib/laborPricing.js';
import { normalizeProjectWorkType, serviceHistoryTypeFromProjectWorkType } from './lib/projectWorkTypes.js';
import { parseRangeBound } from './lib/dateRange.js';
import { ensureCostCenters } from './lib/seedCostCenters.js';
import {
  collectAccountNumbers,
  collectJobNumbers,
  ensureJobIdentity,
  isUniqueNumber,
  nextAccountNumber,
  nextJobNumber,
  normalizeNumber,
} from './lib/jobIdentity.js';
import {
  DEFAULT_SUBCONTRACTOR_JOB_TYPE,
  DEFAULT_SUBCONTRACTOR_STATUS,
  SUBCONTRACTOR_JOB_TYPE_VALUES,
  SUBCONTRACTOR_STATUS_VALUES,
  filterWorkOrdersByStatus,
  isKnownStatus,
  reconcileVariance,
  validateWorkOrder,
} from './lib/subcontractorWorkOrders.js';
import {
  ordersWithReceiptPayments,
  paymentForWorkOrder,
  validateBrinksReceipt,
  brinksDepositVariance,
} from './lib/brinksReceipts.js';
import { registerCustomerWorkRoutes } from './lib/customerWorkRoutes.js';
import { normalizeCustomerKind, registerCustomerPeopleRoutes } from './lib/customerPeople.js';

const app = express();

// Toggleable API debug logging (set DEBUG_API=1 in env to enable; see docs/VERCEL_DEBUG_AND_TESTING.md)
const DEBUG_API = /^(1|true|yes)$/i.test(process.env.DEBUG_API || '');

// Trust proxy to get real client IPs (important for LAN connections)
app.set('trust proxy', true);

// On Vercel, same-origin POST can have empty req.body; read raw stream first for JSON
if (process.env.VERCEL === '1') {
  app.use((req, res, next) => {
    if (!/^(POST|PUT|PATCH)$/i.test(req.method)) return next();
    const ct = req.headers['content-type'] || '';
    if (!ct.includes('application/json')) return next();
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        req.body = raw ? JSON.parse(raw) : {};
      } catch (_) {
        req.body = {};
      }
      next();
    });
    req.on('error', next);
  });
}

// Helper function to get client IP address (defined early for use in middleware)
const getClientIp = (req) => {
  // Try multiple methods to get the real client IP
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    // X-Forwarded-For can contain multiple IPs, get the first one (original client)
    return forwarded.split(',')[0].trim();
  }
  
  // Express's req.ip (works with trust proxy setting)
  if (req.ip) {
    // Remove IPv6 prefix if present (::ffff:192.168.1.1 -> 192.168.1.1)
    return req.ip.replace(/^::ffff:/, '');
  }
  
  // Fallback to socket address
  if (req.socket && req.socket.remoteAddress) {
    return req.socket.remoteAddress.replace(/^::ffff:/, '');
  }
  
  // Last resort
  return 'Unknown';
};

// MongoDB connection with caching for serverless
let cachedDb = null;
let isConnecting = false;

// Single MongoDB connection: same MONGO_URI everywhere (from .env locally, from Vercel env in production). No loopback vs cloud branching.
const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI?.trim();
  if (!mongoUri) {
    throw new Error('MONGO_URI is not defined in environment variables.');
  }
  const mongoUser = process.env.MONGO_USER?.trim();
  const mongoPassword = process.env.MONGO_PASSWORD?.trim();

  // Use cached connection if available and ready
  if (cachedDb && mongoose.connection.readyState === 1) {
    return cachedDb;
  }

  // If already connecting, wait for that connection
  if (isConnecting) {
    console.log('Waiting for existing connection attempt...');
    let attempts = 0;
    while (isConnecting && attempts < 50) { // Wait up to 5 seconds
      await new Promise(resolve => setTimeout(resolve, 100));
      attempts++;
    }
    if (mongoose.connection.readyState === 1) {
      return mongoose.connection;
    }
  }

  try {
    isConnecting = true;
    console.log('Establishing new MongoDB connection...');
    
    // Disconnect if in a bad state
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }

    // Prefer MONGO_USER + MONGO_PASSWORD when set: avoids edge cases parsing user:pass inside a long mongodb:// URI.
    const connectOptions = {
      serverSelectionTimeoutMS: 30000, // 30 seconds for serverless cold starts
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
      minPoolSize: 2,
    };
    let connectionUri = mongoUri;
    const isLocalMongoUri = /^mongodb:\/\/(127\.0\.0\.1|localhost)/.test(connectionUri);
    if (!isLocalMongoUri && mongoUser && mongoPassword) {
      connectOptions.user = mongoUser;
      connectOptions.pass = mongoPassword;
      connectOptions.authSource = 'admin';
      connectionUri = mongoUri.replace(/^mongodb:\/\/[^@]+@/, 'mongodb://');
    }
    const mongoDbName =
      process.env.MONGO_DATABASE?.trim() || process.env.MONGO_DB_NAME?.trim();
    connectionUri = applyMongoDatabaseName(connectionUri, mongoDbName);
    if (mongoConnectionStringMissingDbName(connectionUri)) {
      throw new Error(
        'MongoDB URI has no database name, so the driver uses "test" and Atlas can deny reads (e.g. test.users). ' +
          'In Vercel, set MONGO_DATABASE (or MONGO_DB_NAME) to the Atlas database that contains your data, ' +
          'or add /yourDbName before ? in MONGO_URI.'
      );
    }
    if (/^(1|true|yes)$/i.test(process.env.DEBUG_MONGO_AUTH || '')) {
      const u = mongoUser || '(from MONGO_URI only)';
      const plen = mongoPassword?.length ?? 0;
      const uriHead = connectionUri.replace(/^mongodb:\/\/[^@]+@/, 'mongodb://***@').slice(0, 72);
      console.log(`[DEBUG_MONGO_AUTH] user=${u} passwordLength=${plen} uriPrefix=${uriHead}...`);
    }
    await mongoose.connect(connectionUri, connectOptions);

    cachedDb = mongoose.connection;
    console.log('MongoDB connected successfully');
    return cachedDb;
  } catch (err) {
    console.error('MongoDB connection error:', err.message);
    cachedDb = null;
    throw err;
  } finally {
    isConnecting = false;
  }
};

// Handle connection events
mongoose.connection.on('disconnected', () => {
  console.log('MongoDB disconnected');
  cachedDb = null;
});

mongoose.connection.on('error', (err) => {
  console.error('MongoDB connection error:', err);
  cachedDb = null;
});

// Connect to MongoDB on startup (for local development)
if (process.env.VERCEL !== '1') {
  connectDB().catch(err => {
    console.error('Failed to connect to MongoDB:', err);
    process.exit(1);
  });
}

app.use(cors());
const jsonParser = express.json({ limit: '2mb' });
app.use((req, res, next) => {
  if (req.body !== undefined) return next();
  jsonParser(req, res, next);
});

// On Vercel, normalize path so Express routes see /api/:path (catchall rewrite passes path as query param)
app.use((req, res, next) => {
  if (DEBUG_API) req._debugRawUrl = req.url;
  const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  if (process.env.VERCEL === '1' && req.query && req.query.path != null) {
    const pathSeg = Array.isArray(req.query.path) ? req.query.path.join('/') : String(req.query.path);
    req.url = '/api/' + pathSeg + q;
    req.originalUrl = '/api/' + pathSeg + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '');
    return next();
  }
  if (req.path === '/api/catchall' || req.path === '/catchall') {
    const pathSeg = (req.query.path != null)
      ? (Array.isArray(req.query.path) ? req.query.path.join('/') : String(req.query.path))
      : '';
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    req.url = '/api/' + pathSeg + qs;
    req.originalUrl = '/api/' + pathSeg + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '');
  } else if (process.env.VERCEL === '1') {
    const pathname = req.url.includes('?') ? req.url.slice(0, req.url.indexOf('?')) : req.url;
    if (pathname && !pathname.startsWith('/api')) {
      req.url = '/api' + (pathname.startsWith('/') ? pathname : '/' + pathname) + q;
      req.originalUrl = '/api' + (pathname.startsWith('/') ? pathname : '/' + pathname) + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '');
    }
  }
  next();
});

// Optional debug logging: request path + response status (enable with DEBUG_API=1)
app.use((req, res, next) => {
  if (!DEBUG_API) return next();
  const ts = new Date().toISOString();
  const pathInfo = req._debugRawUrl !== undefined && req._debugRawUrl !== req.url
    ? ` (normalized from ${req._debugRawUrl})`
    : '';
  console.log(`[DEBUG_API] ${ts} ${req.method} url=${req.url} path=${req.path} query.path=${JSON.stringify(req.query?.path)} VERCEL=${process.env.VERCEL || '0'}${pathInfo}`);
  res.on('finish', () => {
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    console.log(`[DEBUG_API] ${ts} ${req.method} ${req.url} -> ${res.statusCode} [${level}]`);
  });
  next();
});

// Ensure DB connection before handling requests (for serverless)
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    console.error('Database connection failed:', err);
    console.error('MongoDB URI present:', !!process.env.MONGO_URI);
    
    let errorMsg = 'Database connection error. Please try again.';
    if (err.message.includes('ENOTFOUND')) {
      errorMsg = 'Cannot reach database server. Please check your MongoDB connection string.';
    } else if (err.message.includes('authentication failed')) {
      errorMsg = 'Database authentication failed. Please check your MongoDB credentials.';
    } else if (err.message.includes('timeout')) {
      errorMsg = 'Database connection timed out. Please try again in a moment.';
    }
    
    return res.status(503).json({ 
      msg: errorMsg,
      details: process.env.NODE_ENV === 'development' ? err.message : 'Service temporarily unavailable'
    });
  }
});

// Debug middleware - log authentication-related requests with IP
app.use((req, res, next) => {
  const authEndpoints = ['/api/login', '/api/register'];
  if (authEndpoints.includes(req.url)) {
    const timestamp = new Date().toISOString();
    const clientIp = getClientIp(req);
    console.log(`[${timestamp}] 📥 ${req.method} ${req.url} - IP: ${clientIp}`);
  }
  next();
});

// Models
const customerSchema = new mongoose.Schema({
  name: String,
  email: String,
  phone: String,
  address: String,
  accountNumber: { type: String, default: '', trim: true },
  // business: a company with people. individual: a person and their home.
  kind: {
    type: String,
    enum: ['', 'business', 'individual'],
    default: '',
  },
  // A church or school is billed with no sales tax, even when a rate is sent.
  taxExempt: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  people: [{
    name: String,
    role: { type: String, default: '' },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  }],
  // Set only when this customer record is created by the public Request a Bid page.
  obtainedVia: { type: String, default: '' },
  // True after a Request a Bid submission until staff open the "New Customer Bid!" link.
  heroBidUnread: { type: Boolean, default: false },
  projects: [{
    name: String,
    jobNumber: { type: String, default: '', trim: true },
    description: String,
    equipmentCategories: {
      burglarAlarm: { type: Boolean, default: false },
      fireAlarm: { type: Boolean, default: false },
      accessControl: { type: Boolean, default: false },
      cctv: { type: Boolean, default: false },
      monitoring: { type: Boolean, default: false }
    },
    bidAmount: Number,
    billAmount: Number,
    /** Customer labor rate for this project. Null until labor is priced from the time log. */
    customerLaborRate: { type: Number, default: null },
    /** True after hours or the customer labor rate are edited. The saved bill stays until then. */
    laborPriced: { type: Boolean, default: false },
    taxRate: { type: Number, default: 0 },
    paidToDate: { type: Number, default: 0 },
    status: { type: String, enum: ['Pending', 'Bidded', 'Scheduled', 'Completed', 'Billed'] },
    workType: {
      type: String,
      enum: ['installation', 'service', 'consultation'],
      default: 'installation',
    },
    scheduleDate: Date,
    completedAt: Date,
    materials: [{
      item: String,
      sku: String,
      inventoryItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem' },
      quantity: Number,
      cost: Number,
      sold: Number,
      markup: Number,
      taxable: { type: Boolean, default: true },
      chargedFromStock: { type: Boolean, default: true },
      purchasedForJob: { type: Boolean, default: false },
    }],
    bidMaterials: [{
      item: String,
      sku: String,
      quantity: Number,
      estimate: Number,
      adiQuote: {
        itemNumber: String,
        itemPrice: String,
        allowedToBuy: String,
        nationalInventory: String,
        saleStartDate: String,
        saleEndDate: String,
        returnMessage: String,
        checkedAt: Date,
      },
    }],
    payments: [{
      amount: Number,
      note: { type: String, default: '' },
      paidAt: { type: Date, default: Date.now },
      createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    }],
    notes: [{ text: String, addedAt: { type: Date, default: Date.now } }],
    createdAt: { type: Date, default: Date.now }
  }],
  // Single-entry jobs. A bid does not create one of these.
  serviceJobs: [{
    name: String,
    jobNumber: { type: String, default: '', trim: true },
    siteName: { type: String, default: '' },
    siteAddress: { type: String, default: '' },
    siteCity: { type: String, default: '' },
    workType: {
      type: String,
      enum: ['installation', 'service', 'consultation'],
      default: 'installation',
    },
    status: {
      type: String,
      enum: ['scheduled', 'completed', 'invoiced', 'paid'],
      default: 'scheduled',
    },
    scheduledDate: Date,
    completedDate: Date,
    hoursWorked: { type: Number, default: 0 },
    hourlyRate: { type: Number, default: 0 },
    travelPay: { type: Number, default: 0 },
    laborPay: { type: Number, default: 0 },
    linesTotal: { type: Number, default: 0 },
    taxRate: { type: Number, default: null },
    tax: { type: Number, default: 0 },
    amountDue: { type: Number, default: 0 },
    chargeLines: [{
      description: String,
      quantity: Number,
      price: Number,
      sku: { type: String, default: '' },
      paid: Number,
      taxable: { type: Boolean, default: true },
      inventoryDisposition: { type: String, enum: ['', 'stock', 'used', 'draw'], default: '' },
      supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
      inventoryItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem' },
    }],
    parts: [{
      description: String,
      sku: String,
      quantity: Number,
      paid: Number,
      sold: Number,
      inventoryItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem' },
    }],
    notes: { type: mongoose.Schema.Types.Mixed, default: [] },
    paidAmount: { type: Number, default: null },
    paidDate: Date,
    variance: { type: Number, default: null },
    planId: { type: String, default: '' },
    bidId: { type: String, default: '' },
    archivedAt: Date,
    createdAt: { type: Date, default: Date.now },
  }],
  // Quotes. The public Request a Bid page creates one of these. Revisions and declined bids stay here, off the job list.
  bids: [{
    name: String,
    quoteNumber: { type: String, default: '', trim: true },
    description: { type: String, default: '' },
    status: {
      type: String,
      enum: ['draft', 'sent', 'revised', 'accepted', 'declined', 'expired'],
      default: 'draft',
    },
    quotedAmount: { type: Number, default: 0 },
    linesTotal: { type: Number, default: 0 },
    estimatedHours: { type: Number, default: 0 },
    hourlyRate: { type: Number, default: 0 },
    /** Percent added to each line's cost. 30 means the customer pays cost plus 30%. */
    markupPercent: { type: Number, default: 30 },
    lines: [{
      description: String,
      sku: { type: String, default: '' },
      quantity: Number,
      estimate: Number,
      paid: Number,
    }],
    notes: { type: String, default: '' },
    planId: { type: String, default: '' },
    archivedAt: Date,
    createdAt: { type: Date, default: Date.now },
  }],
  // Optional groups of job tickets. Most work has no project.
  plans: [{
    name: String,
    planNumber: { type: String, default: '', trim: true },
    description: { type: String, default: '' },
    targetDate: Date,
    createdAt: { type: Date, default: Date.now },
  }],
});
const Customer = mongoose.model('Customer', customerSchema);

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  role: {
    type: String,
    enum: ['pending', 'admin', 'super-admin', 'staff', 'customer'],
    default: 'pending'
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending'
  },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  approvedAt: { type: Date },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  customerProfile: { phone: String, address: String },
  laborRate: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model('User', userSchema);

// Who is emailed when the public Request a Bid form is submitted. One document.
const BID_ALERT_SETTINGS_KEY = 'bid-alerts';
const bidAlertSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: BID_ALERT_SETTINGS_KEY },
  recipients: { type: [String], default: [] },
});
const BidAlertSettings = mongoose.model('BidAlertSettings', bidAlertSettingsSchema);

// One row per email that was actually sent. Fields match the message body.
const bidAlertSentSchema = new mongoose.Schema({
  sentAt: { type: Date, default: Date.now },
  recipients: { type: [String], default: [] },
  subject: String,
  name: String,
  email: String,
  phone: String,
  address: String,
  projectName: String,
  projectDescription: String,
});
const BidAlertSent = mongoose.model('BidAlertSent', bidAlertSentSchema);

const COMPANY_LABOR_KEY = 'company-labor';
const companyLaborSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: COMPANY_LABOR_KEY },
  customerLaborRate: { type: Number, default: 120 },
});
const CompanyLaborSettings = mongoose.model('CompanyLaborSettings', companyLaborSettingsSchema);

// Wording printed on every generated bid. One document for the company.
const BID_TEMPLATE_KEY = 'bid-template';
const bidTemplateSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: BID_TEMPLATE_KEY },
  template: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
});
const BidTemplateSettings = mongoose.model('BidTemplateSettings', bidTemplateSettingsSchema);

const activitySchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  username: { type: String, default: '' },
  action: { type: String, default: '' },
  entityType: { type: String, default: '' },
  entityId: { type: String, default: '' },
  summary: { type: String, default: '' },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  projectId: { type: mongoose.Schema.Types.ObjectId },
});
const Activity = mongoose.model('Activity', activitySchema);

async function loadBidAlertRecipients() {
  const settings = await BidAlertSettings.findOne({ key: BID_ALERT_SETTINGS_KEY }).lean();
  return Array.isArray(settings?.recipients) ? settings.recipients : [];
}

async function loadSentBidAlerts() {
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
async function notifyStaffOfBid(bid) {
  try {
    await deliverStaffBidAlert(bid);
  } catch (err) {
    console.error('Bid alert email failed:', err?.message || err);
  }
}

async function deliverStaffBidAlert(bid) {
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

// Supplier Schema
const supplierSchema = new mongoose.Schema({
  name: { type: String, required: true },
  logo: String,
  contactName: String,
  phone: String,
  email: String,
  address: {
    street: String,
    city: String,
    state: String,
    zip: String,
    country: String
  },
  categories: [String], // ['Electrical', 'Plumbing', 'Lumber', etc.]
  leadTimeDays: { type: Number, default: 0 }, // Average lead time
  minimumOrder: { type: Number, default: 0 },
  paymentTerms: String, // 'Net 30', 'COD', etc.
  taxRate: Number,
  shippingMethod: String,
  website: String,
  notes: String,
  adiAccount: {
    customerNumber: String,
    customerSuffix: String,
  },
  isFavorite: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  catalog: [{
    sku: String,
    description: String,
    unit: String, // 'each', 'box', 'ft', etc.
    price: Number,
    lastUpdated: { type: Date, default: Date.now }
  }],
  attachments: [{
    name: String,
    url: String,
    type: String, // 'price-list', 'catalog', 'contract', etc.
    uploadedAt: { type: Date, default: Date.now }
  }],
  createdAt: { type: Date, default: Date.now },
  lastOrderDate: Date,
  totalSpent: { type: Number, default: 0 }
});
const Supplier = mongoose.model('Supplier', supplierSchema);

// Purchase Order Schema
const purchaseOrderSchema = new mongoose.Schema({
  poNumber: { type: String, unique: true, required: true },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
  status: { 
    type: String, 
    enum: ['Draft', 'Sent', 'Confirmed', 'Received', 'Paid', 'Cancelled'], 
    default: 'Draft' 
  },
  items: [{
    sku: String,
    description: String,
    quantity: Number,
    unit: String,
    unitPrice: Number,
    total: Number
  }],
  subtotal: Number,
  tax: Number,
  shipping: Number,
  total: Number,
  // True after tax and shipping have been added to part cost. The supplier total stays the bill.
  landedCostApplied: { type: Boolean, default: false },
  notes: String,
  // ADI integration metadata so inquiry can be re-run later without re-entering IDs.
  adiIntegration: {
    customerNumber: String,
    customerSuffix: String,
    adiOrderNumber: String,
    lastSyncedAt: Date,
    lastInquiryStatus: String,
    lastInquiryMessage: String,
    lastInquiryAt: Date,
    lastInquiryReply: { type: mongoose.Schema.Types.Mixed, default: null },
    lastGenerateReturnCode: String,
    lastGenerateReturnMessage: String,
    shipmentPickupIndicator: String,
    referenceNumber: String,
    shipmentComplete: String,
    shipmentCarrier: String,
    shipmentMethod: String,
    pickupDC: String,
    promoCode: String,
    promoCodeType: String,
    emailAddress: String,
    dropShipmentName: String,
    dropShipmentAddress1: String,
    dropShipmentAddress2: String,
    dropShipmentAddress3: String,
    dropShipmentCity: String,
    dropShipmentStateProvince: String,
    dropShipmentZipcode: String,
    dropShipmentCountryCode: String,
    priceLines: [{
      itemNumber: String,
      quantity: Number,
      itemPrice: String,
      allowedToBuy: String,
      saleStartDate: String,
      saleEndDate: String,
      nationalInventory: String,
      returnCode: String,
      returnMessage: String,
    }],
    shipments: [{
      trackingNumber: String,
      carrier: String,
      status: String,
      shipDate: String,
      itemNumber: String,
      quantity: String,
    }],
    carts: [{
      cartNumber: String,
      status: String,
      carrier: String,
      trackingNumber: String,
    }],
  },
  attachments: [{
    name: String,
    url: String,
    type: String, // 'quote', 'invoice', 'delivery-photo', etc.
    uploadedAt: { type: Date, default: Date.now }
  }],
  orderDate: { type: Date, default: Date.now },
  expectedDelivery: Date,
  receivedDate: Date,
  paidDate: Date,
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
  // Set while GenerateOrder is in flight, and kept after ADI accepts, so a second
  // request cannot place the same purchase order again.
  adiSendLock: { type: String, default: '' },
});
const PurchaseOrder = mongoose.model('PurchaseOrder', purchaseOrderSchema);

const supplierPaymentSchema = new mongoose.Schema({
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
  purchaseOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true },
  amount: { type: Number, required: true },
  note: { type: String, default: '' },
  paidAt: { type: Date, default: Date.now },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
});
const SupplierPayment = mongoose.model('SupplierPayment', supplierPaymentSchema);

// Inventory Item Schema (for par levels and auto-reorder)
const inventoryItemSchema = new mongoose.Schema({
  name: { type: String, required: true },
  sku: { type: String, unique: true, sparse: true },
  supplierPartNumber: { type: String, default: '' },
  description: String,
  category: String,
  currentStock: { type: Number, default: 0, min: 0 },
  unit: String,
  parLevel: { type: Number, default: 0 }, // Minimum stock level
  /** Per-unit cost/price for estimating on-hand value (Est. Value = sum of stock × lastPrice). */
  lastPrice: { type: Number, min: 0 },
  autoReorder: { type: Boolean, default: false },
  preferredSupplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
  adiQuote: {
    itemNumber: String,
    itemPrice: String,
    allowedToBuy: String,
    nationalInventory: String,
    saleStartDate: String,
    saleEndDate: String,
    returnMessage: String,
    checkedAt: Date,
  },
  priceHistory: [{
    previousPrice: Number,
    newPrice: Number,
    changeAmount: Number,
    changePercent: Number,
    updatedAt: Date,
  }],
  lastRestocked: Date,
  createdAt: { type: Date, default: Date.now }
});
const InventoryItem = mongoose.model('InventoryItem', inventoryItemSchema);

// Parts reused on job lines: description, SKU, price charged, and amount paid.
const quickPickSchema = new mongoose.Schema({
  description: { type: String, default: '', trim: true },
  sku: { type: String, default: '', trim: true },
  price: { type: Number, default: null },
  paid: { type: Number, default: null },
  sortOrder: Number,
  updatedAt: { type: Date, default: Date.now },
});
const QuickPick = mongoose.model('QuickPick', quickPickSchema);

// Brinks dealer price sheet. Separate from quick picks; import replaces the whole list.
const brinksPriceItemSchema = new mongoose.Schema({
  sku: { type: String, required: true, trim: true },
  description: { type: String, default: '', trim: true },
  bhsPrice: { type: Number, required: true },
  manufacturer: { type: String, default: '', trim: true },
  importedAt: { type: Date, default: Date.now },
});
const BrinksPriceItem = mongoose.model('BrinksPriceItem', brinksPriceItemSchema);

/** Ledger of inventory qty changes (manual adjust, PO receive, job usage). */
const inventoryMovementSchema = new mongoose.Schema({
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
  sku: String,
  type: {
    type: String,
    enum: ['add', 'remove', 'set', 'receive', 'use', 'untracked'],
    required: true,
  },
  quantity: { type: Number, required: true },
  previousStock: Number,
  newStock: Number,
  unitCost: Number,
  unitPrice: Number,
  reason: { type: String, default: '' },
  source: {
    kind: { type: String, default: 'manual' },
    id: String,
  },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
});
const InventoryMovement = mongoose.model('InventoryMovement', inventoryMovementSchema);

// Installation and Service History (Phase 1): log when projects are completed; editable with audit trail
const serviceHistorySchema = new mongoose.Schema({
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  projectId: { type: mongoose.Schema.Types.ObjectId },
  customerName: String,
  customerPhone: String,
  customerAddress: String,
  projectName: String,
  summary: String,
  details: String,
  type: { type: String, enum: ['installation', 'service', 'consultation'], default: 'installation' },
  completedAt: { type: Date, default: Date.now },
  editHistory: [{
    editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    editedByUsername: String,
    editedAt: { type: Date, default: Date.now },
    changes: String
  }],
  createdAt: { type: Date, default: Date.now }
});
const ServiceHistory = mongoose.model('ServiceHistory', serviceHistorySchema);

const costCenterSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  name: { type: String, required: true },
  defaultClass: { type: String, enum: ['indirect', 'direct'], default: 'indirect' },
  active: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
});
const CostCenter = mongoose.model('CostCenter', costCenterSchema);

const expenseSchema = new mongoose.Schema({
  date: { type: Date, required: true },
  amount: { type: Number, required: true },
  payee: { type: String, default: '' },
  description: { type: String, default: '' },
  costCenterCode: { type: String, required: true, uppercase: true, trim: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  projectId: { type: mongoose.Schema.Types.ObjectId },
  subcontractorWorkOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'SubcontractorWorkOrder' },
  purchaseOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
});
const Expense = mongoose.model('Expense', expenseSchema);

const checkingLineSchema = new mongoose.Schema({
  fingerprint: { type: String, required: true, unique: true },
  postedDate: { type: Date, required: true },
  description: { type: String, default: '' },
  amount: { type: Number, required: true },
  checkNumber: { type: String, default: '' },
  status: {
    type: String,
    enum: ['uncategorized', 'suggested', 'matched', 'categorized', 'excluded'],
    default: 'uncategorized',
  },
  categoryCode: { type: String, default: '' },
  suggestion: {
    kind: String,
    id: String,
    label: String,
  },
  match: {
    kind: String,
    id: String,
    label: String,
  },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  projectId: { type: mongoose.Schema.Types.ObjectId },
  subcontractorWorkOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'SubcontractorWorkOrder' },
  /** Purchases filed as inventory that this sale consumes. Their cost becomes cost of goods sold. */
  inventoryLineIds: { type: [String], default: [] },
  note: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
});
const CheckingLine = mongoose.model('CheckingLine', checkingLineSchema);

/**
 * One imported bank file. The newest row is the statement on display.
 * Entering another file marks that row as history and stores the new dates.
 */
const checkingStatementSchema = new mongoose.Schema({
  from: { type: String, required: true },
  to: { type: String, required: true },
  status: { type: String, enum: ['current', 'history'], required: true },
  enteredAt: { type: Date, default: Date.now },
});
const CheckingStatement = mongoose.model('CheckingStatement', checkingStatementSchema);

const laborEntrySchema = new mongoose.Schema({
  date: { type: Date, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  hours: { type: Number, required: true },
  hourlyCost: { type: Number, required: true },
  workType: {
    type: String,
    enum: ['install', 'service', 'consult', 'bidding', 'warranty', 'admin', 'misc'],
    required: true,
  },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  projectId: { type: mongoose.Schema.Types.ObjectId },
  notes: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
});
const LaborEntry = mongoose.model('LaborEntry', laborEntrySchema);

/**
 * Principal work orders (Brinks tickets). Separate from Customer.projects.
 * Totals are stored on the document and are not posted to the light ledger.
 */
const subcontractorWorkOrderSchema = new mongoose.Schema({
  principal: { type: String, default: 'Brinks' },
  workOrderNumber: { type: String, required: true, trim: true },
  completionNumber: { type: String, default: '' },
  siteName: { type: String, default: '' },
  siteAddress: { type: String, default: '' },
  siteCity: { type: String, default: '' },
  jobType: {
    type: String,
    enum: SUBCONTRACTOR_JOB_TYPE_VALUES,
    default: DEFAULT_SUBCONTRACTOR_JOB_TYPE,
  },
  status: {
    type: String,
    enum: SUBCONTRACTOR_STATUS_VALUES,
    default: DEFAULT_SUBCONTRACTOR_STATUS,
  },
  scheduledDate: Date,
  completedDate: Date,
  hoursWorked: { type: Number, default: 0 },
  hourlyRate: { type: Number, default: 0 },
  laborCostRate: { type: Number },
  travelPay: { type: Number, default: 0 },
  laborPay: { type: Number, default: 0 },
  equipmentLines: [{
    description: { type: String, default: '' },
    sku: { type: String, default: '' },
    quantity: { type: Number, default: 0 },
    cost: { type: Number, default: 0 },
    sold: Number,
    reimbursable: { type: Boolean, default: true },
    inventoryItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem' },
  }],
  equipmentTotal: { type: Number, default: 0 },
  amountDue: { type: Number, default: 0 },
  paidAmount: { type: Number, default: null },
  paidDate: Date,
  reconciliationNotes: { type: String, default: '' },
  variance: { type: Number, default: null },
  notes: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});
const SubcontractorWorkOrder = mongoose.model('SubcontractorWorkOrder', subcontractorWorkOrderSchema);

/**
 * One payment Brinks says it sent. The date is the date on the receipt.
 * Allocations split that bulk amount across work orders.
 */
const brinksReceiptSchema = new mongoose.Schema({
  receiptDate: { type: Date, required: true },
  reference: { type: String, default: '' },
  note: { type: String, default: '' },
  amount: { type: Number, required: true },
  complete: { type: Boolean, default: false },
  variance: { type: Number, default: 0 },
  allocations: [{
    workOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'SubcontractorWorkOrder', required: true },
    amount: { type: Number, required: true },
  }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});
const BrinksReceipt = mongoose.model('BrinksReceipt', brinksReceiptSchema);

async function assertJobRef(customerId, projectId) {
  if (!customerId && !projectId) return { customerId: undefined, projectId: undefined };
  if (!customerId || !projectId) {
    return { error: { status: 400, msg: 'customerId and projectId are required together' } };
  }
  if (!mongoose.Types.ObjectId.isValid(customerId) || !mongoose.Types.ObjectId.isValid(projectId)) {
    return { error: { status: 400, msg: 'Invalid customer or project id' } };
  }
  const customer = await Customer.findById(customerId);
  if (!customer) return { error: { status: 404, msg: 'Customer not found' } };
  const project = customer.projects.id(projectId) || customer.serviceJobs.id(projectId);
  if (!project) return { error: { status: 404, msg: 'Project not found' } };
  return { customerId: customer._id, projectId: project._id };
}

/** Job expense/hours rows keep their original customerId/projectId on PUT. */
function jobRefMoveError(existing, body) {
  if (!existing || !body || typeof body !== 'object') return null;
  const hasCustomer = Object.prototype.hasOwnProperty.call(body, 'customerId');
  const hasProject = Object.prototype.hasOwnProperty.call(body, 'projectId');
  if (hasCustomer && String(body.customerId || '') !== String(existing.customerId || '')) {
    return { status: 400, msg: 'Cannot move this row to a different customer' };
  }
  if (hasProject && String(body.projectId || '') !== String(existing.projectId || '')) {
    return { status: 400, msg: 'Cannot move this row to a different project' };
  }
  return null;
}

function dateQuery(from, to) {
  const start = parseRangeBound(from, false);
  const end = parseRangeBound(to, true);
  if (!start && !end) return null;
  const range = {};
  if (start) range.$gte = start;
  if (end) range.$lte = end;
  return range;
}

// Middleware for auth
const authMiddleware = async (req, res, next) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');
  const clientIp = getClientIp(req);
  const timestamp = new Date().toISOString();
  const endpoint = req.originalUrl || req.url;
  
  if (!token) {
    console.log(`[${timestamp}] ❌ AUTH FAILED - No token provided - IP: ${clientIp} - Endpoint: ${endpoint}`);
    return res.status(401).json({ msg: 'No token' });
  }
  
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    
    // Fetch user to check status
    const user = await User.findById(decoded.id);
    if (!user) {
      console.log(`[${timestamp}] ❌ AUTH FAILED - User not found - IP: ${clientIp} - Endpoint: ${endpoint}`);
      return res.status(401).json({ msg: 'User not found' });
    }
    
    if (user.status !== 'approved') {
      console.log(`[${timestamp}] ❌ AUTH FAILED - User not approved (status: ${user.status}) - IP: ${clientIp} - Endpoint: ${endpoint}`);
      return res.status(403).json({ msg: 'Your account is pending admin approval', status: user.status });
    }
    
    req.user = {
      id: decoded.id,
      role: user.role,
      username: user.username,
      customerId: user.customerId,
      customerProfile: user.customerProfile || {}
    };
    console.log(`[${timestamp}] ✅ AUTH SUCCESS - User: ${user.username} (${user.role}) - IP: ${clientIp} - Endpoint: ${endpoint}`);
    next();
  } catch (err) {
    console.log(`[${timestamp}] ❌ AUTH FAILED - Invalid/Expired token - IP: ${clientIp} - Endpoint: ${endpoint} - Error: ${err.message}`);
    res.status(401).json({ msg: 'Invalid token' });
  }
};

// Middleware for admin-only routes (users, books, company rate, pay rates)
const adminMiddleware = (req, res, next) => {
  if (req.user.role !== 'admin' && req.user.role !== 'super-admin') {
    return res.status(403).json({ msg: 'Access denied. Admin privileges required.' });
  }
  next();
};

// Staff can work the job. Admins can too. Customers cannot.
const staffMiddleware = (req, res, next) => {
  const role = req.user.role;
  if (role !== 'staff' && role !== 'admin' && role !== 'super-admin') {
    return res.status(403).json({ msg: 'Access denied.' });
  }
  next();
};

function isAdminRole(role) {
  return role === 'admin' || role === 'super-admin';
}

async function loadCompanyLaborRate() {
  const settings = await CompanyLaborSettings.findOne({ key: COMPANY_LABOR_KEY }).lean();
  const rate = Number(settings?.customerLaborRate);
  if (!Number.isFinite(rate) || rate < 0) return DEFAULT_COMPANY_LABOR_RATE;
  return rate;
}

async function recordActivity(req, { action, entityType, entityId, detail, customerId, projectId }) {
  const summary = activityLine({ username: req.user?.username, action, detail });
  await Activity.create({
    userId: req.user?.id,
    username: req.user?.username || '',
    action: action || '',
    entityType: entityType || '',
    entityId: entityId ? String(entityId) : '',
    summary,
    customerId: customerId || undefined,
    projectId: projectId || undefined,
  });
  return summary;
}

async function syncPricedJob(customerId, projectId) {
  if (!customerId || !projectId) return;
  const customer = await Customer.findById(customerId);
  if (!customer) return;
  const entries = await LaborEntry.find({ customerId: customer._id, projectId }).lean();
  const serviceJob = customer.serviceJobs.id(projectId);
  if (serviceJob) {
    // After a time-log change, billable hours follow the log (0 when the log is empty).
    const labor = entries.length
      ? serviceJobLabor(serviceJob, entries)
      : { hoursWorked: 0, laborPay: 0 };
    const totals = computeServiceJobTotals({
      hoursWorked: labor.hoursWorked,
      hourlyRate: serviceJob.hourlyRate,
      travelPay: serviceJob.travelPay,
      chargeLines: serviceJob.chargeLines,
      parts: serviceJob.parts,
      taxRate: serviceJob.taxRate,
    });
    serviceJob.hoursWorked = labor.hoursWorked;
    serviceJob.laborPay = totals.laborPay;
    serviceJob.travelPay = totals.travelPay;
    serviceJob.linesTotal = totals.linesTotal;
    serviceJob.tax = totals.tax;
    serviceJob.amountDue = totals.amountDue;
    await customer.save();
    return;
  }
  const project = customer.projects.id(projectId);
  if (!project) return;
  if (project.customerLaborRate == null) {
    project.customerLaborRate = await loadCompanyLaborRate();
  }
  project.laborPriced = true;
  project.billAmount = projectInvoice({
    billAmount: project.billAmount,
    materials: project.materials,
    entries,
    customerLaborRate: project.customerLaborRate,
    laborPriced: true,
  });
  await customer.save();
}

function laborViewer(req) {
  return { id: req.user.id, role: req.user.role };
}

// Middleware for super-admin-only routes
const superAdminMiddleware = (req, res, next) => {
  if (req.user.role !== 'super-admin') {
    return res.status(403).json({ msg: 'Access denied. Super admin privileges required.' });
  }
  next();
};

// Middleware for customer-only routes (Phase 1 & 2)
const customerMiddleware = (req, res, next) => {
  if (req.user.role !== 'customer') {
    return res.status(403).json({ msg: 'Access denied. Customer account required.' });
  }
  next();
};

// Routes

// Health check (no auth) - use GET /api/health to confirm the API is reachable on Vercel
app.get('/api/health', (req, res) => {
  res.status(200).json({ ok: true, message: 'API is reachable' });
});

// Auth Routes
app.post('/api/register', async (req, res) => {
  try {
    const { username, password, email } = req.body;
    const clientIp = getClientIp(req);
    const timestamp = new Date().toISOString();

    // Validation
    if (!username || !password || !email) {
      console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Missing credentials - IP: ${clientIp}`);
      return res.status(400).json({ msg: 'Username, password, and email are required' });
    }

    if (username.length < 3) {
      console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Username too short: "${username}" - IP: ${clientIp}`);
      return res.status(400).json({ msg: 'Username must be at least 3 characters' });
    }

    if (password.length < 6) {
      console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Password too short for user: "${username}" - IP: ${clientIp}`);
      return res.status(400).json({ msg: 'Password must be at least 6 characters' });
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Invalid email: "${email}" - IP: ${clientIp}`);
      return res.status(400).json({ msg: 'Invalid email format' });
    }

    // Check if user already exists
    const existingUser = await User.findOne({ $or: [{ username }, { email }] });
    if (existingUser) {
      console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Username or email already exists: "${username}" - IP: ${clientIp}`);
      return res.status(400).json({ msg: 'Username or email already exists' });
    }

    // Check if a super-admin already exists (atomic check to prevent race condition)
    // This is more reliable than counting all users, as it directly checks for the condition we care about
    const existingSuperAdmin = await User.findOne({ role: 'super-admin' });
    const isFirstUser = !existingSuperAdmin;
    const role = isFirstUser ? 'super-admin' : 'pending';
    const status = isFirstUser ? 'approved' : 'pending';

    // Hash password and create user
    const hashed = await bcrypt.hash(password, 10);
    const user = new User({ 
      username, 
      password: hashed, 
      email,
      role,
      status
    });
    await user.save();

    // After save, verify we're still the only super-admin (handle race condition)
    // If multiple super-admins were created simultaneously, keep only the first one
    if (isFirstUser && role === 'super-admin') {
      const allSuperAdmins = await User.find({ role: 'super-admin' }).sort({ createdAt: 1 });
      if (allSuperAdmins.length > 1) {
        // Multiple super-admins exist - keep only the first one (oldest by createdAt)
        const firstSuperAdmin = allSuperAdmins[0];
        if (user._id.toString() !== firstSuperAdmin._id.toString()) {
          // We're not the first super-admin, downgrade to pending
          user.role = 'pending';
          user.status = 'pending';
          await user.save();
          console.log(`[${timestamp}] ⚠️ RACE CONDITION HANDLED - User "${username}" downgraded from super-admin to pending - IP: ${clientIp}`);
          
          res.status(201).json({ 
            msg: 'Registration successful! Your account is pending admin approval. You will be notified when approved.',
            status: 'pending'
          });
          return;
        }
      }
    }

    console.log(`[${timestamp}] ✅ REGISTRATION SUCCESS - New user: "${username}" (${role}/${status}) - IP: ${clientIp}`);
    
    if (isFirstUser && role === 'super-admin') {
      res.status(201).json({ 
        msg: 'First user created successfully as super-admin. You can now login.',
        role: 'super-admin'
      });
    } else {
      res.status(201).json({ 
        msg: 'Registration successful! Your account is pending admin approval. You will be notified when approved.',
        status: 'pending'
      });
    }
  } catch (err) {
    const timestamp = new Date().toISOString();
    const clientIp = getClientIp(req);
    console.error(`[${timestamp}] ❌ REGISTRATION ERROR - IP: ${clientIp} - Error:`, err.message);
    res.status(500).json({ msg: 'Server error during registration' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const clientIp = getClientIp(req);
    const timestamp = new Date().toISOString();
    
    // Validation
    if (!username || !password) {
      console.log(`[${timestamp}] ❌ LOGIN FAILED - Missing credentials - IP: ${clientIp}`);
      return res.status(400).json({ msg: 'Username and password are required' });
    }

    // Allow login by username or email (admin often types email in username field)
    const user = await User.findOne({ $or: [{ username }, { email: username }] });

    if (!user) {
      console.log(`[${timestamp}] ❌ LOGIN FAILED - User not found: "${username}" - IP: ${clientIp}`);
      return res.status(400).json({ msg: 'Invalid credentials' });
    }
    
    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      console.log(`[${timestamp}] ❌ LOGIN FAILED - Invalid password for user: "${username}" - IP: ${clientIp}`);
      return res.status(400).json({ msg: 'Invalid credentials' });
    }
    
    // Check if user is approved
    if (user.status === 'pending') {
      console.log(`[${timestamp}] ❌ LOGIN FAILED - User pending approval: "${username}" - IP: ${clientIp}`);
      return res.status(403).json({ 
        msg: 'Your account is pending admin approval. Please wait for an administrator to approve your account.',
        status: 'pending'
      });
    }
    
    if (user.status === 'rejected') {
      console.log(`[${timestamp}] ❌ LOGIN FAILED - User rejected: "${username}" - IP: ${clientIp}`);
      return res.status(403).json({ 
        msg: 'Your account has been rejected. Please contact an administrator.',
        status: 'rejected'
      });
    }
    
    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    console.log(`[${timestamp}] ✅ LOGIN SUCCESS - User: "${user.username}" (${user.role}) - IP: ${clientIp}`);
    const payload = {
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        laborRate: user.laborRate || 0,
      }
    };
    if (user.role === 'customer' && user.customerId) {
      payload.user.customerId = user.customerId;
    }
    res.json(payload);
  } catch (err) {
    const timestamp = new Date().toISOString();
    const clientIp = getClientIp(req);
    console.error(`[${timestamp}] ❌ LOGIN ERROR - IP: ${clientIp} - Error:`, err.message);
    res.status(500).json({ msg: 'Server error during login' });
  }
});

app.get('/api/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('username email role laborRate');
    if (!user) return res.status(404).json({ msg: 'User not found' });
    res.json({
      id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      laborRate: user.laborRate || 0,
    });
  } catch (err) {
    console.error('Error loading current user:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/settings/company-labor', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const customerLaborRate = await loadCompanyLaborRate();
    res.json({ customerLaborRate });
  } catch (err) {
    console.error('Error loading company labor rate:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/settings/company-labor', authMiddleware, adminMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error saving company labor rate:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/settings/bid-template', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const settings = await BidTemplateSettings.findOne({ key: BID_TEMPLATE_KEY }).lean();
    res.json({ template: normalizeBidTemplate(settings?.template) });
  } catch (err) {
    console.error('Error loading bid template:', err);
    res.status(500).json({ msg: 'Server error loading the bid template' });
  }
});

app.put('/api/settings/bid-template', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error saving bid template:', err);
    res.status(500).json({ msg: 'Server error saving the bid template' });
  }
});

app.get('/api/activity', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const filter = {};
    if (req.query.customerId) filter.customerId = req.query.customerId;
    const rows = await Activity.find(filter).sort({ at: -1 }).limit(200).lean();
    res.json(rows);
  } catch (err) {
    console.error('Error listing activity:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Staff-editable list of addresses emailed on Request a Bid.
app.get('/api/settings/bid-alerts', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const recipients = await loadBidAlertRecipients();
    const sent = await loadSentBidAlerts();
    res.json({
      recipients,
      sent,
      smtpConfigured: getSmtpConfig(process.env).enabled,
    });
  } catch (err) {
    console.error('Error loading bid alert settings:', err);
    res.status(500).json({ msg: 'Server error loading bid alert emails' });
  }
});

app.put('/api/settings/bid-alerts', authMiddleware, adminMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error saving bid alert settings:', err);
    res.status(500).json({ msg: 'Server error saving bid alert emails' });
  }
});

// Remove chosen sent-email records. Does not delete the customer those emails described.
app.delete('/api/settings/bid-alerts/sent', authMiddleware, adminMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error deleting sent bid alerts:', err);
    res.status(500).json({ msg: 'Server error deleting sent emails' });
  }
});

// Public Customer Bid Route (no authentication required)
app.post('/api/customer-bid', async (req, res) => {
  try {
    const { address, projectName, projectDescription } = req.body;

    // Public form input: autofill and copy-paste routinely add surrounding
    // whitespace, which the email regex below would otherwise reject.
    const name = String(req.body.name ?? '').trim();
    const email = String(req.body.email ?? '').trim();
    const phone = String(req.body.phone ?? '').trim();

    // Validation
    if (!name || !email || !phone) {
      return res.status(400).json({ msg: 'Name, email, and phone are required' });
    }

    if (!projectName || !projectDescription) {
      return res.status(400).json({ msg: 'Bid name and description are required' });
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ msg: 'Invalid email format' });
    }

    // Check if customer already exists by email
    let customer = await Customer.findOne({ email });

    const siteAddress = String(address ?? '').trim();
    async function ensureAccountNumber(record) {
      if (normalizeNumber(record.accountNumber)) return;
      const existing = await Customer.find({}).select('accountNumber').lean();
      record.accountNumber = nextAccountNumber(collectAccountNumbers(existing));
    }
    function addBid(record) {
      const assigned = nextCustomerRecordNumber(
        record.accountNumber,
        'bid',
        (record.bids || []).map((bid) => bid.quoteNumber)
      );
      if (assigned.error) {
        const error = new Error(assigned.error);
        error.statusCode = 400;
        throw error;
      }
      const checked = validateBid({
        name: String(projectName).trim(),
        description: String(projectDescription).trim(),
        status: 'draft',
      });
      if (checked.error) {
        const error = new Error(checked.error);
        error.statusCode = 400;
        throw error;
      }
      record.bids.push({ ...checked.value, quoteNumber: assigned.value });
    }

    let status = 201;
    let payload;
    if (customer) {
      // A later request adds a bid and does not change how the customer was first obtained.
      customer.heroBidUnread = true;
      await ensureAccountNumber(customer);
      addBid(customer);
      await customer.save();
      status = 200;
      payload = {
        msg: 'Bid request submitted successfully! We found your existing account and added this bid to it.',
        customer: {
          name: customer.name,
          email: customer.email
        }
      };
    } else {
      const newCustomer = new Customer({
        name,
        email,
        phone,
        address: siteAddress,
        obtainedVia: 'hero-bid',
        heroBidUnread: true,
        projects: [],
      });
      await ensureAccountNumber(newCustomer);
      addBid(newCustomer);
      await newCustomer.save();
      payload = {
        msg: 'Bid request submitted successfully! We will contact you soon.',
        customer: {
          name: newCustomer.name,
          email: newCustomer.email
        }
      };
    }

    // The customer is already stored. Finish the email before responding:
    // Vercel stops the function when the response is sent.
    await notifyStaffOfBid({
      name,
      email,
      phone,
      address: String(address ?? '').trim(),
      projectName: String(projectName ?? '').trim(),
      projectDescription: String(projectDescription ?? '').trim(),
    });

    res.status(status).json(payload);

    // Server-side Meta Conversions API Lead event. The browser pixel is often
    // blocked, so this is the more reliable conversion signal. Deliberately not
    // awaited: the response is already sent, and email/phone are hashed inside
    // sendMetaLeadEvent. No-ops when META_CAPI_ACCESS_TOKEN is unset. Both the
    // synchronous and asynchronous paths are guarded so a CAPI problem can
    // never turn a saved bid into a failed request.
    try {
      Promise.resolve(
        sendMetaLeadEvent({
          email,
          phone,
          eventSourceUrl: req.headers?.referer,
          clientIpAddress: getClientIp(req),
          clientUserAgent: req.headers?.['user-agent'],
        })
      ).catch((capiErr) => {
        console.error('Meta CAPI Lead event failed:', capiErr?.message || capiErr);
      });
    } catch (capiErr) {
      console.error('Meta CAPI Lead event failed:', capiErr?.message || capiErr);
    }
  } catch (err) {
    console.error('Error submitting customer bid:', err);
    res.status(500).json({ msg: 'Server error during bid submission', error: err.message });
  }
});

// Customer Register (Phase 1): same data as request a bid + password; creates Customer + User (role customer)
app.post('/api/customer/register', async (req, res) => {
  try {
    const { name, email, phone, address, projectName, projectDescription, password } = req.body;

    if (!name || !email || !phone || !password) {
      return res.status(400).json({ msg: 'Name, email, phone, and password are required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ msg: 'Password must be at least 6 characters' });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ msg: 'Invalid email format' });
    }

    const existingUser = await User.findOne({ $or: [{ username: email }, { email }] });
    if (existingUser) {
      return res.status(400).json({ msg: 'An account with this email already exists. Please login instead.' });
    }

    let customer = await Customer.findOne({ email });
    if (customer) {
      // Update existing customer with registration data so record stays consistent
      customer.name = name.trim();
      customer.phone = phone;
      customer.address = address !== undefined ? (address || '') : customer.address;
      if (projectName && projectDescription) {
        customer.projects.push({
          name: projectName,
          description: projectDescription,
          status: 'Pending',
          createdAt: new Date()
        });
      }
      await customer.save();
    } else {
      customer = new Customer({
        name,
        email,
        phone,
        address: address || '',
        projects: projectName && projectDescription
          ? [{ name: projectName, description: projectDescription, status: 'Pending', createdAt: new Date() }]
          : []
      });
      await customer.save();
    }

    const hashed = await bcrypt.hash(password, 10);
    const user = new User({
      username: email,
      email,
      password: hashed,
      role: 'customer',
      status: 'approved',
      customerId: customer._id
    });
    await user.save();

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    res.status(201).json({
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: 'customer',
        customerId: customer._id
      },
      msg: 'Account created. You are now logged in.'
    });
  } catch (err) {
    console.error('Error in customer register:', err);
    res.status(500).json({ msg: 'Server error during registration', error: err.message });
  }
});

// Customer My Info (Phase 2): view/edit profile only; does not change Customer Management
app.get('/api/customer/me', authMiddleware, customerMiddleware, async (req, res) => {
  try {
    const customer = await Customer.findById(req.user.customerId);
    if (!customer) {
      return res.status(404).json({ msg: 'Customer record not found' });
    }
    const user = await User.findById(req.user.id).select('customerProfile');
    const profile = user?.customerProfile || {};
    res.json({ customer, profile: { phone: profile.phone || '', address: profile.address || '' } });
  } catch (err) {
    console.error('Error fetching customer me:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customer/me', authMiddleware, customerMiddleware, async (req, res) => {
  try {
    const { phone, address } = req.body;
    const user = await User.findById(req.user.id);
    if (!user) return res.status(401).json({ msg: 'User not found' });
    if (!user.customerProfile) user.customerProfile = {};
    if (phone !== undefined) user.customerProfile.phone = phone;
    if (address !== undefined) user.customerProfile.address = address;
    await user.save();
    const profile = user.customerProfile || {};
    res.json({ profile: { phone: profile.phone || '', address: profile.address || '' } });
  } catch (err) {
    console.error('Error updating customer profile:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Request for Service / New Bid (logged-in customer; name/email from account)
app.post('/api/customer/me/bid', authMiddleware, customerMiddleware, async (req, res) => {
  try {
    const { projectName, projectDescription, phone, address } = req.body;
    if (!projectName || !projectDescription) {
      return res.status(400).json({ msg: 'Project name and description are required' });
    }
    const customer = await Customer.findById(req.user.customerId);
    if (!customer) return res.status(404).json({ msg: 'Customer record not found' });
    if (!customer.projects) customer.projects = [];
    customer.projects.push({
      name: projectName.trim(),
      description: projectDescription.trim(),
      status: 'Pending',
      createdAt: new Date()
    });
    await customer.save();
    res.status(201).json({
      msg: 'Request for service submitted. We will contact you soon.',
      customer: { name: customer.name, email: customer.email }
    });
  } catch (err) {
    console.error('Error submitting customer new bid:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Admin User Management Routes
// Get all users (admin only)
app.get('/api/admin/users', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const users = await User.find()
      .select('-password')
      .populate('approvedBy', 'username')
      .sort({ createdAt: -1 });
    res.json(users);
  } catch (err) {
    console.error('Error fetching users:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Get pending users (admin only)
app.get('/api/admin/users/pending', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const pendingUsers = await User.find({ status: 'pending' })
      .select('-password')
      .sort({ createdAt: -1 });
    res.json(pendingUsers);
  } catch (err) {
    console.error('Error fetching pending users:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Approve user (admin only)
app.put('/api/admin/users/:id/approve', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { role } = req.body;
    const userId = req.params.id;

    // Omitted role stays admin so existing approvals do not change. Staff is the limited role.
    if (role && role !== 'admin' && role !== 'staff') {
      return res.status(400).json({ msg: 'Invalid role. Must be "admin" or "staff".' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    if (user.status === 'approved') {
      return res.status(400).json({ msg: 'User is already approved' });
    }

    user.status = 'approved';
    user.role = role === 'staff' ? 'staff' : 'admin';
    user.approvedBy = req.user.id;
    user.approvedAt = new Date();
    await user.save();

    console.log(`✅ User approved: ${user.username} by ${req.user.username}`);
    res.json({ 
      msg: `User ${user.username} has been approved as ${user.role}`,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        status: user.status
      }
    });
  } catch (err) {
    console.error('Error approving user:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Reject user (admin only)
app.put('/api/admin/users/:id/reject', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const userId = req.params.id;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    user.status = 'rejected';
    await user.save();

    console.log(`❌ User rejected: ${user.username} by ${req.user.username}`);
    res.json({ 
      msg: `User ${user.username} has been rejected`,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        status: user.status
      }
    });
  } catch (err) {
    console.error('Error rejecting user:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Delete user (super-admin only)
app.delete('/api/admin/users/:id', authMiddleware, superAdminMiddleware, async (req, res) => {
  try {
    const userId = req.params.id;

    // Prevent deleting yourself
    if (userId === req.user.id) {
      return res.status(400).json({ msg: 'Cannot delete your own account' });
    }

    const user = await User.findByIdAndDelete(userId);
    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    console.log(`🗑️ User deleted: ${user.username} by ${req.user.username}`);
    res.json({ msg: `User ${user.username} has been deleted` });
  } catch (err) {
    console.error('Error deleting user:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Promote user to super-admin (super-admin only)
app.put('/api/admin/users/:id/promote', authMiddleware, superAdminMiddleware, async (req, res) => {
  try {
    const userId = req.params.id;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    if (user.role === 'super-admin') {
      return res.status(400).json({ msg: 'User is already a super-admin' });
    }
    if (user.role === 'customer') {
      return res.status(400).json({ msg: 'Customers cannot be promoted.' });
    }

    user.role = 'super-admin';
    user.status = 'approved';
    await user.save();

    console.log(`⬆️ User promoted to super-admin: ${user.username} by ${req.user.username}`);
    res.json({ 
      msg: `User ${user.username} has been promoted to super-admin`,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role
      }
    });
  } catch (err) {
    console.error('Error promoting user:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Pay rate is what the company owes this person. Admins set it. Old time entries keep their own copy.
app.put('/api/admin/users/:id/labor-rate', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const rate = Number(req.body?.laborRate);
    if (!Number.isFinite(rate) || rate < 0) {
      return res.status(400).json({ msg: 'laborRate must be a non-negative number' });
    }
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });
    if (user.role === 'customer') {
      return res.status(400).json({ msg: 'Customers do not have a pay rate.' });
    }
    user.laborRate = rate;
    await user.save();
    await recordActivity(req, {
      action: 'set the pay rate for',
      entityType: 'user',
      entityId: user._id,
      detail: user.username,
    });
    res.json({
      id: user._id,
      username: user.username,
      laborRate: user.laborRate,
    });
  } catch (err) {
    console.error('Error updating pay rate:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Reset user password (admin only)
app.put('/api/admin/users/:id/password', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { newPassword } = req.body;
    const userId = req.params.id;

    if (!newPassword) {
      return res.status(400).json({ msg: 'New password is required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ msg: 'Password must be at least 6 characters' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    console.log(`🔑 Password reset for user: ${user.username} by ${req.user.username}`);
    res.json({ msg: `Password updated for ${user.username}` });
  } catch (err) {
    console.error('Error resetting user password:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Customer Routes (admin only; customers use GET/PUT /api/customer/me)
app.get('/api/customers', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    await ensureJobIdentity(Customer);
    const customers = await Customer.find();
    res.json(customers);
  } catch (err) {
    console.error('Error fetching customers:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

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
app.put('/api/customers/:id/hero-bid-notice', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const customerId = String(req.params.id || '').trim();
    if (!mongoose.Types.ObjectId.isValid(customerId)) {
      return res.status(400).json({ msg: 'Invalid customer ID format' });
    }
    const customer = await Customer.findById(customerId);
    if (!customer) return res.status(404).json({ msg: 'Customer not found' });
    customer.heroBidUnread = false;
    await customer.save();
    res.json({ heroBidUnread: false, obtainedVia: customer.obtainedVia || '' });
  } catch (err) {
    console.error('Error clearing hero bid notice:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/customers', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error creating customer:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:id', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating customer:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/customers/:id', authMiddleware, staffMiddleware, async (req, res) => {
  await Customer.findByIdAndDelete(req.params.id);
  res.json({ msg: 'Customer deleted' });
});

// Project Routes (nested under customer, admin only)
app.post('/api/customers/:customerId/projects', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error creating project:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/customers/:customerId/projects/:projectId', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const customer = await Customer.findById(req.params.customerId);
    if (!customer) {
      return res.status(404).json({ msg: 'Customer not found' });
    }
    
    // Use pull instead of remove
    customer.projects.pull(req.params.projectId);
    await customer.save();
    
    console.log('Project deleted:', req.params.projectId);
    res.json({ msg: 'Project deleted' });
  } catch (err) {
    console.error('Error deleting project:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:customerId/projects/:projectId', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating project:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:customerId/projects/:projectId/bid', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating bid:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:customerId/projects/:projectId/bill', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating bill:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:customerId/projects/:projectId/paid', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating paid to date:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:customerId/projects/:projectId/tax-rate', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating tax rate:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:customerId/projects/:projectId/schedule', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating schedule:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:customerId/projects/:projectId/complete', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error marking project as completed:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Installation and Service History (Phase 1 & 2)
app.get('/api/customers/:customerId/history', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const list = await ServiceHistory.find({ customerId: req.params.customerId })
      .sort({ completedAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    console.error('Error fetching customer history:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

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

app.get('/api/installation-history', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error fetching installation history:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/installation-history/:id', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating history entry:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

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

app.put('/api/customers/:customerId/projects/:projectId/materials/:materialId', authMiddleware, staffMiddleware, async (req, res) => {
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
  } catch (err) {
    console.error('Error updating material:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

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

function findCustomerProject(customer, projectId) {
  if (!customer) return { error: { status: 404, msg: 'Customer not found' } };
  const project = customer.projects.id(projectId);
  if (!project) return { error: { status: 404, msg: 'Project not found' } };
  return { customer, project };
}

app.post('/api/customers/:customerId/projects/:projectId/bid-materials', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error adding bid worksheet line:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/customers/:customerId/projects/:projectId/bid-materials/copy-to-job', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error copying bid worksheet to job materials:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/customers/:customerId/projects/:projectId/bid-materials/reorder', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error reordering bid worksheet:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/customers/:customerId/projects/:projectId/bid-materials/send-to-inventory', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error sending bid worksheet to inventory:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:customerId/projects/:projectId/bid-materials/:bidMaterialId', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating bid worksheet line:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/customers/:customerId/projects/:projectId/bid-materials/:bidMaterialId', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const customer = await Customer.findById(req.params.customerId);
    const found = findCustomerProject(customer, req.params.projectId);
    if (found.error) return res.status(found.error.status).json({ msg: found.error.msg });
    const line = found.project.bidMaterials.id(req.params.bidMaterialId);
    if (!line) return res.status(404).json({ msg: 'Bid worksheet line not found' });
    found.project.bidMaterials.pull(req.params.bidMaterialId);
    await customer.save();
    res.json({ msg: 'Bid worksheet line deleted', bidMaterials: found.project.bidMaterials });
  } catch (err) {
    console.error('Error deleting bid worksheet line:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/customers/:customerId/projects/:projectId/payments', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error recording project payment:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/customers/:customerId/projects/:projectId/notes', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error adding note:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/customers/:customerId/projects/:projectId/notes/:noteId', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating note:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/customers/:customerId/projects/:projectId/notes/:noteId', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error deleting note:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// ===== SUPPLIER ROUTES =====

// Get all suppliers with stats
app.get('/api/suppliers', authMiddleware, async (req, res) => {
  try {
    const { category, favorites, search } = req.query;
    
    let query = { isActive: true };
    if (category) query.categories = category;
    if (favorites === 'true') query.isFavorite = true;
    if (search) query.name = { $regex: search, $options: 'i' };
    
    const suppliers = await Supplier.find(query).sort({ name: 1 });
    
    // Calculate stats
    const totalSuppliers = suppliers.length;
    const openPOs = await PurchaseOrder.countDocuments({ 
      status: { $in: ['Draft', 'Sent', 'Confirmed'] } 
    });
    
    const thisMonth = new Date();
    thisMonth.setDate(1);
    thisMonth.setHours(0, 0, 0, 0);
    
    const monthlySpend = await PurchaseOrder.aggregate([
      { $match: { orderDate: { $gte: thisMonth }, status: { $ne: 'Cancelled' } } },
      { $group: { _id: null, total: { $sum: '$total' } } }
    ]);
    
    const lowStockItems = await InventoryItem.countDocuments({
      $expr: { $lt: ['$currentStock', '$parLevel'] },
      parLevel: { $gt: 0 }
    });
    
    res.json({
      suppliers,
      stats: {
        totalSuppliers,
        openPOs,
        monthlySpend: monthlySpend[0]?.total || 0,
        lowStockItems
      }
    });
  } catch (err) {
    console.error('Error fetching suppliers:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Get single supplier with details
app.get('/api/suppliers/:id', authMiddleware, async (req, res) => {
  try {
    const supplier = await Supplier.findById(req.params.id);
    if (!supplier) {
      return res.status(404).json({ msg: 'Supplier not found' });
    }
    
    // Get order history
    const orders = await PurchaseOrder.find({ supplier: req.params.id })
      .sort({ orderDate: -1 })
      .limit(20);
    
    res.json({ supplier, orders });
  } catch (err) {
    console.error('Error fetching supplier:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Create supplier
app.post('/api/suppliers', authMiddleware, async (req, res) => {
  try {
    const supplier = new Supplier(req.body);
    await supplier.save();
    res.status(201).json(supplier);
  } catch (err) {
    console.error('Error creating supplier:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Update supplier
app.put('/api/suppliers/:id', authMiddleware, async (req, res) => {
  try {
    const supplier = await Supplier.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true }
    );
    if (!supplier) {
      return res.status(404).json({ msg: 'Supplier not found' });
    }
    res.json(supplier);
  } catch (err) {
    console.error('Error updating supplier:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Delete supplier
app.delete('/api/suppliers/:id', authMiddleware, async (req, res) => {
  try {
    const supplier = await Supplier.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { new: true }
    );
    if (!supplier) {
      return res.status(404).json({ msg: 'Supplier not found' });
    }
    res.json({ msg: 'Supplier archived' });
  } catch (err) {
    console.error('Error deleting supplier:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Toggle favorite
app.put('/api/suppliers/:id/favorite', authMiddleware, async (req, res) => {
  try {
    const supplier = await Supplier.findById(req.params.id);
    if (!supplier) {
      return res.status(404).json({ msg: 'Supplier not found' });
    }
    supplier.isFavorite = !supplier.isFavorite;
    await supplier.save();
    res.json(supplier);
  } catch (err) {
    console.error('Error toggling favorite:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// ===== ADI SUPPLIER INTEGRATION ROUTES =====
/**
 * Phase 2 (Price & Inventory): proxy endpoint for ADI price/inventory lookups.
 * Uses env-backed ADI credentials and reuses shared auth-signature generation.
 */
app.post('/api/suppliers/adi/price-inventory', authMiddleware, async (req, res) => {
  try {
    const credentials = {
      apiKey: process.env.ADI_API_KEY,
      apiPassword: process.env.ADI_API_PASSWORD,
      apiSecretKey: process.env.ADI_API_SECRET_KEY,
    };

    if (!credentials.apiKey || !credentials.apiPassword || !credentials.apiSecretKey) {
      return res.status(500).json({ msg: 'ADI API credentials are not configured.' });
    }

    const { customerNumber, customerSuffix, itemList, clientRequestId, timestamp } = req.body || {};

    const adiRequest = {
      credentials,
      customerNumber,
      customerSuffix,
      itemList,
    };
    if (clientRequestId !== undefined) adiRequest.clientRequestId = clientRequestId;
    if (timestamp !== undefined) adiRequest.timestamp = timestamp;

    const adiResponse = await fetchAdiPriceAndInventoryDetails(adiRequest);

    return res.json(adiResponse);
  } catch (err) {
    const message = err?.message || 'Failed to fetch ADI price and inventory details.';
    const isValidationError =
      message.includes('required') ||
      message.includes('cannot contain more than 50 items') ||
      message.includes('must be a positive number');

    if (isValidationError) {
      return res.status(400).json({ msg: message });
    }

    return res.status(502).json({ msg: 'ADI request failed.', details: message });
  }
});

/**
 * Phase 3 (Order Generation): proxy endpoint for ADI order placement.
 * Uses env-backed ADI credentials and shared signature generation.
 */
app.post('/api/suppliers/adi/order-generation', authMiddleware, async (req, res) => {
  const body = req.body || {};
  const clientRequestId = body.clientRequestId || crypto.randomUUID();
  const logGenerateResult = (returnCode, returnMessage) => {
    console.log(adiGenerateOrderLogLine({
      poNumber: body.poNumber,
      customerNumber: body.customerNumber,
      clientRequestId,
      returnCode,
      returnMessage,
    }));
  };

  let claimedPo = null;
  const releaseSendLock = async () => {
    if (!claimedPo) return;
    await PurchaseOrder.updateOne(
      { _id: claimedPo._id },
      { $set: { adiSendLock: '' } }
    );
    claimedPo = null;
  };

  try {
    const credentials = {
      apiKey: process.env.ADI_API_KEY,
      apiPassword: process.env.ADI_API_PASSWORD,
      apiSecretKey: process.env.ADI_API_SECRET_KEY,
    };

    if (!credentials.apiKey || !credentials.apiPassword || !credentials.apiSecretKey) {
      return res.status(500).json({ msg: 'ADI API credentials are not configured.' });
    }

    const poNumber = body.poNumber == null ? '' : String(body.poNumber).trim();
    if (poNumber) {
      const existing = await PurchaseOrder.findOne({ poNumber });
      const savedOrderNumber = existing?.adiIntegration?.adiOrderNumber
        ? String(existing.adiIntegration.adiOrderNumber).trim()
        : '';
      if (savedOrderNumber) {
        logGenerateResult(existing.adiIntegration.lastGenerateReturnCode || '', 'already placed');
        return res.status(409).json({
          msg: 'This purchase order was already sent to ADI.',
          ADIOrderNumber: savedOrderNumber,
          ReturnCode: existing.adiIntegration.lastGenerateReturnCode || '',
          ReturnMessage: existing.adiIntegration.lastGenerateReturnMessage || '',
        });
      }
      if (existing?.adiSendLock) {
        logGenerateResult('', 'send already in progress');
        return res.status(409).json({
          msg: 'This purchase order is already being sent to ADI.',
        });
      }
      if (existing) {
        // Native update so a missing lock matches. Mongoose casts this query
        // and then a brand-new purchase order looks already locked.
        const claim = await PurchaseOrder.collection.updateOne(
          {
            _id: existing._id,
            $or: [
              { adiSendLock: { $exists: false } },
              { adiSendLock: '' },
              { adiSendLock: null },
            ],
          },
          { $set: { adiSendLock: clientRequestId } }
        );
        if (claim.modifiedCount !== 1) {
          logGenerateResult('', 'send already in progress');
          return res.status(409).json({
            msg: 'This purchase order is already being sent to ADI.',
          });
        }
        claimedPo = existing;
      }
    }

    const {
      customerNumber,
      customerSuffix,
      referenceNumber,
      shipmentPickupIndicator,
      shipmentComplete,
      shipmentCarrier,
      shipmentMethod,
      pickupDC,
      promoCode,
      promoCodeType,
      emailAddress,
      dropShipmentName,
      dropShipmentAddress1,
      dropShipmentAddress2,
      dropShipmentAddress3,
      dropShipmentCity,
      dropShipmentStateProvince,
      dropShipmentZipcode,
      dropShipmentCountryCode,
      orderList,
      timestamp,
    } = req.body || {};

    const adiRequest = {
      credentials,
      customerNumber,
      customerSuffix,
      poNumber,
      referenceNumber,
      shipmentPickupIndicator,
      shipmentComplete,
      shipmentCarrier,
      shipmentMethod,
      pickupDC,
      promoCode,
      promoCodeType,
      emailAddress,
      dropShipmentName,
      dropShipmentAddress1,
      dropShipmentAddress2,
      dropShipmentAddress3,
      dropShipmentCity,
      dropShipmentStateProvince,
      dropShipmentZipcode,
      dropShipmentCountryCode,
      orderList,
      clientRequestId,
    };
    if (timestamp !== undefined) adiRequest.timestamp = timestamp;

    const adiResponse = await fetchAdiOrderGeneration(adiRequest);
    const returnCode = adiResponse?.ReturnCode ?? '';
    const returnMessage = adiResponse?.ReturnMessage ?? '';
    const orderNumber = String(adiResponse?.ADIOrderNumber || '').trim();
    const accepted = Boolean(orderNumber) || returnCode === '00' || returnCode === '0';
    logGenerateResult(returnCode, returnMessage);

    if (claimedPo && accepted) {
      await PurchaseOrder.updateOne(
        { _id: claimedPo._id },
        {
          $set: {
            'adiIntegration.adiOrderNumber': orderNumber,
            'adiIntegration.lastGenerateReturnCode': String(returnCode),
            'adiIntegration.lastGenerateReturnMessage': String(returnMessage),
            adiSendLock: clientRequestId,
          },
        }
      );
    } else if (claimedPo) {
      await PurchaseOrder.updateOne(
        { _id: claimedPo._id },
        {
          $set: {
            adiSendLock: '',
            'adiIntegration.lastGenerateReturnCode': String(returnCode),
            'adiIntegration.lastGenerateReturnMessage': String(returnMessage),
          },
        }
      );
    }

    return res.json(adiResponse);
  } catch (err) {
    const message = err?.message || 'Failed to generate ADI order.';
    logGenerateResult('', message);
    const isValidationError =
      message.includes('required') ||
      message.includes('must be') ||
      message.includes('cannot');

    if (isValidationError) {
      await releaseSendLock();
      return res.status(400).json({ msg: message });
    }

    return res.status(502).json({ msg: 'ADI request failed.', details: message });
  }
});

/**
 * Phase 4 (Order Inquiry): proxy endpoint for ADI order tracking/inquiry.
 * Uses env-backed ADI credentials and shared signature generation.
 */
app.post('/api/suppliers/adi/order-inquiry', authMiddleware, async (req, res) => {
  const body = req.body || {};
  const clientRequestId = body.clientRequestId || crypto.randomUUID();
  const logInquiryResult = (reply, returnMessage) => {
    console.log(adiOrderInquiryLogLine({
      customerNumber: body.customerNumber,
      adiOrderNumber: body.adiOrderNumber,
      clientRequestId,
      returnCode: reply?.ReturnCode ?? '',
      returnMessage: returnMessage ?? reply?.ReturnMessage ?? '',
      reply: reply || { message: returnMessage },
    }));
  };

  try {
    const credentials = {
      apiKey: process.env.ADI_API_KEY,
      apiPassword: process.env.ADI_API_PASSWORD,
      apiSecretKey: process.env.ADI_API_SECRET_KEY,
    };

    if (!credentials.apiKey || !credentials.apiPassword || !credentials.apiSecretKey) {
      return res.status(500).json({ msg: 'ADI API credentials are not configured.' });
    }

    const {
      customerNumber,
      customerSuffix,
      adiOrderNumber,
      timestamp,
    } = req.body || {};

    const adiRequest = {
      credentials,
      customerNumber,
      customerSuffix,
      adiOrderNumber,
      clientRequestId,
    };
    if (timestamp !== undefined) adiRequest.timestamp = timestamp;

    const adiResponse = await fetchAdiOrderInquiry(adiRequest);
    logInquiryResult(adiResponse);

    return res.json(adiResponse);
  } catch (err) {
    const message = err?.message || 'Failed to fetch ADI order inquiry details.';
    logInquiryResult(null, message);
    const isValidationError = message.includes('required') || message.includes('must be');

    if (isValidationError) {
      return res.status(400).json({ msg: message });
    }

    return res.status(502).json({ msg: 'ADI request failed.', details: message });
  }
});

// ===== PURCHASE ORDER ROUTES =====

// Get all purchase orders
app.get('/api/purchase-orders', authMiddleware, async (req, res) => {
  try {
    const { status, supplierId } = req.query;
    let query = {};
    if (status) query.status = status;
    if (supplierId) query.supplier = supplierId;
    
    const pos = await PurchaseOrder.find(query)
      .populate('supplier', 'name adiAccount')
      .populate('createdBy', 'username')
      .sort({ orderDate: -1 });
    res.json(pos);
  } catch (err) {
    console.error('Error fetching purchase orders:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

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
app.post('/api/purchase-orders', authMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error creating purchase order:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Update purchase order
app.put('/api/purchase-orders/:id', authMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating purchase order:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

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

app.post('/api/purchase-orders/:id/pay', authMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error paying purchase order:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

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

app.post('/api/purchase-orders/:id/spread-landed-cost', authMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error spreading landed cost:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// ===== INVENTORY ROUTES =====

/** Normalize client body so ObjectId fields don’t use "" (cast error aborts the whole update). */
function inventoryPayloadFromBody(body) {
  const supplierRaw = body.preferredSupplier;
  const preferredSupplier =
    supplierRaw != null && String(supplierRaw).trim() !== '' ? supplierRaw : null;

  const stockRaw = body.currentStock;
  const currentStock =
    stockRaw === undefined || stockRaw === null || stockRaw === ''
      ? 0
      : Number(stockRaw);

  return {
    name: String(body.name ?? '').trim(),
    sku: normalizeSku(body.sku),
    supplierPartNumber: String(body.supplierPartNumber ?? '').trim(),
    description: body.description != null ? String(body.description) : '',
    category: body.category != null ? String(body.category) : '',
    currentStock,
    unit: body.unit != null ? String(body.unit) : 'each',
    parLevel: Math.max(0, Number(body.parLevel) || 0),
    lastPrice: Math.max(0, Number(body.lastPrice) || 0),
    autoReorder: Boolean(body.autoReorder),
    preferredSupplier,
  };
}

function priceChangeFromBody(change) {
  if (!change || typeof change !== 'object') return null;
  const previousPrice = Number(change.previousPrice);
  const newPrice = Number(change.newPrice);
  if (!Number.isFinite(previousPrice) || previousPrice < 0) return null;
  if (!Number.isFinite(newPrice) || newPrice < 0) return null;
  const updatedAt = change.updatedAt ? new Date(change.updatedAt) : new Date();
  if (Number.isNaN(updatedAt.getTime())) return null;
  const roundedPrevious = Math.round(previousPrice * 100) / 100;
  const roundedNext = Math.round(newPrice * 100) / 100;
  const changeAmount = Math.round((roundedNext - roundedPrevious) * 100) / 100;
  const changePercent = roundedPrevious > 0
    ? Math.round(((changeAmount / roundedPrevious) * 100) * 100) / 100
    : null;
  return {
    previousPrice: roundedPrevious,
    newPrice: roundedNext,
    changeAmount,
    changePercent,
    updatedAt,
  };
}

function adiQuoteFromBody(quote) {
  if (!quote || typeof quote !== 'object') return null;
  return {
    itemNumber: String(quote.itemNumber || ''),
    itemPrice: String(quote.itemPrice || ''),
    allowedToBuy: String(quote.allowedToBuy || ''),
    nationalInventory: String(quote.nationalInventory || ''),
    saleStartDate: String(quote.saleStartDate || ''),
    saleEndDate: String(quote.saleEndDate || ''),
    returnMessage: String(quote.returnMessage || ''),
    checkedAt: quote.checkedAt ? new Date(quote.checkedAt) : new Date(),
  };
}

async function ensureUniqueInventorySku(sku, excludeId) {
  if (!sku) return;
  const query = { sku };
  if (excludeId) query._id = { $ne: excludeId };
  const existing = await InventoryItem.findOne(query);
  if (existing) {
    const err = new Error('SKU already exists');
    err.statusCode = 409;
    throw err;
  }
}

async function applyAndRecordStockMovement({
  item,
  type,
  quantity,
  reason = '',
  unitCost,
  unitPrice,
  source,
  userId,
}) {
  const result = applyStockChange(item.currentStock, { type, quantity });
  if (result.error) {
    const err = new Error(result.error);
    err.statusCode = 400;
    throw err;
  }

  item.currentStock = result.newStock;
  if (result.delta > 0) item.lastRestocked = new Date();
  if (
    type === 'receive' &&
    unitCost != null &&
    Number.isFinite(Number(unitCost)) &&
    Number(unitCost) >= 0
  ) {
    item.lastPrice = Number(unitCost);
  }
  await item.save();

  const movement = await InventoryMovement.create({
    itemId: item._id,
    sku: item.sku,
    type,
    quantity: Number(quantity),
    previousStock: result.previousStock,
    newStock: result.newStock,
    unitCost: unitCost != null ? Number(unitCost) : item.lastPrice,
    ...(unitPrice != null && unitPrice !== '' && Number.isFinite(Number(unitPrice))
      ? { unitPrice: Number(unitPrice) }
      : {}),
    reason: reason ? String(reason) : '',
    source: source || { kind: 'manual' },
    createdBy: userId,
  });

  return { item, movement };
}

async function findOrCreatePartItem({ description, sku, paid, supplierId }) {
  const skuValue = normalizeSku(sku);
  const supplier = supplierId && mongoose.Types.ObjectId.isValid(String(supplierId)) ? supplierId : null;
  const assignSupplier = async (item) => {
    if (!supplier) return item;
    item.preferredSupplier = supplier;
    await item.save();
    return item;
  };
  if (skuValue) {
    const existing = await InventoryItem.findOne({ sku: skuValue });
    if (existing) return assignSupplier(existing);
    return InventoryItem.create({
      name: description || skuValue,
      sku: skuValue,
      currentStock: 0,
      lastPrice: Number(paid) || 0,
      ...(supplier ? { preferredSupplier: supplier } : {}),
    });
  }
  const name = String(description || '').trim();
  if (!name) return null;
  const named = await InventoryItem.find({ name });
  const unnamedSku = named.find((item) => !normalizeSku(item.sku));
  if (unnamedSku) return assignSupplier(unnamedSku);
  return InventoryItem.create({
    name,
    currentStock: 0,
    lastPrice: Number(paid) || 0,
    ...(supplier ? { preferredSupplier: supplier } : {}),
  });
}

function syncJobParts({ previous, next, source, reason, userId }) {
  return syncPartLines({
    previous,
    next,
    source,
    reason,
    findOrCreate: findOrCreatePartItem,
    applyMovement: (movement) => applyAndRecordStockMovement({
      ...movement,
      userId,
    }),
  });
}

async function repairKeptStock({ lines, source, reason, userId }) {
  const groups = new Map();
  for (const line of lines || []) {
    if (line?.inventoryDisposition !== 'stock') continue;
    const quantity = Number(line.quantity) || 0;
    const itemId = String(line.inventoryItemId || '');
    if (quantity <= 0 || !itemId) continue;
    const group = groups.get(itemId) || { quantity: 0, paid: line.paid, price: line.price };
    group.quantity += quantity;
    if (line.paid != null && line.paid !== '') group.paid = line.paid;
    if (line.price != null && line.price !== '') group.price = line.price;
    groups.set(itemId, group);
  }
  for (const [itemId, group] of groups) {
    const item = await InventoryItem.findById(itemId);
    if (!item) continue;
    const movements = await InventoryMovement.find({
      itemId: item._id,
      'source.kind': source.kind,
      'source.id': source.id,
    });
    const owed = stockStillOwed(group.quantity, movements);
    if (owed <= 0) continue;
    await applyAndRecordStockMovement({
      item,
      type: 'receive',
      quantity: owed,
      unitCost: group.paid,
      unitPrice: group.price,
      reason: `Purchased for ${reason}`,
      source,
      userId,
    });
  }
}

function syncServiceJobParts({ previous, next, source, reason, userId }) {
  return syncServiceJobInventory({
    previous,
    next,
    source,
    reason,
    findOrCreate: findOrCreatePartItem,
    applyMovement: (movement) => applyAndRecordStockMovement({
      ...movement,
      userId,
    }),
  }).then(async (synced) => {
    await repairKeptStock({ lines: synced?.lines || next, source, reason, userId });
    return synced;
  });
}

function inventoryConflictResponse(res, err) {
  if (err.statusCode === 409 || isDuplicateKeyError(err)) {
    return res.status(409).json({ msg: 'SKU already exists' });
  }
  if (err.statusCode === 400) {
    return res.status(400).json({ msg: err.message });
  }
  return null;
}

// Get inventory items (with low stock alert)
app.get('/api/inventory', authMiddleware, async (req, res) => {
  try {
    const { lowStock } = req.query;
    let query = {};
    
    if (lowStock === 'true') {
      // Find items where currentStock < parLevel
      const items = await InventoryItem.find({
        parLevel: { $gt: 0 }
      }).populate('preferredSupplier', 'name adiAccount');
      
      const lowStockItems = items.filter(item => item.currentStock < item.parLevel);
      return res.json(lowStockItems);
    }
    
    const items = await InventoryItem.find(query)
      .populate('preferredSupplier', 'name adiAccount')
      .sort({ name: 1 });
    res.json(items);
  } catch (err) {
    console.error('Error fetching inventory:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Create inventory item
app.post('/api/inventory', authMiddleware, async (req, res) => {
  try {
    const data = inventoryPayloadFromBody(req.body);
    if (!data.name) {
      return res.status(400).json({ msg: 'Item name is required' });
    }
    if (!Number.isFinite(data.currentStock) || data.currentStock < 0) {
      return res.status(400).json({ msg: 'Stock cannot be negative' });
    }
    await ensureUniqueInventorySku(data.sku);
    if (data.sku == null) delete data.sku;
    const item = new InventoryItem(data);
    if (req.body.adiQuote) item.adiQuote = adiQuoteFromBody(req.body.adiQuote);
    await item.save();
    await item.populate('preferredSupplier', 'name adiAccount');
    await recordActivity(req, {
      action: 'added',
      entityType: 'inventory',
      entityId: item._id,
      detail: `inventory item ${item.name}`,
    });
    res.status(201).json(item);
  } catch (err) {
    if (inventoryConflictResponse(res, err)) return;
    console.error('Error creating inventory item:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/inventory/:id', authMiddleware, async (req, res) => {
  try {
    const data = inventoryPayloadFromBody(req.body);
    if (!data.name) {
      return res.status(400).json({ msg: 'Item name is required' });
    }
    if (!Number.isFinite(data.currentStock) || data.currentStock < 0) {
      return res.status(400).json({ msg: 'Stock cannot be negative' });
    }
    await ensureUniqueInventorySku(data.sku, req.params.id);

    const existing = await InventoryItem.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ msg: 'Inventory item not found' });
    }

    existing.name = data.name;
    // A blank barcode is unset. Calling $unset on the document throws and blocks the save.
    if (data.sku == null) {
      existing.sku = undefined;
    } else {
      existing.sku = data.sku;
    }
    existing.supplierPartNumber = data.supplierPartNumber;
    existing.description = data.description;
    existing.category = data.category;
    existing.unit = data.unit;
    existing.parLevel = data.parLevel;
    existing.lastPrice = data.lastPrice;
    existing.autoReorder = data.autoReorder;
    existing.preferredSupplier = data.preferredSupplier;
    existing.currentStock = data.currentStock;
    if (req.body.adiQuote) {
      existing.adiQuote = adiQuoteFromBody(req.body.adiQuote);
    }
    if (req.body.replacePriceHistory === true) {
      const replacement = Array.isArray(req.body.priceHistory) ? req.body.priceHistory : [];
      existing.priceHistory = replacement.map(priceChangeFromBody).filter(Boolean);
    } else {
      const priceChange = priceChangeFromBody(req.body.priceChange);
      if (priceChange) {
        existing.priceHistory = [priceChange, ...(existing.priceHistory || [])];
      }
    }
    await existing.save();
    await existing.populate('preferredSupplier', 'name adiAccount');
    await recordActivity(req, {
      action: 'updated',
      entityType: 'inventory',
      entityId: existing._id,
      detail: `inventory item ${existing.name}`,
    });
    res.json(existing);
  } catch (err) {
    if (inventoryConflictResponse(res, err)) return;
    console.error('Error updating inventory item:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/inventory/:id/stock', authMiddleware, async (req, res) => {
  try {
    const item = await InventoryItem.findById(req.params.id);
    if (!item) {
      return res.status(404).json({ msg: 'Inventory item not found' });
    }
    const { type, quantity, reason, unitCost, source, customerId, projectId } = req.body || {};
    const preview = applyStockChange(item.currentStock, { type, quantity });
    if (preview.error) {
      return res.status(400).json({ msg: preview.error });
    }

    const assignmentError = jobAssignmentError(preview.delta, { customerId, projectId, type });
    if (assignmentError) {
      return res.status(400).json({ msg: assignmentError });
    }

    let customer = null;
    let project = null;
    if (customerId && projectId) {
      customer = await Customer.findById(customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer not found' });
      }
      project = customer.projects.id(projectId);
      if (!project) {
        return res.status(404).json({ msg: 'Project not found' });
      }
    }

    const usedQty = type === 'untracked'
      ? Number(quantity)
      : (preview.delta < 0 ? -preview.delta : 0);
    const jobLabel = project ? `${customer.name} — ${project.name}` : '';
    let movementReason = reason != null ? String(reason) : '';
    if (!movementReason) {
      if (type === 'untracked' && jobLabel) movementReason = `Used on ${jobLabel}, never received into inventory`;
      else if (jobLabel && usedQty) movementReason = `Used on ${jobLabel}`;
      else if (type === 'set') movementReason = 'Physical count';
    }

    const result = await applyAndRecordStockMovement({
      item,
      type,
      quantity,
      reason: movementReason,
      unitCost,
      source: project
        ? { kind: 'job', id: `${customer._id}:${project._id}` }
        : (source || { kind: type === 'set' ? 'count' : 'manual' }),
      userId: req.user.id,
    });

    let jobMaterial = null;
    if (project && usedQty > 0) {
      jobMaterial = applyJobUsageToProject(project, item, usedQty, {
        chargedFromStock: type !== 'untracked',
      });
      await customer.save();
    }

    await result.item.populate('preferredSupplier', 'name adiAccount');
    const payload = { item: result.item, movement: result.movement };
    if (type === 'set') {
      const counted = reconcileCount(preview.previousStock, quantity);
      if (!counted.error) payload.reconcile = counted;
    }
    if (jobMaterial) payload.jobMaterial = jobMaterial;
    res.json(payload);
  } catch (err) {
    if (inventoryConflictResponse(res, err)) return;
    console.error('Error adjusting inventory stock:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/inventory/:id/add-to-job', authMiddleware, async (req, res) => {
  try {
    const item = await InventoryItem.findById(req.params.id);
    if (!item) return res.status(404).json({ msg: 'Inventory item not found' });
    const built = lineForInventoryOnJob(item, req.body || {});
    if (built.error) return res.status(400).json({ msg: built.error });

    const customerId = String(req.body?.customerId || '');
    const jobId = String(req.body?.jobId || '');
    if (!mongoose.Types.ObjectId.isValid(customerId) || !mongoose.Types.ObjectId.isValid(jobId)) {
      return res.status(400).json({ msg: 'Choose a job' });
    }
    const customer = await Customer.findById(customerId);
    if (!customer) return res.status(404).json({ msg: 'Customer not found' });
    const job = customer.serviceJobs.id(jobId);
    if (!job) return res.status(404).json({ msg: 'Job not found' });

    const previous = serviceJobLines(job);
    const next = [...previous, built.line];
    const synced = await syncServiceJobParts({
      previous,
      next,
      source: { kind: 'service-job', id: `${customer._id}:${job._id}` },
      reason: job.name,
      userId: req.user.id,
    });
    const chargeLines = normalizeServiceJobLines({ chargeLines: synced?.lines || next });
    const totals = totalsForJobLines(job, chargeLines);
    job.chargeLines = chargeLines;
    job.parts = [];
    job.laborPay = totals.laborPay;
    job.linesTotal = totals.linesTotal;
    job.tax = totals.tax;
    job.amountDue = totals.amountDue;
    job.variance = totals.variance;
    await customer.save();
    const savedItem = await InventoryItem.findById(item._id);
    res.status(201).json({ job, item: savedItem });
  } catch (err) {
    if (err.statusCode === 400) return res.status(400).json({ msg: err.message });
    console.error('Error adding inventory to a job:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/inventory/:id/add-to-bid', authMiddleware, async (req, res) => {
  try {
    const item = await InventoryItem.findById(req.params.id);
    if (!item) return res.status(404).json({ msg: 'Inventory item not found' });

    const customerId = String(req.body?.customerId || '');
    const bidId = String(req.body?.bidId || '');
    if (!mongoose.Types.ObjectId.isValid(customerId) || !mongoose.Types.ObjectId.isValid(bidId)) {
      return res.status(400).json({ msg: 'Choose a bid' });
    }
    const customer = await Customer.findById(customerId);
    if (!customer) return res.status(404).json({ msg: 'Customer not found' });
    const bid = customer.bids.id(bidId);
    if (!bid) return res.status(404).json({ msg: 'Bid not found' });

    const built = lineForInventoryOnBid(item, {
      quantity: req.body?.quantity,
      markupPercent: bid.markupPercent,
    });
    if (built.error) return res.status(400).json({ msg: built.error });

    const updated = bidWithInventoryLine(bid, built.line);
    bid.lines = updated.lines;
    bid.linesTotal = updated.linesTotal;
    bid.quotedAmount = updated.quotedAmount;
    await customer.save();
    const savedItem = await InventoryItem.findById(item._id);
    res.status(201).json({ bid, item: savedItem });
  } catch (err) {
    console.error('Error adding inventory to a bid:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/inventory/:id/movements', authMiddleware, async (req, res) => {
  try {
    const item = await InventoryItem.findById(req.params.id);
    if (!item) {
      return res.status(404).json({ msg: 'Inventory item not found' });
    }
    const movements = await InventoryMovement.find({ itemId: item._id }).sort({ createdAt: -1 });
    res.json(movements);
  } catch (err) {
    console.error('Error fetching inventory movements:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/inventory/merge', authMiddleware, async (req, res) => {
  try {
    const keeperId = String(req.body?.keeperId || '');
    const removeId = String(req.body?.removeId || '');
    if (!keeperId || !removeId || keeperId === removeId) {
      return res.status(400).json({ msg: 'Choose two different inventory items to merge' });
    }
    const keeper = await InventoryItem.findById(keeperId);
    const other = await InventoryItem.findById(removeId);
    if (!keeper || !other) {
      return res.status(404).json({ msg: 'Inventory item not found' });
    }
    const merged = mergedInventoryFields(keeper, other);
    if (merged.sku) {
      await ensureUniqueInventorySku(merged.sku, keeper._id);
      keeper.sku = merged.sku;
    } else {
      keeper.sku = undefined;
    }
    keeper.supplierPartNumber = merged.supplierPartNumber;
    keeper.currentStock = merged.currentStock;
    if (!(Number(keeper.lastPrice) > 0) && merged.lastPrice) keeper.lastPrice = merged.lastPrice;
    if (!String(keeper.description || '').trim() && merged.description) keeper.description = merged.description;
    await keeper.save();
    if (!merged.sku) {
      await InventoryItem.updateOne({ _id: keeper._id }, { $unset: { sku: 1 } });
    }
    await InventoryMovement.updateMany({ itemId: other._id }, { $set: { itemId: keeper._id } });
    await InventoryItem.findByIdAndDelete(other._id);
    await keeper.populate('preferredSupplier', 'name adiAccount');
    res.json(keeper);
  } catch (err) {
    if (inventoryConflictResponse(res, err)) return;
    console.error('Error merging inventory items:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/inventory/:id', authMiddleware, async (req, res) => {
  try {
    const item = await InventoryItem.findByIdAndDelete(req.params.id);
    if (!item) {
      return res.status(404).json({ msg: 'Inventory item not found' });
    }
    await InventoryMovement.deleteMany({ itemId: item._id });
    await recordActivity(req, {
      action: 'deleted',
      entityType: 'inventory',
      entityId: item._id,
      detail: `inventory item ${item.name}`,
    });
    res.json({ msg: 'Inventory item deleted' });
  } catch (err) {
    console.error('Error deleting inventory item:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/quick-picks', authMiddleware, async (req, res) => {
  try {
    const picks = await QuickPick.find({}).lean();
    res.json({ quickPicks: orderQuickPicks(picks) });
  } catch (err) {
    console.error('Error listing quick picks:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/quick-picks/order', authMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error ordering quick picks:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// Adjust one saved part. Changing its SKU updates this record.
// A SKU or description that already belongs to a different part is refused.
app.put('/api/quick-picks/:id', authMiddleware, async (req, res) => {
  try {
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
      updatedAt: new Date(),
    }, { new: true });
    res.json(saved);
  } catch (err) {
    console.error('Error updating quick pick:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/quick-picks', authMiddleware, async (req, res) => {
  try {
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
      updatedAt: new Date(),
    };
    if (existing) {
      const saved = await QuickPick.findByIdAndUpdate(existing._id, fields, { new: true });
      return res.json(saved);
    }
    const created = await QuickPick.create(fields);
    res.status(201).json(created);
  } catch (err) {
    console.error('Error saving quick pick:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/quick-picks/:id', authMiddleware, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ msg: 'Quick pick not found' });
    }
    const removed = await QuickPick.findByIdAndDelete(req.params.id);
    if (!removed) return res.status(404).json({ msg: 'Quick pick not found' });
    res.json({ msg: 'Quick pick removed' });
  } catch (err) {
    console.error('Error removing quick pick:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/brinks-price-list', authMiddleware, async (req, res) => {
  try {
    const items = await BrinksPriceItem.find({}).sort({ sku: 1 }).lean();
    res.json({ items: filterBrinksPriceList(items, req.query.q) });
  } catch (err) {
    console.error('Error listing Brinks price list:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/brinks-price-list/import', authMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error importing Brinks price list:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/brinks-price-list', authMiddleware, async (req, res) => {
  try {
    await BrinksPriceItem.deleteMany({});
    res.json({ msg: 'Brinks price list deleted', count: 0, items: [] });
  } catch (err) {
    console.error('Error deleting Brinks price list:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/cost-centers', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const centers = await ensureCostCenters(CostCenter);
    res.json(centers);
  } catch (err) {
    console.error('Error listing cost centers:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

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

app.get('/api/accounting/checking-lines', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const lines = await CheckingLine.find({}).sort({ postedDate: -1, createdAt: -1 });
    res.json(lines);
  } catch (err) {
    console.error('Error listing checking lines:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/accounting/checking-statements', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const docs = await CheckingStatement.find({}).lean();
    const book = checkingStatementBook(docs);
    if (book.current) return res.json(book);
    const lines = await CheckingLine.find({}).select('postedDate createdAt').lean();
    res.json(withStoredStatement(book, lines));
  } catch (err) {
    console.error('Error listing checking statements:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/accounting/checking-import', authMiddleware, adminMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error importing checking CSV:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/accounting/checking-lines/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating checking line:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/expenses', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error listing expenses:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/expenses', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error creating expense:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/expenses/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating expense:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/expenses/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error deleting expense:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/labor-entries', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error listing labor entries:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/labor-entries', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error creating labor entry:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/labor-entries/:id', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error updating labor entry:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/labor-entries/:id', authMiddleware, staffMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error deleting labor entry:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

/** Keep the pay rate from the first time hours were saved. A blank rate copies the saver. */
async function stampLaborCostRate(next, existing, userId) {
  const saved = existing?.laborCostRate;
  if (saved != null && saved !== '') return { ...next, laborCostRate: saved };
  if (!((Number(next?.hoursWorked) || 0) > 0)) return next;
  const workerId = existing?.createdBy || userId;
  const user = await User.findById(workerId).select('laborRate');
  return { ...next, laborCostRate: snapshotPayRate(user) };
}

/** Older tickets have hours and no snapshot. Use the creator's current pay rate for the books. */
async function attachWorkerPayRates(orders) {
  const list = Array.isArray(orders) ? orders : [];
  const missing = list.filter((order) => (
    (Number(order?.hoursWorked) || 0) > 0
    && (order.laborCostRate == null || order.laborCostRate === '')
    && order.createdBy
  ));
  if (!missing.length) return list;
  const workers = await User.find({
    _id: { $in: missing.map((order) => order.createdBy) },
  }).select('laborRate').lean();
  const rates = new Map(workers.map((worker) => [String(worker._id), snapshotPayRate(worker)]));
  missing.forEach((order) => {
    if (!rates.has(String(order.createdBy))) return;
    order.laborCostRate = rates.get(String(order.createdBy));
  });
  return list;
}

app.get('/api/accounting/tennessee-sales-tax', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const customers = await Customer.find({}).lean();
    res.json(buildTennesseeSalesTax({
      jobs: salesFromCustomers(customers),
      from: req.query.from || null,
      to: req.query.to || null,
    }));
  } catch (err) {
    console.error('Error building Tennessee sales tax:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.get('/api/accounting/summary', authMiddleware, adminMiddleware, async (req, res) => {
  try {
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
  } catch (err) {
    console.error('Error building accounting summary:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

// ===== SUBCONTRACTOR WORK ORDERS (Brinks tickets; not Customer.projects) =====

app.get('/api/subcontractor-work-orders', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const orders = await attachWorkerPayRates(
      await SubcontractorWorkOrder.find({}).sort({ createdAt: -1, scheduledDate: -1 }).lean()
    );
    const receipts = await BrinksReceipt.find({}).lean();
    const status = req.query.status;
    if (status && !isKnownStatus(status)) {
      return res.status(400).json({ msg: 'Invalid status' });
    }
    res.json(filterWorkOrdersByStatus(ordersWithReceiptPayments(orders, receipts), status));
  } catch (err) {
    console.error('Error listing subcontractor work orders:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.post('/api/subcontractor-work-orders', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const checked = validateWorkOrder(req.body || {});
    if (checked.error) return res.status(400).json({ msg: checked.error });
    const synced = await syncJobParts({
      previous: [],
      next: checked.value.equipmentLines,
      source: { kind: 'subcontractor', id: 'new' },
      reason: checked.value.workOrderNumber,
      userId: req.user.id,
    });
    const order = await SubcontractorWorkOrder.create({
      ...await stampLaborCostRate(checked.value, null, req.user.id),
      equipmentLines: synced.lines,
      createdBy: req.user.id,
    });
    res.status(201).json(order);
  } catch (err) {
    console.error('Error creating subcontractor work order:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/subcontractor-work-orders/:id', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const checked = validateWorkOrder(req.body || {});
    if (checked.error) return res.status(400).json({ msg: checked.error });
    const existing = await SubcontractorWorkOrder.findById(req.params.id);
    if (existing) {
      checked.value.status = advanceStatus(existing.status, checked.value.status, SUBCONTRACTOR_STATUS_FLOW);
    }
    if (!existing) return res.status(404).json({ msg: 'Work order not found' });
    const receipts = await BrinksReceipt.find({ 'allocations.workOrderId': existing._id }).lean();
    const payment = paymentForWorkOrder(existing._id, receipts);
    if (payment) {
      checked.value.paidAmount = payment.paidAmount;
      checked.value.paidDate = payment.paidDate;
      checked.value.variance = reconcileVariance(checked.value.amountDue, payment.paidAmount);
    }
    const synced = await syncJobParts({
      previous: existing.equipmentLines,
      next: checked.value.equipmentLines,
      source: { kind: 'subcontractor', id: String(existing._id) },
      reason: checked.value.workOrderNumber,
      userId: req.user.id,
    });
    const order = await SubcontractorWorkOrder.findByIdAndUpdate(
      req.params.id,
      {
        ...await stampLaborCostRate(checked.value, existing, req.user.id),
        equipmentLines: synced.lines,
        updatedAt: new Date(),
      },
      { new: true, runValidators: true }
    );
    if (!order) return res.status(404).json({ msg: 'Work order not found' });
    res.json(order);
  } catch (err) {
    console.error('Error updating subcontractor work order:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/subcontractor-work-orders/:id', authMiddleware, staffMiddleware, async (req, res) => {
  try {
    const order = await SubcontractorWorkOrder.findById(req.params.id);
    if (!order) return res.status(404).json({ msg: 'Work order not found' });
    await syncJobParts({
      previous: order.equipmentLines,
      next: [],
      source: { kind: 'subcontractor', id: String(order._id) },
      reason: order.workOrderNumber,
      userId: req.user.id,
    });
    await order.deleteOne();
    res.json({ msg: 'Work order deleted' });
  } catch (err) {
    console.error('Error deleting subcontractor work order:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

/** Write each job's paid amount from the receipts that include it. */
async function syncWorkOrderPayments(workOrderIds) {
  const ids = [...new Set((workOrderIds || []).map((id) => String(id || '')).filter(Boolean))];
  if (!ids.length) return;
  const receipts = await BrinksReceipt.find({
    'allocations.workOrderId': { $in: ids },
  }).lean();
  for (const id of ids) {
    const order = await SubcontractorWorkOrder.findById(id);
    if (!order) continue;
    const payment = paymentForWorkOrder(id, receipts);
    if (payment) {
      order.paidAmount = payment.paidAmount;
      order.paidDate = payment.paidDate;
      order.variance = reconcileVariance(order.amountDue, payment.paidAmount);
    } else {
      order.paidAmount = null;
      order.paidDate = null;
      order.variance = null;
    }
    order.updatedAt = new Date();
    await order.save();
  }
}

app.post('/api/brinks-receipts', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const checked = validateBrinksReceipt(req.body || {});
    if (checked.error) return res.status(400).json({ msg: checked.error });
    const ids = checked.value.allocations.map((line) => line.workOrderId);
    const found = await SubcontractorWorkOrder.find({ _id: { $in: ids } }).select('_id').lean();
    if (found.length !== ids.length) return res.status(400).json({ msg: 'Work order not found' });
    const receipt = await BrinksReceipt.create({
      ...checked.value,
      createdBy: req.user.id,
    });
    await syncWorkOrderPayments(ids);
    const reference = checked.value.reference ? ` ${checked.value.reference}` : '';
    await recordActivity(req, {
      action: 'recorded',
      entityType: 'brinks-receipt',
      entityId: receipt._id,
      detail: `a $${checked.value.amount.toFixed(2)} Brinks receipt${reference} across ${ids.length} jobs`,
    });
    res.status(201).json(receipt);
  } catch (err) {
    console.error('Error recording Brinks receipt:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.put('/api/brinks-receipts/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    if (typeof req.body?.complete !== 'boolean') {
      return res.status(400).json({ msg: 'Decide whether the deposit is complete' });
    }
    const receipt = await BrinksReceipt.findById(req.params.id);
    if (!receipt) return res.status(404).json({ msg: 'Receipt not found' });
    receipt.complete = req.body.complete;
    receipt.variance = brinksDepositVariance(receipt.amount, receipt.allocations).variance;
    receipt.updatedAt = new Date();
    await receipt.save();
    const decision = receipt.complete ? 'complete' : 'open';
    await recordActivity(req, {
      action: 'updated',
      entityType: 'brinks-receipt',
      entityId: receipt._id,
      detail: `a Brinks deposit as ${decision}`,
    });
    res.json(receipt);
  } catch (err) {
    console.error('Error updating Brinks receipt:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

app.delete('/api/brinks-receipts/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const receipt = await BrinksReceipt.findById(req.params.id);
    if (!receipt) return res.status(404).json({ msg: 'Receipt not found' });
    const ids = (receipt.allocations || []).map((line) => line.workOrderId);
    await receipt.deleteOne();
    await syncWorkOrderPayments(ids);
    await recordActivity(req, {
      action: 'deleted',
      entityType: 'brinks-receipt',
      entityId: req.params.id,
      detail: 'a Brinks receipt',
    });
    res.json({ msg: 'Receipt deleted' });
  } catch (err) {
    console.error('Error deleting Brinks receipt:', err);
    res.status(500).json({ msg: 'Server error', error: err.message });
  }
});

const COMPLETED_SERVICE_JOB_STATUSES = new Set(['completed', 'invoiced', 'paid']);

/**
 * A finished service job belongs on the installation history.
 * Updating the same job again does not add a second row.
 */
async function recordServiceJobHistory(customer, job) {
  if (!COMPLETED_SERVICE_JOB_STATUSES.has(String(job?.status || ''))) return;
  const existing = await ServiceHistory.findOne({
    customerId: customer._id,
    projectId: job._id,
  });
  if (existing) return;
  const site = [job.siteName, job.siteAddress, job.siteCity].map((part) => String(part || '').trim()).filter(Boolean);
  await ServiceHistory.create({
    customerId: customer._id,
    projectId: job._id,
    customerName: customer.name || '',
    customerPhone: customer.phone || '',
    customerAddress: customer.address || '',
    projectName: job.name || '',
    summary: site.join(', ') || job.name || '',
    details: job.jobNumber ? `Job ${job.jobNumber}` : '',
    type: serviceHistoryTypeFromProjectWorkType(job.workType),
    completedAt: job.completedDate || new Date(),
  });
}

async function prepareServiceJob(customer, job, body, { creating } = {}) {
  const next = { ...(body || {}) };
  if (creating && (next.hourlyRate === '' || next.hourlyRate == null)) {
    next.hourlyRate = rateForNewJob(next.hourlyRate, await loadCompanyLaborRate());
  }
  if (!creating && job?._id) {
    const entries = await LaborEntry.find({ customerId: customer._id, projectId: job._id }).lean();
    if (entries.length) {
      const labor = serviceJobLabor(next, entries);
      next.hoursWorked = labor.hoursWorked;
    }
  }
  return next;
}

async function onServiceJobEvent(req, customer, job, { action, detail }) {
  await recordActivity(req, {
    action,
    entityType: 'job',
    entityId: job?._id,
    detail,
    customerId: customer?._id,
    projectId: job?._id,
  });
}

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
  if (DEBUG_API) {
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