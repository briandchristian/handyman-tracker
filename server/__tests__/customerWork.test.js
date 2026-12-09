/**
 * Customer jobs are single tickets with charge lines, opened like a work order.
 * Amount due is hours × rate + travel + charge lines + sales tax.
 * Tennessee repair tax covers taxable lines, hours, and travel. A line marked off stays out.
 * Balance for a customer is amount due minus what they paid.
 * A bid is a quote with its own total. A project only groups tickets.
 */

import {
  BID_STATUS_VALUES,
  DEFAULT_BID_STATUS,
  DEFAULT_SERVICE_JOB_STATUS,
  SERVICE_JOB_STATUS_VALUES,
  computeServiceJobTotals,
  customerJobMoney,
  nextCustomerRecordNumber,
  customerReceipt,
  jobBooksNote,
  materialCostOnJob,
  planRollup,
  serviceJobMatchesStatus,
  validateBid,
  validatePlan,
  jobDraftFromBid,
  normalizeServiceJobNotes,
  validateServiceJob,
  isArchived,
  canArchiveJob,
  activeRecords,
  archivedRecords,
} from '../lib/customerWork.js';

describe('customer job tickets', () => {
  test('uses scheduled as the default status and keeps bids off the job status list', () => {
    expect(DEFAULT_SERVICE_JOB_STATUS).toBe('scheduled');
    expect(SERVICE_JOB_STATUS_VALUES).toEqual(['scheduled', 'completed', 'invoiced', 'paid']);
    expect(DEFAULT_BID_STATUS).toBe('draft');
    expect(BID_STATUS_VALUES).toEqual(['draft', 'sent', 'revised', 'accepted', 'declined', 'expired']);
  });

  test('Paid includes a recorded payment even when the ticket status is still invoiced', () => {
    const paidOnInvoice = { status: 'invoiced', paidAmount: 100 };
    const markedPaid = { status: 'paid', paidAmount: null };
    const openTicket = { status: 'scheduled', paidAmount: null };

    expect(serviceJobMatchesStatus(paidOnInvoice, 'paid')).toBe(true);
    expect(serviceJobMatchesStatus(markedPaid, 'paid')).toBe(true);
    expect(serviceJobMatchesStatus(openTicket, 'paid')).toBe(false);
    expect(serviceJobMatchesStatus(paidOnInvoice, 'invoiced')).toBe(true);
    expect(serviceJobMatchesStatus(openTicket, '')).toBe(true);
  });

  test('adds labor, travel, and charge lines into amount due', () => {
    const totals = computeServiceJobTotals({
      hoursWorked: 2,
      hourlyRate: 50,
      travelPay: 10,
      chargeLines: [
        { description: 'Keypad', quantity: 1, price: 85 },
        { description: 'Contact', quantity: 2, price: 12.5 },
      ],
    });
    expect(totals.laborPay).toBe(100);
    expect(totals.linesTotal).toBe(110);
    expect(totals.amountDue).toBe(220);
  });

  test('requires a job name and rejects an unknown status', () => {
    expect(validateServiceJob({}).error).toMatch(/job name/i);
    expect(validateServiceJob({ name: 'Keypad', status: 'bidded' }).error).toMatch(/status/i);
  });

  test('stores due, paid, and variance on the ticket', () => {
    const checked = validateServiceJob({
      name: '  Replace keypad ',
      workType: 'service',
      status: 'invoiced',
      hoursWorked: 1,
      hourlyRate: 75,
      travelPay: 0,
      chargeLines: [{ description: 'Keypad', quantity: 1, price: 85 }],
      paidAmount: 100,
      planId: 'plan1',
      bidId: 'bid1',
      notes: 'Customer supplied old keypad',
    });
    expect(checked.error).toBeUndefined();
    expect(checked.value.name).toBe('Replace keypad');
    expect(checked.value.workType).toBe('service');
    expect(checked.value.amountDue).toBe(160);
    expect(checked.value.paidAmount).toBe(100);
    expect(checked.value.variance).toBe(-60);
    expect(checked.value.planId).toBe('plan1');
    expect(checked.value.bidId).toBe('bid1');
    expect(checked.value.chargeLines).toEqual([
      { description: 'Keypad', sku: '', quantity: 1, price: 85 },
    ]);
    expect(checked.value.jobNumber).toBeUndefined();
  });

  test('keeps the inventory choice and the supplier on the line', () => {
    const checked = validateServiceJob({
      name: 'Cameras',
      chargeLines: [{
        description: 'Switch',
        sku: 'SW-1',
        quantity: 2,
        price: 500,
        paid: 180,
        inventoryDisposition: 'stock',
        supplierId: '64b0aaaaaaaaaaaaaaaaaaaa',
      }],
    });
    expect(checked.value.chargeLines[0]).toEqual(expect.objectContaining({
      description: 'Switch',
      sku: 'SW-1',
      quantity: 2,
      paid: 180,
      inventoryDisposition: 'stock',
      supplierId: '64b0aaaaaaaaaaaaaaaaaaaa',
    }));
  });

  test('leaves variance empty until a paid amount is entered', () => {
    const checked = validateServiceJob({
      name: 'Panel check',
      hoursWorked: 1,
      hourlyRate: 80,
    });
    expect(checked.value.amountDue).toBe(80);
    expect(checked.value.paidAmount).toBeNull();
    expect(checked.value.variance).toBeNull();
  });

  test('imports bid lines onto a job as charges and keeps the bid linked', () => {
    const draft = jobDraftFromBid({
      _id: 'b1',
      name: 'Cameras and access',
      description: 'Four outdoor cameras',
      planId: 'plan1',
      quotedAmount: 9100,
      lines: [{ description: 'Quoted camera', quantity: 4, estimate: 1800 }],
    });
    expect(draft).toMatchObject({
      name: 'Cameras and access',
      notes: [{ text: 'Four outdoor cameras' }],
      planId: 'plan1',
      bidId: 'b1',
      status: 'scheduled',
      chargeLines: [{ description: 'Quoted camera', quantity: 4, price: 1800 }],
      parts: [],
    });
    expect(jobDraftFromBid({ name: 'Lump sum', quotedAmount: 500, lines: [] }).chargeLines).toEqual([
      { description: 'Lump sum', quantity: 1, price: 500 },
    ]);
  });

  test('keeps a written job note and a list of notes', () => {
    expect(normalizeServiceJobNotes('Gate code is 1234')).toEqual([{ text: 'Gate code is 1234' }]);
    expect(normalizeServiceJobNotes('')).toEqual([]);
    expect(normalizeServiceJobNotes([
      { _id: 'n1', text: '  Call first  ' },
      { text: '' },
    ])).toEqual([{ _id: 'n1', text: 'Call first' }]);
    const checked = validateServiceJob({ name: 'Cameras', notes: 'Gate code is 1234' });
    expect(checked.value.notes).toEqual([{ text: 'Gate code is 1234' }]);
  });

  test('a job line bills its price and keeps an optional cost', () => {
    const checked = validateServiceJob({
      name: 'Cameras',
      chargeLines: [
        { description: 'Switch', quantity: 1, price: 500 },
        { description: 'Hub', sku: 'Q9', quantity: 1, price: 328, paid: 265 },
      ],
      parts: [{ description: 'Contact', sku: 'DC-1', quantity: 2, paid: 8, sold: 20 }],
    });
    expect(checked.value.amountDue).toBe(868);
    expect(checked.value.linesTotal).toBe(868);
    expect(checked.value.lineCost).toBe(281);
    expect(checked.value.parts).toEqual([]);
    expect(checked.value.chargeLines).toEqual([
      { description: 'Switch', sku: '', quantity: 1, price: 500 },
      { description: 'Hub', sku: 'Q9', quantity: 1, price: 328, paid: 265 },
      { description: 'Contact', sku: 'DC-1', quantity: 2, price: 20, paid: 8 },
    ]);
    expect(checked.value.chargeLines[0].paid).toBeUndefined();
  });

  test('a price with no cost is not a material cost', () => {
    const totals = computeServiceJobTotals({
      chargeLines: [{ description: 'Switch', quantity: 1, price: 500, paid: '' }],
    });
    expect(totals.linesTotal).toBe(500);
    expect(totals.lineCost).toBe(0);
    expect(totals.amountDue).toBe(500);
  });

  test('taxes taxable lines, labor, and travel, and leaves a marked-off line out', () => {
    const totals = computeServiceJobTotals({
      hoursWorked: 2,
      hourlyRate: 50,
      travelPay: 10,
      taxRate: 10,
      chargeLines: [
        { description: 'Keypad', quantity: 1, price: 85 },
        { description: 'Permit', quantity: 1, price: 40, taxable: false },
      ],
    });
    expect(totals.linesTotal).toBe(125);
    expect(totals.taxableTotal).toBe(195);
    expect(totals.tax).toBe(19.5);
    expect(totals.taxRate).toBe(10);
    expect(totals.laborPay).toBe(100);
    expect(totals.amountDue).toBe(254.5);
  });

  test('stores a tax rate and keeps a line out of the tax', () => {
    const checked = validateServiceJob({
      name: 'Keypad',
      taxRate: 8.25,
      chargeLines: [{ description: 'Labor', quantity: 1, price: 100, taxable: false }],
    });
    expect(checked.error).toBeUndefined();
    expect(checked.value.taxRate).toBe(8.25);
    expect(checked.value.tax).toBe(0);
    expect(checked.value.amountDue).toBe(100);
    expect(checked.value.chargeLines[0].taxable).toBe(false);
    expect(validateServiceJob({ name: 'Keypad', taxRate: -1 }).error).toMatch(/tax/i);
  });

  test('leaves tax unset until a rate or tax-exempt zero is chosen', () => {
    const unset = validateServiceJob({
      name: 'Imported cameras',
      chargeLines: [{ description: 'Camera', quantity: 1, price: 180 }],
    });
    expect(unset.value.taxRate).toBeNull();
    expect(unset.value.tax).toBe(0);

    const exempt = validateServiceJob({
      name: 'Imported cameras',
      taxRate: 0,
      chargeLines: [{ description: 'Camera', quantity: 1, price: 180 }],
    });
    expect(exempt.value.taxRate).toBe(0);
  });

  test('importing a bid leaves tax rate unset', () => {
    const draft = jobDraftFromBid({
      name: 'Cameras',
      quotedAmount: 720,
      lines: [{ description: 'Camera', quantity: 4, estimate: 180 }],
    });
    expect(draft.taxRate).toBeNull();
    const checked = validateServiceJob(draft);
    expect(checked.value.taxRate).toBeNull();
  });

  test('sums what a customer owes and what they have paid', () => {
    expect(customerJobMoney([
      { amountDue: 160, paidAmount: 100 },
      { amountDue: 40, paidAmount: null },
    ])).toEqual({ owed: 200, paid: 100, balance: 100 });
  });
});

