/**
 * Mongoose documents for the shop. Registered once when this module loads.
 * Route files share these models. The document fields are unchanged.
 */
import mongoose from 'mongoose';

import {
  DEFAULT_SUBCONTRACTOR_JOB_TYPE,
  DEFAULT_SUBCONTRACTOR_STATUS,
  SUBCONTRACTOR_JOB_TYPE_VALUES,
  SUBCONTRACTOR_STATUS_VALUES,
} from '../lib/subcontractorWorkOrders.js';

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
    purchaseOrders: [{
      purchaseOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder' },
      poNumber: { type: String, default: '' },
    }],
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
    // The package page the customer saw on Build a Bid. Part prices stay off this copy.
    packageCopy: {
      companyName: { type: String, default: '' },
      license: { type: String, default: '' },
      phone: { type: String, default: '' },
      bidAmountLabel: { type: String, default: '' },
      includedHeading: { type: String, default: '' },
      includedItems: [{ type: String }],
      lines: [{
        text: { type: String, default: '' },
        quantity: { type: Number, default: 0 },
        _id: false,
      }],
      total: { type: Number, default: 0 },
    },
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
export const Customer = mongoose.model('Customer', customerSchema);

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
export const User = mongoose.model('User', userSchema);

// Who is emailed when the public Request a Bid form is submitted. One document.
export const BID_ALERT_SETTINGS_KEY = 'bid-alerts';
const bidAlertSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: BID_ALERT_SETTINGS_KEY },
  recipients: { type: [String], default: [] },
});
export const BidAlertSettings = mongoose.model('BidAlertSettings', bidAlertSettingsSchema);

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
export const BidAlertSent = mongoose.model('BidAlertSent', bidAlertSentSchema);

export const COMPANY_LABOR_KEY = 'company-labor';
const companyLaborSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: COMPANY_LABOR_KEY },
  customerLaborRate: { type: Number, default: 120 },
});
export const CompanyLaborSettings = mongoose.model('CompanyLaborSettings', companyLaborSettingsSchema);

// Wording printed on every generated bid. One document for the company.
export const BID_TEMPLATE_KEY = 'bid-template';
const bidTemplateSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: BID_TEMPLATE_KEY },
  template: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
});
export const BidTemplateSettings = mongoose.model('BidTemplateSettings', bidTemplateSettingsSchema);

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
export const Activity = mongoose.model('Activity', activitySchema);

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
export const Supplier = mongoose.model('Supplier', supplierSchema);

// Purchase Order Schema
const purchaseOrderSchema = new mongoose.Schema({
  poNumber: { type: String, unique: true, required: true },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  serviceJobId: { type: mongoose.Schema.Types.ObjectId },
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
export const PurchaseOrder = mongoose.model('PurchaseOrder', purchaseOrderSchema);

const supplierPaymentSchema = new mongoose.Schema({
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
  purchaseOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true },
  amount: { type: Number, required: true },
  note: { type: String, default: '' },
  paidAt: { type: Date, default: Date.now },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now },
});
export const SupplierPayment = mongoose.model('SupplierPayment', supplierPaymentSchema);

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
export const InventoryItem = mongoose.model('InventoryItem', inventoryItemSchema);

// Parts reused on job lines: description, SKU, price charged, and amount paid.
const quickPickSchema = new mongoose.Schema({
  description: { type: String, default: '', trim: true },
  sku: { type: String, default: '', trim: true },
  price: { type: Number, default: null },
  paid: { type: Number, default: null },
  laborHours: { type: Number, default: 0 },
  sortOrder: Number,
  updatedAt: { type: Date, default: Date.now },
});
export const QuickPick = mongoose.model('QuickPick', quickPickSchema);

// One question on the public build-a-bid walkthrough.
// Linked quick picks are one priced unit. quickPickId stays the first of that list.
const buildBidStepSchema = new mongoose.Schema({
  key: { type: String, unique: true, sparse: true },
  question: { type: String, default: '', trim: true },
  explanation: { type: String, default: '', trim: true },
  line: { type: String, default: '', trim: true },
  answer: { type: String, enum: ['count', 'yes-no'], default: 'count' },
  max: { type: Number, default: null },
  cameras: { type: Boolean, default: false },
  system: { type: String, default: 'burglar' },
  quickPickId: { type: mongoose.Schema.Types.ObjectId, ref: 'QuickPick', default: null },
  quickPickIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'QuickPick' }],
  sortOrder: Number,
  updatedAt: { type: Date, default: Date.now },
});
export const BuildBidStep = mongoose.model('BuildBidStep', buildBidStepSchema);

// Categories the customer can choose, and which of those are offered.
const buildBidSettingsSchema = new mongoose.Schema({
  key: { type: String, unique: true, default: 'build-bid' },
  categories: [{
    id: { type: String, required: true },
    label: { type: String, required: true },
    _id: false,
  }],
  systems: [{ type: String }],
});
export const BUILD_BID_SETTINGS_KEY = 'build-bid';
export const BuildBidSettings = mongoose.model('BuildBidSettings', buildBidSettingsSchema);

// One person who opened the package offer. The visitor id is the analytics cookie.
const buildBidFinishSchema = new mongoose.Schema({
  visitor: { type: String, required: true, unique: true },
  finishedOn: { type: String, required: true },
});
export const BuildBidFinish = mongoose.model('BuildBidFinish', buildBidFinishSchema);

// Brinks dealer price sheet. Separate from quick picks; import replaces the whole list.
const brinksPriceItemSchema = new mongoose.Schema({
  sku: { type: String, required: true, trim: true },
  description: { type: String, default: '', trim: true },
  bhsPrice: { type: Number, required: true },
  manufacturer: { type: String, default: '', trim: true },
  importedAt: { type: Date, default: Date.now },
});
export const BrinksPriceItem = mongoose.model('BrinksPriceItem', brinksPriceItemSchema);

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
export const InventoryMovement = mongoose.model('InventoryMovement', inventoryMovementSchema);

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
export const ServiceHistory = mongoose.model('ServiceHistory', serviceHistorySchema);

const costCenterSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  name: { type: String, required: true },
  defaultClass: { type: String, enum: ['indirect', 'direct'], default: 'indirect' },
  active: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
});
export const CostCenter = mongoose.model('CostCenter', costCenterSchema);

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
export const Expense = mongoose.model('Expense', expenseSchema);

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
export const CheckingLine = mongoose.model('CheckingLine', checkingLineSchema);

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
export const CheckingStatement = mongoose.model('CheckingStatement', checkingStatementSchema);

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
export const LaborEntry = mongoose.model('LaborEntry', laborEntrySchema);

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
export const SubcontractorWorkOrder = mongoose.model('SubcontractorWorkOrder', subcontractorWorkOrderSchema);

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
export const BrinksReceipt = mongoose.model('BrinksReceipt', brinksReceiptSchema);
