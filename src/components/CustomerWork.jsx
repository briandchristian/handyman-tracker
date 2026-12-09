/**
 * Jobs and bids on one customer.
 * A job is a single ticket. Each line has a price, and Paid is the optional cost.
 * A bid stays a quote until Import into job copies it onto a job.
 * A bid that a job already carries is shown in green with the job number.
 * That job reports the bid's quoted amount.
 * Notes on a job are a list, separate from the job form, so saving the job leaves them in place.
 * Create PO copies the job lines onto a draft purchase order. Cost is the supplier price.
 * Generate bid prints the shared bid document from these lines and the quoted amount.
 * Quick pick stores a line's description, SKU, price, and paid amount for the next job.
 * On a job, that list stays closed until Quick picks is opened.
 * On a bid being edited, Bid quick picks stays closed until that heading is opened.
 * A pick already on the job is grayed out, shows how many are on the ticket, and cannot be added again.
 * A pick already on the bid is grayed out the same way and shows how many are on the quote.
 * That bid line's quantity stays editable.
 * A line that already has a description, SKU, quantity, price, or paid amount shows that data until Edit line opens the fields.
 * A started line stays yellow until description, quantity, price, SKU, and line paid are filled, then green.
 * Line paid is yellow when blank and green when entered.
 * A blank line starts open so a new job can be typed.
 * The list keeps a dragged order. The dropdown stays in name order.
 * On a phone each quick pick name fills the card and wraps on word boundaries.
 * SKU, price, and paid stay whole. Add to line and Remove quick pick stack
 * under the name, each as wide as the card.
 * Keep in inventory leaves the purchase on the shelf. Use on this job records the purchase, then uses it.
 * The line supplier is who that part was bought from.
 * Entering Line paid fills Price with that cost plus 30%. A price typed by hand stays until Line paid changes.
 * A bid line can take a quick pick. Paid is the quick pick's cost.
 * The amount typed on a line with no quick pick is also Paid.
 * Markup % on the bid is the price the customer pays: cost plus that percent.
 * A part added from inventory stays on the shelf. Its cost and part number go on the bid.
 * A jump from inventory opens that bid on every line added in this visit.
 * A jump from inventory onto a job opens that ticket on every line added in this visit.
 * Each bid line can be removed. Removing the last one leaves a blank line.
 * Quoted amount starts as the sum of each line plus estimated hours times the
 * company hourly rate. A typed amount replaces that sum. Estimated hours and
 * the rate stay editable on the bid.
 * The money panel shows lines, labor, travel, tax, amount due, quoted, cost so far, received, and balance.
 * A partial receipt is a deposit. The job stays open until the balance is received.
 * While the job is scheduled, accounting counts part prices only. A payment counts the full bill.
 * Tax is a percent on taxable lines, hours, and travel.
 * Billable hours can be typed on the job, or come from the time log.
 * A wrong time-log row can be removed so the hours can be entered again.
 * The same panel is at the top of the job page and scrolls with the form.
 * A sticky bar names the job. Save, Back, Cancel, and Discard sit at the bottom of the form on a phone and a PC.
 * The customer page stays the list. New job and Edit open that one ticket.
 * Unsaved lines stay in this browser tab until Save, Discard, or sign-out.
 * Opening another job asks first when this one still has unsaved lines.
 * On a phone each money figure uses the full width so Amount due is not cut off.
 * A line marked off stays out of the tax. Hours and travel stay in.
 * Archive a bid to take it off the inventory jump list. Archive a paid job
 * to take it off the working job list. Restore puts either one back.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { JOB_LABOR_WORK_TYPES, LABOR_WORK_TYPES } from '../constants/laborWorkTypes';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import API_BASE_URL from '../config/api';
import { PROJECT_WORK_TYPES, DEFAULT_PROJECT_WORK_TYPE } from '../constants/projectWorkTypes';
import { forwardChoices } from '../../server/lib/jobStatus.js';
import {
  bidFieldTones,
  bidLineTones,
  fieldToneClass,
  hoursWorkflowMessage,
  lineCardTone,
  lineFieldTone,
  serviceJobFieldTones,
  siteForNewJob,
  siteKey,
  siteLabel,
} from '../../server/lib/jobFields.js';
import {
  BID_STATUSES,
  DEFAULT_BID_STATUS,
  DEFAULT_SERVICE_JOB_STATUS,
  SERVICE_JOB_STATUSES,
  activeRecords,
  archivedRecords,
  bidLaborAmount,
  canArchiveJob,
  computeServiceJobTotals,
  customerJobMoney,
  customerReceipt,
  jobBooksNote,
  jobDraftFromBid,
  materialCostOnJob,
  normalizeServiceJobNotes,
  planRollup,
  serviceJobMatchesStatus,
  suggestedQuotedAmount,
} from '../constants/customerWork';
import { formatJobLabel } from '../constants/jobIdentity';
import { purchaseOrderDraftFromJob } from '../utils/purchaseOrders';
import {
  clearJobDraft,
  jobDraftKey,
  jobPagePath,
  loadJobDraft,
  readJobDrafts,
  saveJobDraft,
} from '../utils/jobDraft';
import { applyQuickPick, applyQuickPickToBid, compareQuickPicks, inventoryAddForPick, moveQuickPick, normalizeQuickPick, orderQuickPicks, quickPickAvailability, quickPickLabel, quickPickStock, quickPickUsage } from '../utils/quickPicks';
import { priceFromCostAndMarkup, priceFromPaid } from '../utils/linePrice';
import QuickPickList, { QuickPickName } from './QuickPickList';
import {
  bidLineAmount,
  bidLinesTotal,
  buildCustomerBidDocument,
  openBidDocument,
  quotedAmountForBid,
} from '../utils/bidDocument';
import { sectionIsOpen, sectionToggleKey } from '../constants/sectionToggles';
import { lineIdsFromSearch } from '../utils/bidLineJump';
import { AlignedFormGrid, AlignedFormField } from './common/AlignedFormGrid';
import SectionToggle from './SectionToggle';
import FormStatus from './FormStatus';

const money = (value) =>
  `$${(Number(value) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const signedMoney = (value) => {
  const amount = Number(value) || 0;
  if (amount < 0) return `-${money(Math.abs(amount))}`;
  return money(amount);
};

function lineHasData(line) {
  return [line?.description, line?.sku, line?.quantity, line?.price, line?.paid]
    .some((value) => String(value ?? '').trim() !== '');
}

function editableLineIndexes(lines) {
  const open = new Set();
  (Array.isArray(lines) ? lines : []).forEach((line, index) => {
    if (!lineHasData(line)) open.add(index);
  });
  return open;
}

function lineTitle(line) {
  const description = String(line?.description || '').trim();
  if (description) return description;
  const sku = String(line?.sku || '').trim();
  if (sku) return sku;
  return 'Line';
}

function lineSummary(line) {
  const parts = [];
  const sku = String(line?.sku || '').trim();
  const description = String(line?.description || '').trim();
  if (sku && sku !== description) parts.push(sku);
  if (String(line?.quantity ?? '').trim() !== '') parts.push(`Qty ${line.quantity}`);
  if (String(line?.price ?? '').trim() !== '') parts.push(money(line.price));
  if (String(line?.paid ?? '').trim() !== '') parts.push(`paid ${money(line.paid)}`);
  return parts.join(' · ');
}

const toDateInput = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toISOString().slice(0, 10);
};

const emptyLine = () => ({
  description: '',
  sku: '',
  lineId: '',
  quantity: '',
  price: '',
  paid: '',
  taxable: true,
  inventoryDisposition: '',
  supplierId: '',
  inventoryItemId: '',
});
const emptyBidLine = () => ({ description: '', sku: '', lineId: '', quantity: '', paid: '', estimate: '' });

function emptyJob(customer) {
  const site = siteForNewJob(customer, customer?.serviceJobs || []);
  return {
    name: '',
    siteName: site.siteName,
    siteAddress: site.siteAddress,
    siteCity: site.siteCity,
    workType: DEFAULT_PROJECT_WORK_TYPE,
    status: DEFAULT_SERVICE_JOB_STATUS,
    scheduledDate: '',
    completedDate: '',
    hoursWorked: '',
    hourlyRate: '',
    travelPay: '',
    paidAmount: '',
    paidDate: '',
    taxRate: '',
    bidId: '',
    chargeLines: [emptyLine()],
  };
}

function formLine(line, price) {
  const disposition = line.inventoryDisposition === 'stock' || line.inventoryDisposition === 'used' || line.inventoryDisposition === 'draw'
    ? line.inventoryDisposition
    : (line.inventoryItemId ? 'used' : '');
  const supplierId = line.supplierId?._id || line.supplierId || '';
  const inventoryItemId = line.inventoryItemId?._id || line.inventoryItemId || '';
  return {
    description: line.description || '',
    sku: line.sku || '',
    lineId: line._id ? String(line._id) : (line.lineId ? String(line.lineId) : ''),
    quantity: line.quantity ?? '',
    price: price ?? '',
    paid: line.paid ?? '',
    taxable: line.taxable !== false,
    inventoryDisposition: disposition,
    supplierId: supplierId ? String(supplierId) : '',
    inventoryItemId: inventoryItemId ? String(inventoryItemId) : '',
  };
}

function linesFromJob(job) {
  const charges = (Array.isArray(job.chargeLines) ? job.chargeLines : [])
    .map((line) => formLine(line, line.price ?? ''));
  const legacy = (Array.isArray(job.parts) ? job.parts : [])
    .map((line) => formLine(line, line.sold ?? ''));
  const lines = [...charges, ...legacy];
  return lines.length ? lines : [emptyLine()];
}

function editorForPage(customer, jobPage) {
  const jobId = jobPage?.jobId || 'new';
  const record = jobId === 'new'
    ? null
    : (customer.serviceJobs || []).find((job) => String(job._id) === String(jobId)) || null;
  const serverForm = record ? jobFromRecord(record) : emptyJob(customer);
  const draft = loadJobDraft(customer._id, jobId);
  const form = draft?.form || serverForm;
  return {
    form,
    openLines: draft?.openLines
      ? new Set(draft.openLines)
      : editableLineIndexes(form.chargeLines),
    editingJobId: jobId === 'new' ? null : (record?._id || jobId),
    baseline: JSON.stringify(serverForm),
  };
}

function jobFromRecord(job) {
  return {
    name: job.name || '',
    siteName: job.siteName || '',
    siteAddress: job.siteAddress || '',
    siteCity: job.siteCity || '',
    workType: job.workType || DEFAULT_PROJECT_WORK_TYPE,
    status: job.status || DEFAULT_SERVICE_JOB_STATUS,
    scheduledDate: toDateInput(job.scheduledDate),
    completedDate: toDateInput(job.completedDate),
    hoursWorked: job.hoursWorked ?? '',
    hourlyRate: job.hourlyRate ?? '',
    travelPay: job.travelPay ?? '',
    paidAmount: job.paidAmount ?? '',
    paidDate: toDateInput(job.paidDate),
    taxRate: job.taxRate ?? '',
    bidId: job.bidId || '',
    chargeLines: linesFromJob(job),
  };
}

const emptyBid = () => ({
  name: '',
  description: '',
  status: DEFAULT_BID_STATUS,
  quotedAmount: 0,
  quotedEdited: false,
  estimatedHours: '',
  hourlyRate: '',
  markupPercent: 30,
  notes: '',
  lines: [emptyBidLine()],
});

function priceBidLine(line, markupPercent) {
  const price = priceFromCostAndMarkup(line?.paid, markupPercent);
  if (price == null) return line;
  return { ...line, estimate: price };
}

function bidSuggestedQuote(form) {
  return suggestedQuotedAmount({
    lines: form.lines,
    estimatedHours: form.estimatedHours,
    hourlyRate: form.hourlyRate,
  });
}

function bidFormWithQuote(prev, patch) {
  const next = { ...prev, ...patch };
  if (prev.quotedEdited || patch.quotedEdited) return next;
  return { ...next, quotedAmount: bidSuggestedQuote(next) };
}

function bidFormWithLines(prev, lines) {
  return bidFormWithQuote(prev, { lines });
}

function bidFromRecord(bid) {
  const lines = Array.isArray(bid.lines) && bid.lines.length > 0
    ? bid.lines.map((line) => priceBidLine({
      description: line.description || '',
      sku: line.sku || '',
      lineId: line._id ? String(line._id) : '',
      quantity: line.quantity ?? '',
      paid: line.paid ?? '',
      estimate: line.estimate ?? '',
    }, bid.markupPercent == null || bid.markupPercent === '' ? 30 : bid.markupPercent))
    : [emptyBidLine()];
  const estimatedHours = bid.estimatedHours == null || bid.estimatedHours === ''
    ? ''
    : bid.estimatedHours;
  // A stored zero means the company default should fill when the editor opens.
  const hourlyRate = Number(bid.hourlyRate) > 0 ? bid.hourlyRate : '';
  const suggested = suggestedQuotedAmount({ lines, estimatedHours, hourlyRate });
  const stored = bid.quotedAmount ?? '';
  return {
    name: bid.name || '',
    description: bid.description || '',
    status: bid.status || DEFAULT_BID_STATUS,
    estimatedHours,
    hourlyRate,
    markupPercent: bid.markupPercent == null || bid.markupPercent === '' ? 30 : bid.markupPercent,
    quotedAmount: stored === '' ? suggested : stored,
    quotedEdited: stored !== '' && Number(stored) !== suggested,
    notes: bid.notes || '',
    lines,
  };
}

const fieldClass = 'field';
const compactFieldClass = 'w-full p-2 border border-slate-300 rounded bg-white text-slate-900';

function withFieldTone(tone) {
  const toneClass = fieldToneClass(tone);
  return toneClass ? `${fieldClass} ${toneClass}` : fieldClass;
}

function cuedCompact(tone) {
  const toneClass = fieldToneClass(tone);
  if (!toneClass) return compactFieldClass;
  return `w-full p-2 border rounded text-slate-900 ${toneClass}`;
}

function JobField({ label, htmlFor, className = '', children }) {
  return (
    <div className={className}>
      <label className="field-label" htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  );
}

function storedAmount(value, fallback) {
  if (value == null || value === '') return fallback;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : fallback;
}

function jobMoneyFromRecord(job) {
  const computed = computeServiceJobTotals(job);
  const paidRaw = job?.paidAmount;
  const hasPaid = !(paidRaw === '' || paidRaw == null);
  const amountDue = storedAmount(job?.amountDue, computed.amountDue);
  const paid = hasPaid ? (Number(paidRaw) || 0) : null;
  return {
    linesTotal: storedAmount(job?.linesTotal, computed.linesTotal),
    laborPay: storedAmount(job?.laborPay, computed.laborPay),
    travelPay: storedAmount(job?.travelPay, computed.travelPay),
    tax: storedAmount(job?.tax, computed.tax),
    amountDue,
    paid,
    balance: amountDue - (paid || 0),
  };
}

function MoneyFigure({ label, value, testId, emphasis = false }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p data-testid={testId} className={`break-words ${emphasis ? 'text-xl font-bold text-slate-900' : 'text-lg font-semibold text-slate-900'}`}>{value}</p>
    </div>
  );
}

function JobMoneyPanel({
  totals,
  paid,
  balance,
  quoted = null,
  cost = null,
  booksNote = '',
  receiptKind = 'none',
  taxRate = '',
  paidAmount = '',
  paidDate = '',
  editing = false,
  onTaxRate,
  onPaid,
  onPaidDate,
  receivedTone = 'neutral',
  paidDateTone = 'neutral',
  taxRateTone = 'neutral',
}) {
  return (
    <section
      aria-label="Job money"
      className="min-w-0 max-w-full rounded-2xl border border-emerald-200 bg-emerald-50 p-4"
    >
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <MoneyFigure label="Lines" value={money(totals.linesTotal)} />
        <MoneyFigure label="Labor" value={money(totals.laborPay)} />
        <MoneyFigure label="Travel" value={money(totals.travelPay)} />
        <MoneyFigure label="Tax" value={money(totals.tax)} testId={editing ? 'job-tax' : undefined} />
        <MoneyFigure label="Amount due" value={money(totals.amountDue)} emphasis />
      </div>
      {editing ? (
        <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
          <JobField label="Tax rate (%)" htmlFor="job-tax-rate">
            <input id="job-tax-rate" type="number" min="0" step="0.01" value={taxRate} onChange={(event) => onTaxRate(event.target.value)} className={`${withFieldTone(taxRateTone)} min-w-0 max-w-full`} />
            <p className="mt-1 text-xs text-slate-600">Taxable parts, labor, and travel. A 2.75% Tennessee city is 9.75%.</p>
          </JobField>
          <JobField label="Received" htmlFor="job-paid">
            <input id="job-paid" type="number" min="0" step="0.01" value={paidAmount} onChange={(event) => onPaid(event.target.value)} className={`${withFieldTone(receivedTone)} min-w-0 max-w-full`} />
          </JobField>
          <JobField label="Paid date" htmlFor="job-paid-date">
            <input id="job-paid-date" type="date" value={paidDate} onChange={(event) => onPaidDate(event.target.value)} className={`${withFieldTone(paidDateTone)} min-w-0 max-w-full`} />
          </JobField>
        </div>
      ) : null}
      <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
        {quoted == null ? null : <MoneyFigure label="Quoted" value={money(quoted)} />}
        {cost == null ? null : <MoneyFigure label="Cost so far" value={money(cost)} />}
        {editing ? null : <MoneyFigure label="Paid" value={paid == null ? '—' : money(paid)} />}
        <MoneyFigure label="Balance" value={signedMoney(balance)} emphasis />
      </div>
      {receiptKind === 'deposit' ? (
        <p className="mt-3 text-sm text-slate-700">Deposit received. This job is not paid in full.</p>
      ) : null}
      {booksNote ? <p className="mt-2 text-sm text-slate-700">{booksNote}</p> : null}
    </section>
  );
}

function JobSection({ title, children }) {
  return (
    <section className="border-t border-slate-200 pt-6 first:border-t-0 first:pt-0">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{title}</h4>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

export default function CustomerWork({ customer, onSaved, jobPage = null, initialSaveNotice = '' }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const jumpBidId = searchParams.get('bid') || '';
  const jumpLineKey = searchParams.get('line') || '';
  const jumpLineIds = useMemo(() => lineIdsFromSearch(jumpLineKey), [jumpLineKey]);
  const jumpBid = (customer?.bids || []).find((bid) => String(bid._id) === jumpBidId) || null;
  const editorSeed = useRef(undefined);
  if (editorSeed.current === undefined) {
    editorSeed.current = jobPage ? editorForPage(customer, jobPage) : null;
  }
  const seeded = editorSeed.current;
  const auth = { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } };
  const jobs = customer.serviceJobs || [];
  const bids = customer.bids || [];
  const openJobs = useMemo(() => activeRecords(jobs), [jobs]);
  const openBids = useMemo(() => activeRecords(bids), [bids]);
  const storedJobs = useMemo(() => archivedRecords(jobs), [jobs]);
  const storedBids = useMemo(() => archivedRecords(bids), [bids]);

  const [statusFilter, setStatusFilter] = useState('');
  const [jobFormOpen, setJobFormOpen] = useState(() => Boolean(jobPage));
  const [jobForm, setJobForm] = useState(() => seeded?.form || emptyJob(customer));
  const [openLines, setOpenLines] = useState(() => seeded?.openLines || editableLineIndexes(emptyJob(customer).chargeLines));
  const [editingJobId, setEditingJobId] = useState(() => seeded?.editingJobId ?? null);
  const baselineRef = useRef(seeded?.baseline || '');
  const ignoreDraftWrites = useRef(false);
  const [jobError, setJobError] = useState('');
  const [jobNotice, setJobNotice] = useState(initialSaveNotice);
  const [bidNotice, setBidNotice] = useState('');
  const [noteNotice, setNoteNotice] = useState('');
  const [noteDrafts, setNoteDrafts] = useState({});
  const [editingNote, setEditingNote] = useState(null);
  const [noteError, setNoteError] = useState('');
  const [poJobId, setPoJobId] = useState(null);
  const poCreateLock = useRef(false);
  const [poSuppliers, setPoSuppliers] = useState([]);
  const [poSupplier, setPoSupplier] = useState('');
  const [poError, setPoError] = useState('');
  const [poResult, setPoResult] = useState(null);
  const [quickPicks, setQuickPicks] = useState([]);
  const [quickPickMessage, setQuickPickMessage] = useState('');
  const [quickPickLineNotice, setQuickPickLineNotice] = useState(null);
  const [lineSuppliers, setLineSuppliers] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [jobTime, setJobTime] = useState([]);
  const [timeForm, setTimeForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    hours: '',
    workType: 'install',
  });
  const [timeError, setTimeError] = useState('');

  const [bidsOpen, setBidsOpen] = useState(() => (
    Boolean(jumpBidId) || sectionIsOpen(sectionToggleKey(pathname, 'Bids'))
  ));
  const [bidEditor, setBidEditor] = useState(() => (
    jumpBid ? jumpBid._id : (sectionIsOpen(sectionToggleKey(pathname, 'New bid')) ? 'new' : null)
  ));
  const [bidForm, setBidForm] = useState(() => (jumpBid ? bidFromRecord(jumpBid) : emptyBid()));
  const [bidError, setBidError] = useState('');
  const [monitoringByBid, setMonitoringByBid] = useState({});
  const jumpedFocus = useRef('');
  const jumpedLineIds = useMemo(() => new Set(jumpLineIds), [jumpLineIds]);

  useEffect(() => {
    if (!jumpBidId || !jumpLineIds.length || String(bidEditor) !== String(jumpBidId)) return undefined;
    const key = `${jumpBidId}:${jumpLineIds.join(',')}`;
    if (jumpedFocus.current === key) return undefined;
    const index = bidForm.lines.findIndex((line) => jumpedLineIds.has(String(line.lineId || '')));
    if (index < 0) return undefined;
    const lineId = bidForm.lines[index].lineId;
    const row = lineId ? document.getElementById(`bid-line-${lineId}`) : null;
    if (typeof row?.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
    document.getElementById(`bid-line-qty-${index}`)?.focus();
    jumpedFocus.current = key;
    return undefined;
  }, [jumpBidId, jumpLineIds, jumpedLineIds, bidEditor, bidForm.lines]);

  useEffect(() => {
    if (!jobPage || !jumpLineIds.length) return undefined;
    const indexes = jobForm.chargeLines
      .map((line, index) => (jumpedLineIds.has(String(line.lineId || '')) ? index : -1))
      .filter((index) => index >= 0);
    if (!indexes.length) return undefined;
    const needsOpen = indexes.some((index) => !openLines.has(index));
    if (needsOpen) {
      setOpenLines((prev) => {
        const next = new Set(prev);
        indexes.forEach((index) => next.add(index));
        return next;
      });
      return undefined;
    }
    const key = `job:${jobPage.jobId}:${jumpLineIds.join(',')}`;
    if (jumpedFocus.current === key) return undefined;
    const index = indexes[0];
    const lineId = jobForm.chargeLines[index].lineId;
    const row = lineId ? document.getElementById(`job-line-${lineId}`) : null;
    if (typeof row?.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
    document.getElementById(`charge-qty-${index}`)?.focus();
    jumpedFocus.current = key;
    return undefined;
  }, [jobPage, jumpLineIds, jumpedLineIds, jobForm.chargeLines, openLines]);

  useEffect(() => {
    if (!editingJobId || !customer?._id) return undefined;
    let cancelled = false;
    axios.get(
      `${API_BASE_URL}/api/labor-entries?customerId=${customer._id}&projectId=${editingJobId}`,
      auth,
    ).then((res) => {
      if (!cancelled) setJobTime(Array.isArray(res.data) ? res.data : []);
    }).catch(() => {
      if (!cancelled) setJobTime([]);
    });
    return () => { cancelled = true; };
  }, [editingJobId, customer?._id]);

  useEffect(() => {
    if (editingJobId || jobForm.hourlyRate !== '') return undefined;
    let cancelled = false;
    axios.get(`${API_BASE_URL}/api/settings/company-labor`, auth).then((res) => {
      if (cancelled || res.data?.customerLaborRate == null) return;
      setJobForm((prev) => {
        if (prev.hourlyRate !== '') return prev;
        const next = { ...prev, hourlyRate: res.data.customerLaborRate };
        if (baselineRef.current === JSON.stringify(prev)) baselineRef.current = JSON.stringify(next);
        return next;
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [editingJobId, customer?._id]);

  useEffect(() => {
    if (!bidEditor) return undefined;
    let cancelled = false;
    axios.get(`${API_BASE_URL}/api/settings/company-labor`, auth).then((res) => {
      if (cancelled || res.data?.customerLaborRate == null) return;
      setBidForm((prev) => {
        if (prev.hourlyRate !== '' && prev.hourlyRate != null) return prev;
        return bidFormWithQuote(prev, { hourlyRate: res.data.customerLaborRate });
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [bidEditor, customer?._id]);

  const reloadJobTime = async () => {
    if (!editingJobId) return;
    const res = await axios.get(
      `${API_BASE_URL}/api/labor-entries?customerId=${customer._id}&projectId=${editingJobId}`,
      auth,
    );
    setJobTime(Array.isArray(res.data) ? res.data : []);
  };

  const saveJobTime = async () => {
    if (!editingJobId) return;
    const hours = Number(timeForm.hours);
    if (!timeForm.date || !Number.isFinite(hours) || hours <= 0) {
      setTimeError('Enter a date and hours, then choose Add hours. Saved hours stay in the list above.');
      return;
    }
    setTimeError('');
    try {
      await axios.post(`${API_BASE_URL}/api/labor-entries`, {
        date: timeForm.date,
        hours: Number(timeForm.hours),
        workType: timeForm.workType,
        customerId: customer._id,
        projectId: editingJobId,
      }, auth);
      setTimeForm((prev) => ({ ...prev, hours: '' }));
      await reloadJobTime();
      await onSaved();
    } catch (err) {
      setTimeError(err.response?.data?.msg || 'Failed to save hours');
    }
  };

  const removeJobTime = async (entry) => {
    if (!entry?._id) return;
    if (!window.confirm('Remove these hours from the time log?')) return;
    setTimeError('');
    try {
      await axios.delete(`${API_BASE_URL}/api/labor-entries/${entry._id}`, auth);
      await reloadJobTime();
      await onSaved();
    } catch (err) {
      setTimeError(err.response?.data?.msg || 'Failed to remove hours');
    }
  };

  const visibleJobs = useMemo(
    () => openJobs.filter((job) => serviceJobMatchesStatus(job, statusFilter)),
    [openJobs, statusFilter]
  );
  const planSummaries = useMemo(
    () => (customer.plans || []).map((plan) => ({
      plan,
      rollup: planRollup(plan._id, { jobs, bids }),
    })).filter((row) => row.rollup.jobCount > 0 || row.rollup.bidCount > 0),
    [customer.plans, jobs, bids]
  );

  const quickPicksOpen = Boolean(jobPage) || jobFormOpen || Boolean(bidEditor);
  const pageRecord = jobPage
    ? (jobs.find((job) => String(job._id) === String(jobPage.jobId)) || null)
    : null;
  const pageLabel = !jobPage
    ? ''
    : jobPage.jobId === 'new'
      ? (String(jobForm.name || '').trim() || 'New job')
      : formatJobLabel({ jobNumber: pageRecord?.jobNumber, name: jobForm.name || pageRecord?.name });
  useEffect(() => {
    if (!quickPicksOpen) return undefined;
    let cancelled = false;
    axios.get(`${API_BASE_URL}/api/quick-picks`, auth)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.data) ? res.data : (res.data?.quickPicks || []);
        setQuickPicks(Array.isArray(list) ? orderQuickPicks(list) : []);
      })
      .catch(() => {
        if (!cancelled) setQuickPicks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [quickPicksOpen]);

  useEffect(() => {
    if (!jobFormOpen) return undefined;
    let cancelled = false;
    axios.get(`${API_BASE_URL}/api/suppliers`, auth)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.data) ? res.data : (res.data?.suppliers || []);
        setLineSuppliers(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setLineSuppliers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [jobFormOpen]);

  useEffect(() => {
    if (!jobFormOpen) return undefined;
    let cancelled = false;
    axios.get(`${API_BASE_URL}/api/inventory`, auth)
      .then((res) => {
        if (!cancelled) setInventoryItems(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => {
        if (!cancelled) setInventoryItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [jobFormOpen]);

  useEffect(() => {
    if (!jobPage) return undefined;
    if (ignoreDraftWrites.current) {
      clearJobDraft(customer._id, jobPage.jobId);
      return undefined;
    }
    const dirty = JSON.stringify(jobForm) !== baselineRef.current;
    saveJobDraft({
      customerId: customer._id,
      jobId: jobPage.jobId,
      label: pageLabel,
      form: jobForm,
      openLines: [...openLines],
      dirty,
    });
    return undefined;
  }, [jobPage, jobForm, openLines, customer, pageLabel]);

  const liveTotals = useMemo(() => computeServiceJobTotals(jobForm), [jobForm]);
  const fieldTones = useMemo(
    () => serviceJobFieldTones(jobForm, { timeEntryCount: jobTime.length }),
    [jobForm, jobTime.length],
  );
  const knownSitesForCustomer = useMemo(
    () => siteForNewJob(customer, jobs).sites,
    [customer, jobs],
  );
  const unsavedDrafts = jobPage
    ? []
    : readJobDrafts().filter((draft) => String(draft.customerId) === String(customer._id));
  const livePaid = jobForm.paidAmount === '' || jobForm.paidAmount == null ? null : (Number(jobForm.paidAmount) || 0);
  const liveBalance = Math.round((liveTotals.amountDue - (livePaid || 0)) * 100) / 100;
  const formBid = (bids || []).find((bid) => jobForm.bidId && String(bid._id) === String(jobForm.bidId));
  const formMoneyJob = { ...jobForm, amountDue: liveTotals.amountDue };
  const customerMoney = useMemo(() => customerJobMoney(jobs), [jobs]);

  const reservedForPick = (pick, lines) => (Array.isArray(lines) ? lines : []).reduce((sum, line) => {
    if (line.inventoryDisposition !== 'draw') return sum;
    const lineSku = String(line.sku || '').trim().toLowerCase();
    const pickSku = String(pick?.sku || '').trim().toLowerCase();
    const same = lineSku || pickSku
      ? lineSku === pickSku
      : String(line.description || '').trim().toLowerCase() === String(pick?.description || '').trim().toLowerCase();
    return same ? sum + (Number(line.quantity) || 0) : sum;
  }, 0);

  const addQuickPickToBid = (id) => {
    const pick = quickPicks.find((item) => item._id === id);
    if (!pick) return;
    setBidForm((prev) => {
      if (quickPickUsage(pick, prev.lines, { place: 'bid' }).used) return prev;
      return bidFormWithLines(prev, applyQuickPickToBid(prev.lines, pick, prev.markupPercent));
    });
  };

  const addQuickPick = (id) => {
    const pick = quickPicks.find((item) => item._id === id);
    if (!pick) return;
    setJobForm((prev) => {
      if (quickPickUsage(pick, prev.chargeLines).used) return prev;
      const availability = quickPickAvailability(pick, inventoryItems, reservedForPick(pick, prev.chargeLines));
      const draw = availability.status === 'in' && availability.available > 0;
      const chargeLines = applyQuickPick(prev.chargeLines, pick).map((line) => ({
        inventoryDisposition: '',
        supplierId: '',
        inventoryItemId: '',
        ...line,
      }));
      const index = chargeLines.length - 1;
      if (draw) {
        chargeLines[index] = {
          ...chargeLines[index],
          inventoryDisposition: 'draw',
          inventoryItemId: availability.item?._id || '',
        };
      }
      return { ...prev, chargeLines };
    });
    setQuickPickMessage('');
  };

  const addPickToInventory = async (pick) => {
    const action = inventoryAddForPick(pick, inventoryItems);
    if (!action) return;
    setQuickPickMessage('');
    try {
      const url = action.kind === 'stock'
        ? `${API_BASE_URL}/api/inventory/${action.itemId}/stock`
        : `${API_BASE_URL}/api/inventory`;
      await axios.post(url, action.body, auth);
      const res = await axios.get(`${API_BASE_URL}/api/inventory`, auth);
      setInventoryItems(Array.isArray(res.data) ? res.data : []);
      setQuickPickMessage(`${pick.description || pick.sku} added to inventory`);
    } catch (err) {
      setQuickPickMessage(err.response?.data?.msg || 'Failed to add to inventory');
    }
  };

  const saveLineToQuickPick = async (line, index) => {
    const checked = normalizeQuickPick(line);
    if (!checked.ok) {
      setQuickPickLineNotice({ index, ok: false, text: checked.error });
      return;
    }
    setQuickPickMessage('');
    try {
      const res = await axios.post(`${API_BASE_URL}/api/quick-picks`, {
        description: line.description,
        sku: line.sku,
        price: line.price,
        paid: line.paid,
      }, auth);
      const saved = res.data;
      setQuickPicks((prev) => orderQuickPicks([...prev.filter((item) => item._id !== saved._id), saved]));
      setQuickPickLineNotice({ index, id: saved._id, ok: true, text: 'Saved to Quick Pick' });
    } catch (err) {
      setQuickPickLineNotice({
        index,
        ok: false,
        text: err.response?.data?.msg || 'Failed to save quick pick',
      });
    }
  };

  const reorderQuickPicks = async (fromId, toId, place) => {
    const previous = quickPicks;
    const next = moveQuickPick(previous, fromId, toId, place);
    if (next.every((pick, index) => String(pick._id) === String(previous[index]?._id))) return;
    setQuickPicks(next);
    try {
      await axios.put(`${API_BASE_URL}/api/quick-picks/order`, { ids: next.map((pick) => pick._id) }, auth);
    } catch (err) {
      setQuickPicks(previous);
      setQuickPickMessage(err.response?.data?.msg || 'Failed to save quick pick order');
    }
  };

  const removeQuickPick = async (pick) => {
    const name = String(pick.description || pick.sku || 'this part').trim();
    if (!window.confirm(`Remove ${name} from quick pick?`)) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/quick-picks/${pick._id}`, auth);
      setQuickPicks((prev) => prev.filter((item) => item._id !== pick._id));
      setQuickPickMessage('');
    } catch (err) {
      setQuickPickMessage(err.response?.data?.msg || 'Failed to remove quick pick');
    }
  };

  const toggleLine = (index) => {
    setOpenLines((open) => {
      const next = new Set(open);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const addChargeLine = () => {
    const index = jobForm.chargeLines.length;
    setJobForm((prev) => ({ ...prev, chargeLines: [...prev.chargeLines, emptyLine()] }));
    setOpenLines((open) => new Set(open).add(index));
  };

  const removeChargeLine = (index) => {
    const remaining = jobForm.chargeLines.filter((_, lineIndex) => lineIndex !== index);
    const nextLines = remaining.length ? remaining : [emptyLine()];
    setJobForm((prev) => ({ ...prev, chargeLines: nextLines }));
    if (!remaining.length) {
      setOpenLines(new Set([0]));
      return;
    }
    setOpenLines((open) => {
      const next = new Set();
      open.forEach((lineIndex) => {
        if (lineIndex === index) return;
        next.add(lineIndex > index ? lineIndex - 1 : lineIndex);
      });
      return next;
    });
  };

  const updateJob = (field, value) => {
    setJobNotice('');
    setJobForm((prev) => ({ ...prev, [field]: value }));
  };
  const updateCharge = (index, field, value) => {
    setJobNotice('');
    setJobForm((prev) => ({
      ...prev,
      chargeLines: prev.chargeLines.map((line, lineIndex) => {
        if (lineIndex !== index) return line;
        const next = { ...line, [field]: value };
        if (field === 'paid') {
          const price = priceFromPaid(value);
          if (price != null) next.price = price;
        }
        return next;
      }),
    }));
  };

  const resetJob = () => {
    const next = emptyJob(customer);
    setEditingJobId(null);
    setJobForm(next);
    setOpenLines(editableLineIndexes(next.chargeLines));
    setJobError('');
    setJobFormOpen(false);
  };

  const discardJob = () => {
    const dirty = Boolean(jobPage) && JSON.stringify(jobForm) !== baselineRef.current;
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    ignoreDraftWrites.current = true;
    if (jobPage) {
      clearJobDraft(customer._id, jobPage.jobId);
      navigate(`/customers/${customer._id}`);
      return;
    }
    resetJob();
  };

  const openJobPage = (jobId) => {
    const nextKey = jobDraftKey(customer._id, jobId);
    const blocking = readJobDrafts()
      .filter((draft) => jobDraftKey(draft.customerId, draft.jobId) !== nextKey)
      .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
    if (blocking.length) {
      const draft = blocking[0];
      const label = draft.label || 'Another job';
      const onThisCustomer = String(draft.customerId) === String(customer._id);
      const listed = jobs.some((job) => String(job._id) === String(draft.jobId));
      const where = !onThisCustomer
        ? `${label} is unsaved on another customer.`
        : !listed
          ? `${label} has unsaved changes and is not in the saved jobs.`
          : `${label} has unsaved changes.`;
      if (!window.confirm(`${where} Open this job anyway?`)) return;
    }
    navigate(jobPagePath(customer._id, jobId), { state: { customer } });
  };

  const saveJob = async (event) => {
    event.preventDefault();
    setJobError('');
    const payload = {
      ...jobForm,
      parts: [],
      paidAmount: jobForm.paidAmount === '' ? null : jobForm.paidAmount,
    };
    delete payload.notes;
    const missingSupplier = payload.chargeLines.some((line) => (
      (line.inventoryDisposition === 'stock' || line.inventoryDisposition === 'used')
      && !String(line.supplierId || '').trim()
      && !String(line.inventoryItemId || '').trim()
    ));
    if (missingSupplier) {
      setJobError('Choose a supplier');
      return;
    }
    try {
      const response = editingJobId
        ? await axios.put(
          `${API_BASE_URL}/api/customers/${customer._id}/service-jobs/${editingJobId}`,
          payload,
          auth
        )
        : await axios.post(`${API_BASE_URL}/api/customers/${customer._id}/service-jobs`, payload, auth);
      const notice = editingJobId ? 'Job saved' : 'Job added';
      if (jobPage) {
        clearJobDraft(customer._id, jobPage.jobId);
        baselineRef.current = JSON.stringify(jobForm);
        const savedCustomer = await onSaved();
        const createdId = response?.data?._id;
        if (!editingJobId && createdId) {
          navigate(jobPagePath(customer._id, createdId), {
            replace: true,
            state: { customer: savedCustomer || customer, saveNotice: notice },
          });
          return;
        }
        setJobNotice(notice);
        return;
      }
      setJobNotice(notice);
      resetJob();
      await onSaved();
    } catch (err) {
      setJobError(err.response?.data?.msg || 'Failed to save job');
    }
  };

  const addJobNote = async (job) => {
    const text = String(noteDrafts[job._id] || '').trim();
    if (!text) return;
    setNoteError('');
    try {
      await axios.post(
        `${API_BASE_URL}/api/customers/${customer._id}/service-jobs/${job._id}/notes`,
        { text },
        auth
      );
      setNoteDrafts((prev) => ({ ...prev, [job._id]: '' }));
      setNoteNotice({ jobId: job._id, message: 'Note saved' });
      await onSaved();
    } catch (err) {
      setNoteError(err.response?.data?.msg || 'Failed to add note');
    }
  };

  const saveJobNote = async (job, noteId) => {
    const text = String(editingNote?.text || '').trim();
    if (!text) return;
    setNoteError('');
    try {
      await axios.put(
        `${API_BASE_URL}/api/customers/${customer._id}/service-jobs/${job._id}/notes/${noteId}`,
        { text },
        auth
      );
      setEditingNote(null);
      setNoteNotice({ jobId: job._id, message: 'Note saved' });
      await onSaved();
    } catch (err) {
      setNoteError(err.response?.data?.msg || 'Failed to save note');
    }
  };

  const deleteJobNote = async (job, noteId) => {
    if (!window.confirm('Delete this note?')) return;
    setNoteError('');
    try {
      await axios.delete(
        `${API_BASE_URL}/api/customers/${customer._id}/service-jobs/${job._id}/notes/${noteId}`,
        auth
      );
      if (editingNote?.jobId === job._id && editingNote?.noteId === noteId) setEditingNote(null);
      await onSaved();
    } catch (err) {
      setNoteError(err.response?.data?.msg || 'Failed to delete note');
    }
  };

  const openPurchaseOrder = async (job) => {
    setPoJobId(job._id);
    setPoSupplier('');
    setPoError('');
    setPoResult(null);
    try {
      const res = await axios.get(`${API_BASE_URL}/api/suppliers`, auth);
      const list = Array.isArray(res.data) ? res.data : (res.data?.suppliers || []);
      setPoSuppliers(list);
    } catch (err) {
      setPoSuppliers([]);
      setPoError(err.response?.data?.msg || 'Failed to load suppliers');
    }
  };

  const createPurchaseOrder = async (job) => {
    if (poCreateLock.current) return;
    if (!poSupplier) {
      setPoError('Choose a supplier');
      return;
    }
    const draft = purchaseOrderDraftFromJob(job, {
      supplierId: poSupplier,
      jobLabel: formatJobLabel(job),
      customerName: customer.name,
    });
    if (!draft.items.length) {
      setPoError('Add a line with a quantity before creating a purchase order');
      return;
    }
    poCreateLock.current = true;
    setPoError('');
    try {
      const res = await axios.post(`${API_BASE_URL}/api/purchase-orders`, draft, auth);
      setPoResult({ jobId: job._id, poNumber: res.data?.poNumber || 'Purchase order' });
      setPoJobId(null);
    } catch (err) {
      setPoError(err.response?.data?.msg || 'Failed to create purchase order');
    } finally {
      poCreateLock.current = false;
    }
  };

  const deleteJob = async (job) => {
    const label = formatJobLabel(job);
    if (!window.confirm(`Delete ${label}?`)) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/customers/${customer._id}/service-jobs/${job._id}`, auth);
      if (editingJobId === job._id) resetJob();
      await onSaved();
    } catch (err) {
      setJobError(err.response?.data?.msg || 'Failed to delete job');
    }
  };

  const archiveJob = async (job) => {
    try {
      await axios.post(`${API_BASE_URL}/api/customers/${customer._id}/service-jobs/${job._id}/archive`, {}, auth);
      if (jobPage) {
        clearJobDraft(customer._id, jobPage.jobId);
        await onSaved();
        navigate(`/customers/${customer._id}`);
        return;
      }
      if (editingJobId === job._id) resetJob();
      await onSaved();
    } catch (err) {
      setJobError(err.response?.data?.msg || 'Failed to archive job');
    }
  };

  const restoreJob = async (job) => {
    try {
      await axios.post(`${API_BASE_URL}/api/customers/${customer._id}/service-jobs/${job._id}/restore`, {}, auth);
      await onSaved();
    } catch (err) {
      setJobError(err.response?.data?.msg || 'Failed to restore job');
    }
  };

  const openNewBid = () => {
    setBidEditor('new');
    setBidForm(emptyBid());
    setBidError('');
  };

  const editBid = (bid) => {
    setBidEditor(bid._id);
    setBidForm(bidFromRecord(bid));
    setBidError('');
  };

  const saveBid = async (event) => {
    event.preventDefault();
    setBidError('');
    const payload = { ...bidForm };
    delete payload.quotedEdited;
    try {
      if (bidEditor && bidEditor !== 'new') {
        await axios.put(`${API_BASE_URL}/api/customers/${customer._id}/bids/${bidEditor}`, payload, auth);
      } else {
        await axios.post(`${API_BASE_URL}/api/customers/${customer._id}/bids`, payload, auth);
      }
      setBidNotice(bidEditor && bidEditor !== 'new' ? 'Bid saved' : 'Bid added');
      setBidEditor(null);
      setBidForm(emptyBid());
      await onSaved();
    } catch (err) {
      setBidError(err.response?.data?.msg || 'Failed to save bid');
    }
  };

  const generateCustomerBid = async (bid) => {
    setBidError('');
    try {
      await openBidDocument(buildCustomerBidDocument({
        customer,
        bid,
        includeMonitoringAgreement: Boolean(monitoringByBid[bid._id]),
      }));
    } catch (err) {
      console.error('Error generating bid:', err);
      setBidError('Failed to generate bid');
    }
  };

  const importBidIntoJob = async (bid) => {
    setBidError('');
    try {
      await axios.post(
        `${API_BASE_URL}/api/customers/${customer._id}/service-jobs`,
        jobDraftFromBid(bid),
        auth
      );
      if (bid.status !== 'accepted') {
        const form = bidFromRecord(bid);
        await axios.put(
          `${API_BASE_URL}/api/customers/${customer._id}/bids/${bid._id}`,
          {
            ...form,
            status: 'accepted',
            quotedAmount: form.quotedAmount === '' ? null : form.quotedAmount,
          },
          auth
        );
      }
      await onSaved();
    } catch (err) {
      setBidError(err.response?.data?.msg || 'Failed to import bid');
    }
  };

  const deleteBid = async (bid) => {
    if (!window.confirm(`Delete ${bid.quoteNumber || bid.name}?`)) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/customers/${customer._id}/bids/${bid._id}`, auth);
      if (bidEditor === bid._id) setBidEditor(null);
      await onSaved();
    } catch (err) {
      setBidError(err.response?.data?.msg || 'Failed to delete bid');
    }
  };

  const archiveBid = async (bid) => {
    try {
      await axios.post(`${API_BASE_URL}/api/customers/${customer._id}/bids/${bid._id}/archive`, {}, auth);
      if (bidEditor === bid._id) setBidEditor(null);
      await onSaved();
    } catch (err) {
      setBidError(err.response?.data?.msg || 'Failed to archive bid');
    }
  };

  const restoreBid = async (bid) => {
    try {
      await axios.post(`${API_BASE_URL}/api/customers/${customer._id}/bids/${bid._id}/restore`, {}, auth);
      await onSaved();
    } catch (err) {
      setBidError(err.response?.data?.msg || 'Failed to restore bid');
    }
  };

  const updateBidLine = (index, field, value) => {
    setBidForm((prev) => bidFormWithLines(
      prev,
      prev.lines.map((line, lineIndex) => {
        if (lineIndex !== index) return line;
        return priceBidLine({ ...line, [field]: value }, prev.markupPercent);
      })
    ));
  };

  const removeBidLine = (index) => {
    setBidForm((prev) => {
      const lines = prev.lines.filter((_, lineIndex) => lineIndex !== index);
      return bidFormWithLines(prev, lines.length ? lines : [emptyBidLine()]);
    });
  };

  return (
    <div className="space-y-6">
      {jobPage ? (
        <header aria-label="Job" className="sticky top-16 z-30 border-b border-emerald-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Editing</p>
          <h1 className="text-lg font-semibold text-slate-900">{pageLabel}</h1>
        </header>
      ) : null}
      {jobPage ? null : (
      <>
      <p className="text-sm text-slate-600">
        Jobs are single tickets with line items. Bids are quotes and stay separate.
      </p>

      <section aria-label="Customer money" className="grid min-w-0 max-w-full grid-cols-1 gap-3 rounded-2xl border border-emerald-200 bg-white p-4 shadow-md sm:grid-cols-3">
        <MoneyFigure label="Owed" value={money(customerMoney.owed)} emphasis />
        <MoneyFigure label="Paid" value={money(customerMoney.paid)} />
        <MoneyFigure label="Balance" value={signedMoney(customerMoney.balance)} emphasis />
      </section>

      {unsavedDrafts.length > 0 ? (
        <div className="space-y-3" aria-label="Unsaved jobs">
          {unsavedDrafts.map((draft) => {
            const listed = jobs.some((job) => String(job._id) === String(draft.jobId));
            return (
              <article key={jobDraftKey(draft.customerId, draft.jobId)} data-testid={`unsaved-job-${draft.jobId}`} className="rounded-2xl border border-yellow-300 bg-yellow-100 p-4">
                <h3 className="font-semibold">Unsaved: {draft.label}</h3>
                <p className="text-sm text-yellow-950">
                  {listed
                    ? 'This saved job still has edits in this browser.'
                    : 'This job has not been saved, so it is not in the list below.'}
                </p>
                <Link to={jobPagePath(draft.customerId, draft.jobId)} className="font-semibold text-yellow-950 underline">
                  Open unsaved job
                </Link>
              </article>
            );
          })}
        </div>
      ) : null}

      <SectionToggle title="Jobs">
        {planSummaries.length > 0 ? (
          <div className="mb-4 space-y-2" role="region" aria-label="Plan totals">
            <h3 className="text-sm font-semibold text-slate-700">Plan totals</h3>
            {planSummaries.map(({ plan, rollup }) => (
              <p key={plan._id} data-testid={`plan-rollup-${plan._id}`}>
                {plan.name} · {rollup.jobCount} {rollup.jobCount === 1 ? 'job' : 'jobs'} · Due {money(rollup.amountDue)} · Paid {money(rollup.paid)} · Quoted {money(rollup.quoted)}
              </p>
            ))}
          </div>
        ) : null}
        <div className="flex justify-end mb-4">
          <AlignedFormField label="Job status" htmlFor="job-status-filter">
            <select
              id="job-status-filter"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="w-full sm:w-48 p-2 border border-slate-300 rounded bg-white text-slate-900"
            >
              <option value="">All</option>
              {SERVICE_JOB_STATUSES.map((status) => (
                <option key={status.value} value={status.value}>{status.label}</option>
              ))}
            </select>
          </AlignedFormField>
        </div>
        {visibleJobs.length === 0 ? (
          <p className="text-slate-600 mb-4">
            {openJobs.length === 0 ? 'No job tickets yet.' : 'No jobs match this status.'}
          </p>
        ) : (
          <div className="space-y-3 mb-6">
            {visibleJobs.map((job) => {
              const relatedBid = (bids || []).find((bid) => job.bidId && String(bid._id) === String(job.bidId));
              const bidLabel = relatedBid ? (relatedBid.quoteNumber || relatedBid.name) : '';
              const ticketMoney = jobMoneyFromRecord(job);
              return (
                <article key={job._id} data-testid={`job-ticket-${job._id}`} className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-md">
                  <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{formatJobLabel(job)}</h3>
                      <p className="text-sm text-slate-600 capitalize">{job.workType} · {job.status}</p>
                      {job.siteName ? <p className="text-sm">{job.siteName}</p> : null}
                      {relatedBid ? (
                        <p className="text-sm text-slate-600">Quoted {money(quotedAmountForBid(relatedBid))} · {bidLabel}</p>
                      ) : null}
                    </div>
                    <div className="md:text-right">
                      <div className="flex gap-2 md:justify-end mt-2">
                        {purchaseOrderDraftFromJob(job).items.length > 0 ? (
                          <button type="button" className="btn-row btn-row-secondary" onClick={() => openPurchaseOrder(job)}>Create PO</button>
                        ) : null}
                        <button type="button" className="btn-row btn-row-secondary" onClick={() => openJobPage(job._id)}>Edit</button>
                        {canArchiveJob(job) ? (
                          <button type="button" className="btn-row btn-row-secondary" onClick={() => archiveJob(job)}>Archive job</button>
                        ) : null}
                        <button type="button" className="btn-row btn-row-danger" onClick={() => deleteJob(job)}>Delete</button>
                      </div>
                    </div>
                  </div>
                  <div className="mt-4">
                    <JobMoneyPanel
                      totals={ticketMoney}
                      paid={ticketMoney.paid}
                      balance={ticketMoney.balance}
                      quoted={relatedBid ? quotedAmountForBid(relatedBid) : null}
                      cost={materialCostOnJob(job)}
                      booksNote={jobBooksNote(job)}
                      receiptKind={customerReceipt(job).kind}
                    />
                  </div>
                  {poJobId === job._id ? (
                    <div className="mt-3 border-t border-slate-200 pt-3">
                      <h4 className="font-medium mb-2">Purchase order</h4>
                      <p className="text-sm text-slate-600 mb-2">
                        {purchaseOrderDraftFromJob(job).items.length} lines. Cost is the supplier price. A blank cost stays zero until you set it on the order.
                      </p>
                      {poError ? <p role="alert" className="text-red-700 mb-2">{poError}</p> : null}
                      <div className="flex flex-wrap gap-2 items-end">
                        <label className="text-sm text-slate-700">
                          PO supplier
                          <select
                            aria-label="PO supplier"
                            value={poSupplier}
                            onChange={(event) => setPoSupplier(event.target.value)}
                            className={`${compactFieldClass} mt-1`}
                          >
                            <option value="">Choose a supplier</option>
                            {poSuppliers.map((supplier) => (
                              <option key={supplier._id} value={supplier._id}>{supplier.name}</option>
                            ))}
                          </select>
                        </label>
                        <button type="button" className="btn-primary" onClick={() => createPurchaseOrder(job)}>Create purchase order</button>
                        <button type="button" className="btn-secondary" onClick={() => setPoJobId(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : null}
                  {poResult?.jobId === job._id ? (
                    <p className="text-sm text-emerald-800 mt-2">
                      Draft{' '}
                      <Link to="/purchase-orders" className="underline font-medium">{poResult.poNumber}</Link>
                    </p>
                  ) : null}
                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <h4 className="font-medium mb-2">Notes</h4>
                    {noteNotice?.jobId === job._id ? <FormStatus message={noteNotice.message} tone="success" /> : null}
                    {noteError ? <p role="alert" className="text-red-700 mb-2">{noteError}</p> : null}
                    {normalizeServiceJobNotes(job.notes).length === 0 ? (
                      <p className="text-sm text-slate-600 mb-2">No notes yet.</p>
                    ) : (
                      <ul className="space-y-2 mb-3">
                        {normalizeServiceJobNotes(job.notes).map((note, index) => {
                          const noteId = String(note._id || index);
                          const editing = editingNote?.jobId === job._id && editingNote?.noteId === noteId;
                          return (
                            <li key={noteId} className="border-l-4 border-blue-400 pl-3 py-1">
                              {editing ? (
                                <div className="space-y-2">
                                  <textarea
                                    aria-label="Edit note text"
                                    rows={3}
                                    value={editingNote.text}
                                    onChange={(event) => setEditingNote((prev) => ({ ...prev, text: event.target.value }))}
                                    className={compactFieldClass}
                                  />
                                  <div className="flex flex-wrap gap-2">
                                    <button type="button" className="btn-row btn-row-primary" onClick={() => saveJobNote(job, noteId)}>Save note</button>
                                    <button type="button" className="btn-row btn-row-secondary" onClick={() => setEditingNote(null)}>Cancel</button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <p className="whitespace-pre-wrap">{note.text}</p>
                                  <div className="flex flex-wrap gap-2 mt-2">
                                    <button
                                      type="button"
                                      className="btn-row btn-row-secondary"
                                      onClick={() => setEditingNote({ jobId: job._id, noteId, text: note.text })}
                                    >
                                      Edit note
                                    </button>
                                    <button type="button" className="btn-row btn-row-danger" onClick={() => deleteJobNote(job, noteId)}>Delete note</button>
                                  </div>
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <div className="flex gap-2 flex-wrap items-end">
                      <textarea
                        aria-label={`Note for ${job.jobNumber || job.name}`}
                        rows={2}
                        placeholder="Add a note..."
                        value={noteDrafts[job._id] || ''}
                        onChange={(event) => setNoteDrafts((prev) => ({ ...prev, [job._id]: event.target.value }))}
                        className={`${compactFieldClass} flex-1 min-w-[200px]`}
                      />
                      <button type="button" className="btn-primary" onClick={() => addJobNote(job)}>Add note</button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <div className="flex justify-end">
          <button type="button" className="btn-secondary" onClick={() => openJobPage('new')}>New job</button>
        </div>
      </SectionToggle>
      </>
      )}

      {jobPage ? (
        <form id="job-ticket-form" aria-label="Job ticket" onSubmit={saveJob} className="card-surface space-y-6 p-4 text-slate-900 md:p-6">
          {editingJobId ? (
            <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
              {jobs.find((job) => job._id === editingJobId)?.jobNumber}
            </p>
          ) : null}
          {jobError ? <p role="alert" className="text-red-700">{jobError}</p> : null}
          <JobMoneyPanel
            editing
            totals={liveTotals}
            paid={livePaid}
            balance={liveBalance}
            quoted={formBid ? quotedAmountForBid(formBid) : null}
            cost={materialCostOnJob(formMoneyJob)}
            booksNote={jobBooksNote(formMoneyJob)}
            receiptKind={customerReceipt(formMoneyJob).kind}
            taxRate={jobForm.taxRate}
            paidAmount={jobForm.paidAmount}
            paidDate={jobForm.paidDate}
            onTaxRate={(value) => updateJob('taxRate', value)}
            taxRateTone={fieldTones.taxRate}
            onPaid={(value) => updateJob('paidAmount', value)}
            onPaidDate={(value) => updateJob('paidDate', value)}
            receivedTone={fieldTones.received}
            paidDateTone={fieldTones.paidDate}
          />
          <JobSection title="Job">
            <JobField label="Job name" htmlFor="job-name">
              <input id="job-name" value={jobForm.name} onChange={(event) => updateJob('name', event.target.value)} className={withFieldTone(fieldTones.name)} />
            </JobField>
            <div className="grid gap-3 md:grid-cols-2">
              <JobField label="Work type" htmlFor="job-work-type">
                <select id="job-work-type" value={jobForm.workType} onChange={(event) => updateJob('workType', event.target.value)} className={fieldClass}>
                  {PROJECT_WORK_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>{type.label}</option>
                  ))}
                </select>
              </JobField>
              <JobField label="Ticket status" htmlFor="job-status">
                <select id="job-status" value={jobForm.status} onChange={(event) => updateJob('status', event.target.value)} className={fieldClass}>
                  {forwardChoices(
                    SERVICE_JOB_STATUSES,
                    editingJobId ? (jobs.find((job) => String(job._id) === String(editingJobId))?.status || '') : '',
                  ).map((status) => (
                    <option key={status.value} value={status.value}>{status.label}</option>
                  ))}
                </select>
              </JobField>
            </div>
            <JobField label="Related bid" htmlFor="job-bid">
              <select id="job-bid" value={jobForm.bidId} onChange={(event) => updateJob('bidId', event.target.value)} className={fieldClass}>
                <option value="">No related bid</option>
                {bids.map((bid) => (
                  <option key={bid._id} value={bid._id}>{bid.quoteNumber ? `${bid.quoteNumber} · ${bid.name}` : bid.name}</option>
                ))}
              </select>
            </JobField>
          </JobSection>

          <JobSection title="Site">
            {!editingJobId && knownSitesForCustomer.length > 1 ? (
              <JobField label="Saved site" htmlFor="job-saved-site">
                <select
                  id="job-saved-site"
                  value={knownSitesForCustomer.some((site) => siteKey(site) === siteKey(jobForm)) ? siteKey(jobForm) : ''}
                  onChange={(event) => {
                    const site = knownSitesForCustomer.find((item) => siteKey(item) === event.target.value);
                    if (!site) return;
                    setJobNotice('');
                    setJobForm((prev) => ({
                      ...prev,
                      siteName: site.siteName,
                      siteAddress: site.siteAddress,
                      siteCity: site.siteCity,
                    }));
                  }}
                  className={fieldClass}
                >
                  <option value="">Choose a site</option>
                  {knownSitesForCustomer.map((site) => (
                    <option key={siteKey(site)} value={siteKey(site)}>{siteLabel(site)}</option>
                  ))}
                </select>
              </JobField>
            ) : null}
            <JobField label="Site name" htmlFor="job-site">
              <input id="job-site" value={jobForm.siteName} onChange={(event) => updateJob('siteName', event.target.value)} className={withFieldTone(fieldTones.siteName)} />
            </JobField>
            <div className="grid gap-3 md:grid-cols-2">
              <JobField label="Site address" htmlFor="job-address">
                <input id="job-address" value={jobForm.siteAddress} onChange={(event) => updateJob('siteAddress', event.target.value)} className={withFieldTone(fieldTones.siteAddress)} />
              </JobField>
              <JobField label="City" htmlFor="job-city">
                <input id="job-city" value={jobForm.siteCity} onChange={(event) => updateJob('siteCity', event.target.value)} className={withFieldTone(fieldTones.siteCity)} />
              </JobField>
            </div>
          </JobSection>

          <JobSection title="Schedule">
            <div className="grid gap-3 md:grid-cols-2">
              <JobField label="Scheduled date" htmlFor="job-scheduled">
                <input id="job-scheduled" type="date" value={jobForm.scheduledDate} onChange={(event) => updateJob('scheduledDate', event.target.value)} className={withFieldTone(fieldTones.scheduledDate)} />
              </JobField>
              <JobField label="Completed date" htmlFor="job-completed">
                <input id="job-completed" type="date" value={jobForm.completedDate} onChange={(event) => updateJob('completedDate', event.target.value)} className={withFieldTone(fieldTones.completedDate)} />
              </JobField>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <JobField label="Billable hours" htmlFor="job-hours">
                <input
                  id="job-hours"
                  type="number"
                  min="0"
                  step="0.25"
                  value={jobForm.hoursWorked === '' || jobForm.hoursWorked == null ? '' : jobForm.hoursWorked}
                  onChange={(event) => updateJob('hoursWorked', event.target.value)}
                  className={withFieldTone(fieldTones.time)}
                />
              </JobField>
              <JobField label="Customer labor rate" htmlFor="job-rate">
                <input id="job-rate" type="number" min="0" step="0.01" value={jobForm.hourlyRate} onChange={(event) => updateJob('hourlyRate', event.target.value)} className={withFieldTone(fieldTones.laborRate)} />
              </JobField>
              <JobField label="Travel" htmlFor="job-travel">
                <input id="job-travel" type="number" min="0" step="0.01" value={jobForm.travelPay} onChange={(event) => updateJob('travelPay', event.target.value)} className={withFieldTone(fieldTones.travel)} />
              </JobField>
            </div>
            <p className="text-sm text-slate-600">
              Billable hours can be typed here and saved with the job, or added in the time log below.
              A wrong log row can be removed. Warranty hours cost the company and are not billed.
              Travel stays a flat amount. Red is missing. Yellow is not completed. Green is filled in and done.
            </p>
            {editingJobId ? (
              <div className="space-y-3">
                <p className="text-sm font-medium text-slate-800">Time on this job</p>
                <p className="text-sm text-slate-600">Add hours saves the next entry. Leave Date and Hours empty when you save the job.</p>
                <p data-testid="job-time-status" className={`rounded px-2 py-1 text-sm ${fieldToneClass(fieldTones.time)}`}>
                  {fieldTones.time === 'done' ? 'Hours are logged.' : hoursWorkflowMessage(fieldTones.time)}
                </p>
                {jobTime.length === 0 ? null : (
                  <ul className="space-y-2 text-sm text-slate-800">
                    {jobTime.map((entry) => (
                      <li key={entry._id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {entry.hours} hrs · {LABOR_WORK_TYPES.find((type) => type.value === entry.workType)?.label || entry.workType}
                          {entry.userId?.username ? ` · ${entry.userId.username}` : ''}
                          {entry.hourlyCost == null ? '' : ` · $${Number(entry.hourlyCost).toFixed(2)}/hr`}
                        </span>
                        <button
                          type="button"
                          className="btn-row btn-row-danger text-sm"
                          onClick={() => removeJobTime(entry)}
                        >
                          Remove hours
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="grid gap-3 md:grid-cols-4">
                  <JobField label="Date" htmlFor="job-time-date">
                    <input id="job-time-date" type="date" value={timeForm.date} onChange={(event) => setTimeForm({ ...timeForm, date: event.target.value })} className={fieldClass} />
                  </JobField>
                  <JobField label="Hours" htmlFor="job-time-hours">
                    <input id="job-time-hours" type="number" min="0.25" step="0.25" value={timeForm.hours} onChange={(event) => setTimeForm({ ...timeForm, hours: event.target.value })} className={fieldClass} />
                  </JobField>
                  <JobField label="Work type" htmlFor="job-time-type">
                    <select id="job-time-type" value={timeForm.workType} onChange={(event) => setTimeForm({ ...timeForm, workType: event.target.value })} className={fieldClass}>
                      {JOB_LABOR_WORK_TYPES.map((value) => (
                        <option key={value} value={value}>{LABOR_WORK_TYPES.find((type) => type.value === value)?.label || value}</option>
                      ))}
                    </select>
                  </JobField>
                  <div className="flex items-end">
                    <button type="button" className="btn-staff" onClick={saveJobTime}>Add hours</button>
                  </div>
                </div>
                {timeError ? <p role="alert" className="text-red-700">{timeError}</p> : null}
              </div>
            ) : null}
          </JobSection>

          <JobSection title="Lines">
            <p className="text-sm leading-relaxed text-slate-600">
              Price is what you charge. Leave Paid blank until you buy the item.
              Add to line fills an empty line, or adds another line when this one already has a part.
              A part already on this job is grayed out and shows how many are on the ticket.
              In stock is used from the shelf when you save. Out of stock and parts not in inventory can still be added.
            </p>
            <SectionToggle nested title="Quick picks">
            <JobField label="Quick pick" htmlFor="job-quick-pick">
              <select
                id="job-quick-pick"
                value=""
                onChange={(event) => {
                  if (event.target.value) addQuickPick(event.target.value);
                }}
                className={fieldClass}
              >
                <option value="">Add a saved part</option>
                {[...quickPicks].sort(compareQuickPicks).map((pick) => {
                  const availability = quickPickAvailability(pick, inventoryItems, reservedForPick(pick, jobForm.chargeLines));
                  const usage = quickPickUsage(pick, jobForm.chargeLines);
                  const cue = usage.used ? usage.cue : availability.cue;
                  return (
                    <option key={pick._id} value={pick._id} disabled={usage.used}>{`${quickPickLabel(pick)} · ${cue}`}</option>
                  );
                })}
              </select>
            </JobField>
            {quickPickMessage ? <p className="text-sm font-medium text-slate-800">{quickPickMessage}</p> : null}
            <QuickPickList
              picks={quickPicks}
              onMove={reorderQuickPicks}
              itemClassName={(pick) => {
                if (quickPickUsage(pick, jobForm.chargeLines).used) return 'border-slate-300 bg-slate-100';
                if (quickPickLineNotice?.ok && quickPickLineNotice.id === pick._id) return 'border-emerald-400 bg-emerald-50';
                return 'border-emerald-200 bg-white';
              }}
            >
              {(pick) => {
                const stock = quickPickStock(pick, inventoryItems);
                const availability = quickPickAvailability(pick, inventoryItems, reservedForPick(pick, jobForm.chargeLines));
                const usage = quickPickUsage(pick, jobForm.chargeLines);
                const cueClass = availability.cue === 'Out of stock'
                  ? 'font-semibold text-amber-700'
                  : availability.cue === 'Not in inventory'
                    ? 'font-semibold text-slate-500'
                    : 'font-semibold text-emerald-700';
                const justSaved = quickPickLineNotice?.ok && quickPickLineNotice.id === pick._id;
                return {
                  label: (
                    <QuickPickName pick={pick}>
                      {usage.used ? (
                        <span className="mt-1 block font-semibold text-slate-800">{usage.cue}</span>
                      ) : (
                        <span className={`mt-1 block ${cueClass}`}>{availability.cue}</span>
                      )}
                      {justSaved ? <span className="mt-1 block font-semibold text-emerald-800">Saved</span> : null}
                    </QuickPickName>
                  ),
                  actions: (
                    <>
                      <button
                        type="button"
                        className="btn-row btn-row-primary"
                        aria-label={`Add ${String(pick.description || pick.sku || 'part').trim()} to the line`}
                        onClick={() => addQuickPick(pick._id)}
                        disabled={usage.used}
                      >
                        Add to line
                      </button>
                      {inventoryAddForPick(pick, inventoryItems) ? (
                        <button type="button" className="btn-row btn-row-accent" onClick={() => addPickToInventory(pick)}>
                          Add to inventory
                        </button>
                      ) : null}
                      <button type="button" className="btn-row btn-row-danger" onClick={() => removeQuickPick(pick)}>
                        Remove quick pick
                      </button>
                    </>
                  ),
                };
              }}
            </QuickPickList>
            </SectionToggle>
            {jobForm.chargeLines.map((line, index) => {
              const editingLine = openLines.has(index);
              const jumped = Boolean(jobPage) && Boolean(line.lineId) && jumpedLineIds.has(String(line.lineId));
              const summary = lineSummary(line);
              const lineTone = lineCardTone(line);
              const lineClass = jumped
                ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500'
                : lineTone === 'missing'
                  ? 'border-red-300 bg-red-100'
                  : lineTone === 'incomplete'
                    ? 'border-yellow-300 bg-yellow-100'
                    : lineTone === 'done'
                      ? 'border-emerald-600 bg-emerald-200'
                      : 'border-emerald-200 bg-white';
              return (
              <div
                key={`charge-${line.lineId || index}`}
                id={line.lineId ? `job-line-${line.lineId}` : undefined}
                data-testid={jumped ? 'jumped-job-line' : `job-line-${index}`}
                className={`space-y-3 rounded-2xl border p-4 shadow-md ${lineClass}`}
              >
                {editingLine ? null : (
                  <>
                    <div>
                      <p className="font-semibold text-slate-900">{lineTitle(line)}</p>
                      {summary ? <p className="text-sm text-slate-600">{summary}</p> : null}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button type="button" className="btn-row btn-row-secondary" onClick={() => toggleLine(index)}>
                        Edit line
                      </button>
                      <button type="button" className="btn-row btn-row-danger" onClick={() => removeChargeLine(index)}>
                        Remove line
                      </button>
                    </div>
                  </>
                )}
                {editingLine ? (
                <>
                <JobField label="Line description" htmlFor={`charge-desc-${index}`}>
                  <input id={`charge-desc-${index}`} value={line.description} onChange={(event) => updateCharge(index, 'description', event.target.value)} className={withFieldTone(lineFieldTone(line, 'description'))} />
                </JobField>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <JobField label="SKU" htmlFor={`charge-sku-${index}`}>
                    <input id={`charge-sku-${index}`} value={line.sku || ''} onChange={(event) => updateCharge(index, 'sku', event.target.value)} className={withFieldTone(lineFieldTone(line, 'sku'))} />
                  </JobField>
                  <JobField label="Line quantity" htmlFor={`charge-qty-${index}`}>
                    <input id={`charge-qty-${index}`} type="number" min="0" step="1" value={line.quantity} onChange={(event) => updateCharge(index, 'quantity', event.target.value)} className={withFieldTone(lineFieldTone(line, 'quantity'))} />
                  </JobField>
                  <JobField label="Price" htmlFor={`charge-price-${index}`}>
                    <input id={`charge-price-${index}`} type="number" min="0" step="0.01" value={line.price} onChange={(event) => updateCharge(index, 'price', event.target.value)} className={withFieldTone(lineFieldTone(line, 'price'))} />
                  </JobField>
                  <JobField label="Line paid" htmlFor={`charge-paid-${index}`}>
                    <input id={`charge-paid-${index}`} type="number" min="0" step="0.01" value={line.paid ?? ''} onChange={(event) => updateCharge(index, 'paid', event.target.value)} className={withFieldTone(lineFieldTone(line, 'paid'))} />
                  </JobField>
                </div>
                <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={line.taxable !== false}
                    onChange={(event) => updateCharge(index, 'taxable', event.target.checked)}
                  />
                  Tax this line
                </label>
                <div className="grid gap-3 md:grid-cols-2">
                  <JobField label="Inventory" htmlFor={`charge-inventory-${index}`}>
                    <select
                      id={`charge-inventory-${index}`}
                      value={line.inventoryDisposition || ''}
                      onChange={(event) => updateCharge(index, 'inventoryDisposition', event.target.value)}
                      className={fieldClass}
                    >
                      <option value="">Not in inventory</option>
                      <option value="stock">Keep in inventory</option>
                      <option value="used">Use on this job</option>
                      <option value="draw">Use stock on hand</option>
                    </select>
                  </JobField>
                  {line.inventoryDisposition === 'stock' || line.inventoryDisposition === 'used' ? (
                    <JobField label="Supplier" htmlFor={`charge-supplier-${index}`}>
                      <select
                        id={`charge-supplier-${index}`}
                        value={line.supplierId || ''}
                        onChange={(event) => updateCharge(index, 'supplierId', event.target.value)}
                        className={withFieldTone(lineFieldTone(line, 'supplier'))}
                      >
                        <option value="">Choose a supplier</option>
                        {lineSuppliers.map((supplier) => (
                          <option key={supplier._id} value={supplier._id}>{supplier.name}</option>
                        ))}
                      </select>
                    </JobField>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {quickPickLineNotice?.index === index ? (
                    <FormStatus
                      message={quickPickLineNotice.text}
                      tone={quickPickLineNotice.ok ? 'success' : 'error'}
                    />
                  ) : null}
                  <button type="button" className="btn-row btn-row-secondary" onClick={() => toggleLine(index)}>
                    Done
                  </button>
                  <button
                    type="button"
                    className="btn-row btn-row-secondary"
                    onClick={() => saveLineToQuickPick(line, index)}
                  >
                    Save to Quick Pick
                  </button>
                  <button
                    type="button"
                    className="btn-row btn-row-danger"
                    onClick={() => removeChargeLine(index)}
                  >
                    Remove line
                  </button>
                </div>
                </>
                ) : null}
              </div>
              );
            })}
            <button
              type="button"
              className="btn-secondary"
              onClick={addChargeLine}
            >
              Add line
            </button>
          </JobSection>

          <div className="flex flex-col gap-3">
            <FormStatus message={jobNotice} tone="success" />
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className="btn-primary">{editingJobId ? 'Save job' : 'Add job'}</button>
              {editingJobId && canArchiveJob(jobs.find((job) => String(job._id) === String(editingJobId)) || {}) ? (
                <button type="button" className="btn-secondary" onClick={() => archiveJob(jobs.find((job) => String(job._id) === String(editingJobId)))}>Archive job</button>
              ) : null}
              {editingJobId ? (
                <button type="button" className="btn-secondary" onClick={discardJob}>Cancel</button>
              ) : null}
              <button type="button" className="btn-secondary" onClick={discardJob}>Discard</button>
              <Link to={`/customers/${customer._id}`} className="btn-secondary">Back to {customer.name}</Link>
            </div>
          </div>
        </form>
      ) : null}

      {jobPage ? null : (
      <>
      <SectionToggle title="Bids" open={bidsOpen} onOpenChange={setBidsOpen}>
        <FormStatus message={bidNotice} tone="success" />
        {openBids.length === 0 ? (
          <p className="text-slate-600">No bids yet. A bid can be declined without becoming a job.</p>
        ) : (
          <div className="space-y-3 mb-4">
            {openBids.map((bid) => {
              const importedJob = jobs.find((job) => job.bidId && String(job.bidId) === String(bid._id));
              return (
              <article key={bid._id} data-testid={`bid-row-${bid._id}`} className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-md">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div>
                    <h3 className={`font-semibold ${importedJob ? 'text-green-700' : ''}`}>
                      {bid.quoteNumber ? `${bid.quoteNumber} · ${bid.name}` : bid.name}
                    </h3>
                    {importedJob ? (
                      <p className="text-sm text-green-700">On job {formatJobLabel(importedJob)}</p>
                    ) : null}
                    <p className="text-sm text-slate-600 capitalize">{bid.status}</p>
                    {bid.description ? <p className="text-sm text-slate-600">{bid.description}</p> : null}
                    {(bid.lines || []).length > 0 ? (
                      <ul className="mt-2 space-y-1 text-sm text-slate-700">
                        {bid.lines.map((line, index) => (
                          <li key={`${bid._id}-line-${index}`} className="rounded-2xl border border-emerald-200 bg-white px-3 py-2 shadow-md">
                            {line.description || 'Line'} · Qty {line.quantity ?? 0}
                            {line.paid == null || line.paid === '' ? '' : ` · Cost ${money(line.paid)}`}
                            {` · Price ${money(line.estimate)} · ${money(bidLineAmount(line))}`}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  <div className="sm:text-right">
                    <p className="text-sm text-slate-600">Quoted</p>
                    <p className="text-lg font-semibold">{money(quotedAmountForBid(bid))}</p>
                    <p className="text-sm text-slate-600">Lines {money(bid.linesTotal ?? bidLinesTotal(bid.lines))}</p>
                    {Number(bid.estimatedHours) > 0 ? (
                      <p className="text-sm text-slate-600">
                        Est. hours {Number(bid.estimatedHours)} · Labor {money(bidLaborAmount(bid))}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2 sm:justify-end mt-2">
                      <button type="button" className="btn-row btn-row-primary" onClick={() => generateCustomerBid(bid)}>Generate bid</button>
                      <button type="button" className="btn-row btn-row-secondary" onClick={() => importBidIntoJob(bid)}>Import into job</button>
                      <button type="button" className="btn-row btn-row-secondary" onClick={() => editBid(bid)}>Edit</button>
                      <button type="button" className="btn-row btn-row-secondary" onClick={() => archiveBid(bid)}>Archive bid</button>
                      <button type="button" className="btn-row btn-row-danger" onClick={() => deleteBid(bid)}>Delete</button>
                    </div>
                    <label className="inline-flex items-center gap-2 text-sm text-slate-700 sm:justify-end mt-2">
                      <input
                        type="checkbox"
                        checked={Boolean(monitoringByBid[bid._id])}
                        onChange={(event) => setMonitoringByBid((prev) => ({
                          ...prev,
                          [bid._id]: event.target.checked,
                        }))}
                      />
                      Include monitoring agreement
                    </label>
                  </div>
                </div>
              </article>
              );
            })}
          </div>
        )}
        {bidEditor ? (
          <SectionToggle
            nested
            title={bidEditor === 'new' ? 'New bid' : 'Edit bid'}
            open
            onOpenChange={(next) => { if (!next) setBidEditor(null); }}
          >
          <form aria-label="Bid" onSubmit={saveBid}>
            {bidEditor !== 'new' ? (
              <p className="text-sm text-slate-600 mb-3">
                {bids.find((bid) => bid._id === bidEditor)?.quoteNumber}
              </p>
            ) : null}
            {bidError ? <p role="alert" className="text-red-700 mb-3">{bidError}</p> : null}
            <AlignedFormGrid className="mb-3">
              <AlignedFormField label="Bid name" htmlFor="bid-name" className="col-span-12 md:col-span-5">
                <input id="bid-name" value={bidForm.name} onChange={(event) => setBidForm({ ...bidForm, name: event.target.value })} className={cuedCompact(bidFieldTones(bidForm).name)} />
              </AlignedFormField>
              <AlignedFormField label="Bid status" htmlFor="bid-status" className="col-span-12 md:col-span-3">
                <select id="bid-status" value={bidForm.status} onChange={(event) => setBidForm({ ...bidForm, status: event.target.value })} className={compactFieldClass}>
                  {BID_STATUSES.map((status) => (
                    <option key={status.value} value={status.value}>{status.label}</option>
                  ))}
                </select>
              </AlignedFormField>
              <AlignedFormField label="Quoted amount" htmlFor="bid-quoted" className="col-span-12 md:col-span-2">
                <input
                  id="bid-quoted"
                  type="number"
                  min="0"
                  step="0.01"
                  value={bidForm.quotedAmount}
                  onChange={(event) => setBidForm({
                    ...bidForm,
                    quotedAmount: event.target.value,
                    quotedEdited: true,
                  })}
                  className={cuedCompact(bidFieldTones(bidForm).quoted)}
                />
              </AlignedFormField>
              <AlignedFormField label="Estimated hours" htmlFor="bid-hours" className="col-span-6 md:col-span-2">
                <input
                  id="bid-hours"
                  type="number"
                  min="0"
                  step="0.25"
                  value={bidForm.estimatedHours}
                  onChange={(event) => setBidForm((prev) => bidFormWithQuote(prev, {
                    estimatedHours: event.target.value,
                  }))}
                  className={cuedCompact(bidFieldTones(bidForm).estimatedHours)}
                />
              </AlignedFormField>
              <AlignedFormField label="Markup %" htmlFor="bid-markup" className="col-span-6 md:col-span-2">
                <input
                  id="bid-markup"
                  type="number"
                  min="0"
                  step="0.01"
                  value={bidForm.markupPercent}
                  onChange={(event) => {
                    const markupPercent = event.target.value;
                    setBidForm((prev) => bidFormWithQuote(
                      { ...prev, markupPercent },
                      { lines: prev.lines.map((line) => priceBidLine(line, markupPercent)) },
                    ));
                  }}
                  className={cuedCompact(bidFieldTones(bidForm).markup)}
                />
              </AlignedFormField>
              <AlignedFormField label="Hourly rate" htmlFor="bid-rate" className="col-span-6 md:col-span-2">
                <input
                  id="bid-rate"
                  type="number"
                  min="0"
                  step="0.01"
                  value={bidForm.hourlyRate}
                  onChange={(event) => setBidForm((prev) => bidFormWithQuote(prev, {
                    hourlyRate: event.target.value,
                  }))}
                  className={cuedCompact(bidFieldTones(bidForm).hourlyRate)}
                />
              </AlignedFormField>
              <AlignedFormField label="Description" htmlFor="bid-description" className="col-span-12">
                <input id="bid-description" value={bidForm.description} onChange={(event) => setBidForm({ ...bidForm, description: event.target.value })} className={cuedCompact(bidFieldTones(bidForm).description)} />
              </AlignedFormField>
            </AlignedFormGrid>
            {Number(bidForm.estimatedHours) > 0 || Number(bidForm.hourlyRate) > 0 ? (
              <p className="mb-3 text-sm text-slate-600">
                Labor {money(bidLaborAmount(bidForm))}
                {bidForm.quotedEdited ? ' · Quoted amount was typed by hand' : ' · Included in quoted amount'}
              </p>
            ) : null}
            <SectionToggle nested title="Bid quick picks">
            <p className="mb-2 text-sm leading-relaxed text-slate-600">
              Add to line fills an empty bid line, or adds another line when this one already has a different part.
              A part already on this bid is grayed out and shows how many are on the quote.
              Change that count in Bid quantity. Paid is filled from the quick pick's cost, and Markup % sets the customer price.
            </p>
            <AlignedFormField label="Bid quick pick" htmlFor="bid-quick-pick" className="mb-3">
              <select
                id="bid-quick-pick"
                value=""
                onChange={(event) => {
                  if (event.target.value) addQuickPickToBid(event.target.value);
                }}
                className={compactFieldClass}
              >
                <option value="">Add a saved part</option>
                {[...quickPicks].sort(compareQuickPicks).map((pick) => {
                  const usage = quickPickUsage(pick, bidForm.lines, { place: 'bid' });
                  const label = usage.used ? `${quickPickLabel(pick)} · ${usage.cue}` : quickPickLabel(pick);
                  return (
                    <option key={pick._id} value={pick._id} disabled={usage.used}>{label}</option>
                  );
                })}
              </select>
            </AlignedFormField>
            <QuickPickList
              picks={quickPicks}
              onMove={reorderQuickPicks}
              label="Bid quick picks"
              className="mb-3"
              itemClassName={(pick) => (
                quickPickUsage(pick, bidForm.lines, { place: 'bid' }).used
                  ? 'border-slate-300 bg-slate-100'
                  : 'border-emerald-200 bg-white'
              )}
            >
              {(pick) => {
                const usage = quickPickUsage(pick, bidForm.lines, { place: 'bid' });
                return {
                  label: (
                    <QuickPickName pick={pick}>
                      {usage.used ? (
                        <span className="mt-1 block font-semibold text-slate-800">{usage.cue}</span>
                      ) : null}
                    </QuickPickName>
                  ),
                  actions: (
                    <button
                      type="button"
                      className="btn-row btn-row-primary"
                      aria-label={`Add ${String(pick.description || pick.sku || 'part').trim()} to the bid line`}
                      onClick={() => addQuickPickToBid(pick._id)}
                      disabled={usage.used}
                    >
                      Add to line
                    </button>
                  ),
                };
              }}
            </QuickPickList>
            </SectionToggle>
            {bidForm.lines.map((line, index) => {
              const bidLine = bidLineTones(line);
              const jumped = Boolean(line.lineId) && jumpedLineIds.has(String(line.lineId));
              return (
              <div
                key={`bid-line-${line.lineId || index}`}
                id={line.lineId ? `bid-line-${line.lineId}` : undefined}
                data-testid={jumped ? 'jumped-bid-line' : undefined}
                className={jumped ? 'mb-2 rounded-xl bg-emerald-50 p-2 ring-2 ring-emerald-500' : 'mb-2'}
              >
              <AlignedFormGrid>
                <AlignedFormField label="Bid line description" htmlFor={`bid-line-desc-${index}`} className="col-span-12 md:col-span-6">
                  <input id={`bid-line-desc-${index}`} value={line.description} onChange={(event) => updateBidLine(index, 'description', event.target.value)} className={cuedCompact(bidLine.description)} />
                </AlignedFormField>
                <AlignedFormField label="Bid quantity" htmlFor={`bid-line-qty-${index}`} className="col-span-6 md:col-span-2">
                  <input id={`bid-line-qty-${index}`} type="number" min="0" step="1" value={line.quantity} onChange={(event) => updateBidLine(index, 'quantity', event.target.value)} className={cuedCompact(bidLine.quantity)} />
                </AlignedFormField>
                <AlignedFormField label="Paid" htmlFor={`bid-line-paid-${index}`} className="col-span-6 md:col-span-2">
                  <input id={`bid-line-paid-${index}`} type="number" min="0" step="0.01" value={line.paid ?? ''} onChange={(event) => updateBidLine(index, 'paid', event.target.value)} className={cuedCompact(bidLine.paid)} />
                </AlignedFormField>
                <AlignedFormField label="Customer price" htmlFor={`bid-line-price-${index}`} className="col-span-6 md:col-span-2">
                  <input id={`bid-line-price-${index}`} type="number" readOnly tabIndex={-1} value={line.estimate} className={cuedCompact(bidLine.estimate)} />
                </AlignedFormField>
                <div className="col-span-12 flex items-end justify-end md:col-span-2">
                  <button type="button" className="btn-row btn-row-danger" onClick={() => removeBidLine(index)}>
                    Remove bid line
                  </button>
                </div>
              </AlignedFormGrid>
              </div>
              );
            })}
            <button
              type="button"
              className="btn-secondary mb-3"
              onClick={() => setBidForm((prev) => bidFormWithLines(prev, [...prev.lines, emptyBidLine()]))}
            >
              Add bid line
            </button>
            <div className="flex gap-2">
              <button type="submit" className="btn-primary">Save bid</button>
              <button type="button" className="btn-secondary" onClick={() => setBidEditor(null)}>Cancel</button>
            </div>
          </form>
          </SectionToggle>
        ) : null}
        <div className="flex justify-end">
          <button type="button" className="btn-secondary" onClick={openNewBid}>Add bid</button>
        </div>
      </SectionToggle>

      {storedJobs.length > 0 || storedBids.length > 0 ? (
        <SectionToggle title="Archive">
          {storedJobs.length > 0 ? (
            <div className="space-y-3 mb-6">
              <h3 className="text-sm font-semibold text-slate-700">Archived jobs</h3>
              {storedJobs.map((job) => (
                <article key={job._id} data-testid={`archived-job-${job._id}`} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{formatJobLabel(job)}</h3>
                      <p className="text-sm text-slate-600 capitalize">{job.workType} · {job.status}</p>
                    </div>
                    <button type="button" className="btn-row btn-row-secondary" onClick={() => restoreJob(job)}>Restore job</button>
                  </div>
                </article>
              ))}
            </div>
          ) : null}
          {storedBids.length > 0 ? (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-700">Archived bids</h3>
              {storedBids.map((bid) => (
                <article key={bid._id} data-testid={`archived-bid-${bid._id}`} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{bid.quoteNumber ? `${bid.quoteNumber} · ${bid.name}` : bid.name}</h3>
                      <p className="text-sm text-slate-600 capitalize">{bid.status}</p>
                    </div>
                    <button type="button" className="btn-row btn-row-secondary" onClick={() => restoreBid(bid)}>Restore bid</button>
                  </div>
                </article>
              ))}
            </div>
          ) : null}
        </SectionToggle>
      ) : null}
      </>
      )}
    </div>
  );
}