describe('customer bids and projects', () => {
  test('keeps a quoted amount entered by hand', () => {
    const checked = validateBid({
      name: 'Cameras and access',
      status: 'revised',
      quotedAmount: 9100,
      lines: [
        { description: 'Cameras', quantity: 4, estimate: 1800 },
        { description: 'Keypad', quantity: 1, estimate: 50 },
      ],
    });
    expect(checked.error).toBeUndefined();
    expect(checked.value.status).toBe('revised');
    expect(checked.value.linesTotal).toBe(7250);
    expect(checked.value.quotedAmount).toBe(9100);
  });

  test('a bid with no priced lines keeps the quoted amount', () => {
    const checked = validateBid({ name: 'Lump sum', quotedAmount: 5000, lines: [] });
    expect(checked.value.quotedAmount).toBe(5000);
    expect(checked.value.linesTotal).toBe(0);
  });

  test('rejects a quoted amount below zero', () => {
    expect(validateBid({ name: 'Quote', quotedAmount: -1 }).error).toMatch(/quoted amount/i);
  });

  test('uses the line total when no quoted amount is entered', () => {
    const checked = validateBid({
      name: 'Panel service',
      lines: [{ description: 'Service', quantity: 1, estimate: 280 }],
    });
    expect(checked.value.status).toBe('draft');
    expect(checked.value.quotedAmount).toBe(280);
  });

  test('adds estimated hours times the company hourly rate into the quote', () => {
    const checked = validateBid({
      name: 'Panel service',
      estimatedHours: 3.5,
      hourlyRate: 120,
      lines: [{ description: 'Keypad', quantity: 1, estimate: 85 }],
    });
    expect(checked.error).toBeUndefined();
    expect(checked.value.estimatedHours).toBe(3.5);
    expect(checked.value.hourlyRate).toBe(120);
    expect(checked.value.linesTotal).toBe(85);
    expect(checked.value.quotedAmount).toBe(505);
  });

  test('keeps a hand-entered quote when estimated hours change the labor total', () => {
    const checked = validateBid({
      name: 'Cameras',
      quotedAmount: 900,
      estimatedHours: 2,
      hourlyRate: 120,
      lines: [{ description: 'Camera', quantity: 1, estimate: 400 }],
    });
    expect(checked.value.quotedAmount).toBe(900);
    expect(checked.value.estimatedHours).toBe(2);
    expect(checked.value.hourlyRate).toBe(120);
  });

  test('rejects estimated hours or a bid hourly rate below zero', () => {
    expect(validateBid({ name: 'Quote', estimatedHours: -1 }).error).toMatch(/estimated hours/i);
    expect(validateBid({ name: 'Quote', hourlyRate: -5 }).error).toMatch(/hourly rate/i);
  });

  test('prices each bid line from its cost and the bid markup', () => {
    const checked = validateBid({
      name: 'Cameras',
      markupPercent: 30,
      lines: [{ description: 'Camera', quantity: 4, paid: 100, estimate: 1 }],
    });
    expect(checked.error).toBeUndefined();
    expect(checked.value.markupPercent).toBe(30);
    expect(checked.value.lines).toEqual([
      { description: 'Camera', quantity: 4, paid: 100, estimate: 130 },
    ]);
    expect(checked.value.linesTotal).toBe(520);
    expect(checked.value.quotedAmount).toBe(520);
  });

  test('keeps a stored estimate when a bid line has no cost yet', () => {
    const checked = validateBid({
      name: 'Cameras',
      lines: [{ description: 'Camera', quantity: 4, estimate: 1800 }],
    });
    expect(checked.value.markupPercent).toBe(30);
    expect(checked.value.lines).toEqual([
      { description: 'Camera', quantity: 4, estimate: 1800 },
    ]);
    expect(checked.value.quotedAmount).toBe(7200);
  });

  test('a zero markup charges the customer the cost', () => {
    const checked = validateBid({
      name: 'Cameras',
      markupPercent: 0,
      lines: [{ description: 'Camera', quantity: 1, paid: 40 }],
    });
    expect(checked.value.markupPercent).toBe(0);
    expect(checked.value.lines[0].estimate).toBe(40);
    expect(checked.value.quotedAmount).toBe(40);
  });

  test('rejects a negative bid markup or line cost', () => {
    expect(validateBid({ name: 'Quote', markupPercent: -1 }).error).toMatch(/markup/i);
    expect(validateBid({ name: 'Quote', lines: [{ description: 'Camera', paid: -5 }] }).error).toMatch(/paid/i);
  });

  test('imports the bid line cost onto the job at the customer price', () => {
    const draft = jobDraftFromBid({
      name: 'Cameras',
      lines: [{ description: 'Camera', quantity: 2, paid: 100, estimate: 130 }],
    });
    expect(draft.chargeLines).toEqual([
      { description: 'Camera', quantity: 2, price: 130, paid: 100 },
    ]);
  });

  test('keeps the part number on a bid line', () => {
    const checked = validateBid({
      name: 'Cameras',
      lines: [{ description: 'Switch', sku: ' SW-1 ', quantity: 1, paid: 180 }],
    });
    expect(checked.value.lines[0]).toEqual({
      description: 'Switch',
      sku: 'SW-1',
      quantity: 1,
      paid: 180,
      estimate: 234,
    });
  });

  test('imports the inventory part number from a bid line', () => {
    const draft = jobDraftFromBid({
      name: 'Cameras',
      lines: [{ description: 'Switch', sku: 'SW-1', quantity: 1, paid: 180, estimate: 234 }],
    });
    expect(draft.chargeLines).toEqual([
      { description: 'Switch', sku: 'SW-1', quantity: 1, price: 234, paid: 180 },
    ]);
  });

  test('imports the bid hourly rate onto a new job draft', () => {
    const draft = jobDraftFromBid({
      name: 'Panel service',
      quotedAmount: 505,
      estimatedHours: 3.5,
      hourlyRate: 120,
      lines: [{ description: 'Keypad', quantity: 1, estimate: 85 }],
    });
    expect(draft.hourlyRate).toBe(120);
    expect(draft.hoursWorked).toBe(0);
  });

  test('requires a bid name and a project name', () => {
    expect(validateBid({}).error).toMatch(/bid name/i);
    expect(validateBid({ name: 'Quote', status: 'sold' }).error).toMatch(/status/i);
    expect(validatePlan({}).error).toMatch(/project name/i);
    expect(validatePlan({ name: ' Building security ' }).value.name).toBe('Building security');
  });

  test('builds the next number from the customer account, one sequence per kind', () => {
    expect(nextCustomerRecordNumber('A-1001', 'job', []).value).toBe('A-1001-J0001');
    expect(nextCustomerRecordNumber('A-1001', 'bid', ['A-1001-B0001', 'A-1001-B0009']).value).toBe('A-1001-B0010');
    expect(nextCustomerRecordNumber('A-1001', 'project', []).value).toBe('A-1001-P0001');
    expect(nextCustomerRecordNumber('A-1001', 'job', ['A-1001-B0004', 'A-1001-J0002']).value).toBe('A-1001-J0003');
    expect(nextCustomerRecordNumber('A-1002', 'job', ['A-1001-J0009']).value).toBe('A-1002-J0001');
    expect(nextCustomerRecordNumber('', 'job', []).error).toMatch(/account number/i);
  });

  test('rolls a project up from its job tickets and its bids', () => {
    const rollup = planRollup('plan1', {
      jobs: [
        { planId: 'plan1', amountDue: 2400, paidAmount: 2000 },
        { planId: 'plan1', amountDue: 1800, paidAmount: null },
        { planId: 'other', amountDue: 265, paidAmount: 265 },
      ],
      bids: [
        { planId: 'plan1', quotedAmount: 8400, status: 'revised' },
        { planId: '', quotedAmount: 9100, status: 'declined' },
      ],
    });
    expect(rollup.jobCount).toBe(2);
    expect(rollup.amountDue).toBe(4200);
    expect(rollup.paid).toBe(2000);
    expect(rollup.quoted).toBe(8400);
  });
});

describe('job readout', () => {
  test('counts part cost and tells a scheduled job that the books use part prices only', () => {
    const job = {
      status: 'scheduled',
      amountDue: 1222.76,
      chargeLines: [
        { description: 'Dome', sku: 'DOME-200', quantity: 2, price: 180, paid: 95 },
        { description: 'Permit', quantity: 1, price: 25, taxable: false },
      ],
    };
    expect(materialCostOnJob(job)).toBe(190);
    expect(jobBooksNote(job)).toBe('Accounting counts part prices only until this job is completed.');
    expect(customerReceipt(job)).toEqual({ kind: 'none', amount: null });
  });

  test('calls a partial receipt a deposit and says the books take the full bill', () => {
    const job = {
      status: 'scheduled',
      amountDue: 160,
      paidAmount: 40,
      chargeLines: [{ description: 'Camera', sku: 'CAM-1', quantity: 1, price: 160, paid: 90 }],
    };
    expect(customerReceipt(job)).toEqual({ kind: 'deposit', amount: 40 });
    expect(jobBooksNote(job)).toBe('Accounting counts the full bill because a payment is recorded.');
  });

  test('treats a receipt that covers the bill as paid in full', () => {
    expect(customerReceipt({ status: 'invoiced', amountDue: 160, paidAmount: 160 }).kind).toBe('paid');
    expect(customerReceipt({ status: 'paid', amountDue: 160, paidAmount: 40 }).kind).toBe('paid');
    expect(jobBooksNote({
      status: 'completed',
      amountDue: 160,
      chargeLines: [{ sku: 'CAM-1', quantity: 1, price: 160, paid: 90 }],
    })).toBe('');
  });
});

describe('archive', () => {
  test('a paid job can be archived and a restored record is active again', () => {
    const paid = { _id: 'j1', name: 'Gate', status: 'paid', archivedAt: null };
    const scheduled = { _id: 'j2', name: 'Cameras', status: 'scheduled' };
    const archived = { _id: 'j3', name: 'Old gate', status: 'paid', archivedAt: '2026-12-01T00:00:00.000Z' };

    expect(canArchiveJob(paid)).toBe(true);
    expect(canArchiveJob(scheduled)).toBe(false);
    expect(canArchiveJob({ status: 'completed' })).toBe(false);
    expect(canArchiveJob({ status: 'invoiced' })).toBe(false);
    expect(canArchiveJob(archived)).toBe(false);
    expect(isArchived(archived)).toBe(true);
    expect(isArchived(paid)).toBe(false);
    expect(activeRecords([paid, archived]).map((job) => job._id)).toEqual(['j1']);
    expect(archivedRecords([paid, archived]).map((job) => job._id)).toEqual(['j3']);
  });

  test('an archived bid leaves the working list until it is restored', () => {
    const openBid = { _id: 'b1', name: 'Cameras' };
    const doneBid = { _id: 'b2', name: 'Old quote', archivedAt: '2026-11-02' };
    expect(isArchived(doneBid)).toBe(true);
    expect(activeRecords([openBid, doneBid])).toEqual([openBid]);
    expect(archivedRecords([openBid, doneBid])).toEqual([doneBid]);
  });
});
