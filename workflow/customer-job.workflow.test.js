/**
 * Customer workflow, separate from the feature unit tests.
 *
 * One homeowner job is followed from the customer record through the bid,
 * the job ticket, a new supplier and its purchase order, shelf stock,
 * the schedule, completion, installation history, fuel and consumables,
 * the checking account, and the accounting totals.
 *
 * Worksheet (tax rate 9.25%). Taxable parts, labor, and travel are taxed.
 *   Dome camera     2 × $180 sell / $95 cost
 *   Alarm panel     1 × $420 sell / $210 cost
 *   County permit   1 × $25, not taxable, no inventory
 *   Wire connectors 1 × $12 sell / $4.50 cost, drawn from the shelf
 *   Labor           3.5 h × $85 = $297.50
 *   Travel charge   $35 (this is the customer's trip fee, not the fuel receipt)
 *   Sales tax       9.25% of $1,124.50 = $104.02
 *   Amount due      $1,253.52
 *   Fuel receipt    $28.40 on the job, then matched to the bank withdrawal
 *   Consumables     $6.75 on the job, then matched to the bank withdrawal
 *   Shop fuel       $15.00 on the checking account only, not this job
 *   Supplier bill   $400 parts + $32 tax + $18 shipping = $450
 * Job profit uses the unit cost on the ticket ($404.50). Supplier tax and
 * shipping stay on the purchase order and accounts payable.
 */

import request from 'supertest';
import { bidFieldTones, chargeLineTones, serviceJobFieldTones } from '../server/lib/jobFields.js';
import {
  resetWorkflowData,
  startWorkflowApp,
  stopWorkflowApp,
  workflowApp,
  workflowAuth,
} from './support/appHarness.js';

jest.setTimeout(60000);

const auth = () => workflowAuth();
const app = () => workflowApp();

beforeAll(async () => {
  await startWorkflowApp();
});

afterAll(async () => {
  await stopWorkflowApp();
});

beforeEach(async () => {
  await resetWorkflowData();
});

function linesFrom(job) {
  return (job.chargeLines || []).map((line) => ({
    description: line.description || '',
    sku: line.sku || '',
    quantity: line.quantity,
    price: line.price,
    ...(line.paid != null ? { paid: line.paid } : {}),
    ...(line.taxable === false ? { taxable: false } : {}),
    ...(line.inventoryDisposition ? { inventoryDisposition: line.inventoryDisposition } : {}),
    ...(line.supplierId ? { supplierId: String(line.supplierId) } : {}),
    ...(line.inventoryItemId ? { inventoryItemId: String(line.inventoryItemId) } : {}),
  }));
}

describe('customer job from bid through reconciled books', () => {
  test('keeps every dollar consistent from the quote to the checking account', async () => {
    const created = await request(app())
      .post('/api/customers')
      .set(auth())
      .send({
        name: 'Maple Ridge HOA',
        kind: 'business',
        email: 'office@mapleridge.example',
        phone: '615-555-0142',
        address: '400 Clubhouse Lane, Franklin, TN',
      });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      name: 'Maple Ridge HOA',
      kind: 'business',
      email: 'office@mapleridge.example',
      phone: '615-555-0142',
      address: '400 Clubhouse Lane, Franklin, TN',
      accountNumber: 'A-1001',
    });
    const customerId = created.body._id;

    const person = await request(app())
      .post(`/api/customers/${customerId}/people`)
      .set(auth())
      .send({
        name: 'Ruth Hale',
        role: 'Manager',
        email: 'ruth@mapleridge.example',
        phone: '615-555-0190',
      });
    expect(person.status).toBe(201);

    const plan = await request(app())
      .post(`/api/customers/${customerId}/plans`)
      .set(auth())
      .send({
        name: 'Clubhouse security',
        description: 'Cameras and panel for the clubhouse',
        targetDate: '2026-11-20',
      });
    expect(plan.status).toBe(201);
    expect(plan.body.planNumber).toBe('A-1001-P0001');
    const planId = plan.body._id;

    const bid = await request(app())
      .post(`/api/customers/${customerId}/bids`)
      .set(auth())
      .send({
        name: 'Clubhouse cameras',
        description: 'Quote for the clubhouse',
        status: 'sent',
        planId,
        lines: [
          { description: 'Dome camera', quantity: 2, estimate: 180 },
          { description: 'Alarm panel', quantity: 1, estimate: 420 },
        ],
      });
    expect(bid.status).toBe(201);
    expect(bid.body).toMatchObject({
      quoteNumber: 'A-1001-B0001',
      status: 'sent',
      linesTotal: 780,
      quotedAmount: 780,
    });
    expect(bidFieldTones(bid.body)).toEqual({
      name: 'done',
      description: 'done',
      quoted: 'done',
      estimatedHours: 'incomplete',
      hourlyRate: 'done',
      lines: [
        { description: 'done', quantity: 'done', estimate: 'done' },
        { description: 'done', quantity: 'done', estimate: 'done' },
      ],
    });
    const bidId = bid.body._id;

    const quotedJob = await request(app())
      .post(`/api/customers/${customerId}/service-jobs`)
      .set(auth())
      .send({
        name: 'Clubhouse cameras',
        siteName: 'Maple Ridge Clubhouse',
        siteAddress: '400 Clubhouse Lane',
        siteCity: 'Franklin',
        workType: 'installation',
        status: 'scheduled',
        scheduledDate: '2026-11-02',
        planId,
        bidId,
        taxRate: 9.25,
        hoursWorked: 0,
        hourlyRate: 85,
        travelPay: 0,
        chargeLines: [
          { description: 'Dome camera', quantity: 2, price: 180 },
          { description: 'Alarm panel', quantity: 1, price: 420 },
        ],
      });
    expect(quotedJob.status).toBe(201);
    expect(quotedJob.body).toMatchObject({
      jobNumber: 'A-1001-J0001',
      status: 'scheduled',
      linesTotal: 780,
      taxRate: 9.25,
      tax: 72.15,
      laborPay: 0,
      amountDue: 852.15,
      variance: null,
    });
    expect(serviceJobFieldTones(quotedJob.body, { timeEntryCount: 0 })).toEqual({
      name: 'done',
      laborRate: 'done',
      scheduledDate: 'done',
      completedDate: 'incomplete',
      received: 'incomplete',
      paidDate: 'incomplete',
      taxRate: 'done',
      siteName: 'done',
      siteAddress: 'done',
      siteCity: 'done',
      time: 'incomplete',
      travel: 'done',
    });
    expect(quotedJob.body.chargeLines.map(chargeLineTones)).toEqual([
      { description: 'done', quantity: 'done', price: 'done', paid: 'incomplete', supplier: 'neutral', sku: 'incomplete' },
      { description: 'done', quantity: 'done', price: 'done', paid: 'incomplete', supplier: 'neutral', sku: 'incomplete' },
    ]);
    const jobId = quotedJob.body._id;

    const accepted = await request(app())
      .put(`/api/customers/${customerId}/bids/${bidId}`)
      .set(auth())
      .send({
        name: 'Clubhouse cameras',
        description: 'Quote for the clubhouse',
        status: 'accepted',
        planId,
        lines: bid.body.lines,
      });
    expect(accepted.status).toBe(200);
    expect(accepted.body.status).toBe('accepted');
    expect(accepted.body.quotedAmount).toBe(780);

    const beforeWork = await request(app()).get('/api/accounting/summary').set(auth());
    expect(beforeWork.status).toBe(200);
    expect(beforeWork.body.jobs.find((job) => job.jobNumber === 'A-1001-J0001')).toBeUndefined();
    expect(beforeWork.body.period.revenue).toBe(0);

    const supplier = await addHarborElectric();

    const po = await request(app())
      .post('/api/purchase-orders')
      .set(auth())
      .send({
        supplier: supplier._id,
        status: 'Sent',
        items: [
          { sku: 'DOME-200', description: 'Dome camera', quantity: 2, unit: 'each', unitPrice: 95 },
          { sku: 'PANEL-4', description: 'Alarm panel', quantity: 1, unit: 'each', unitPrice: 210 },
        ],
        tax: 32,
        shipping: 18,
        notes: 'Clubhouse cameras · Maple Ridge HOA',
      });
    expect(po.status).toBe(201);
    expect(po.body.poNumber).toBe(`PO-${new Date().getFullYear()}-0001`);
    expect(po.body.items.map((item) => item.total)).toEqual([190, 210]);
    expect(po.body).toMatchObject({ subtotal: 400, tax: 32, shipping: 18, total: 450, status: 'Sent' });

    const openSuppliers = await request(app()).get('/api/suppliers').set(auth());
    expect(openSuppliers.body.stats.openPOs).toBe(1);
    expect(openSuppliers.body.suppliers.map((row) => row.name)).toContain('Harbor Electric');

    const received = await request(app())
      .post(`/api/purchase-orders/${po.body._id}/receive`)
      .set(auth());
    expect(received.status).toBe(200);
    expect(received.body.status).toBe('Received');

    const stock = await request(app()).get('/api/inventory').set(auth());
    const dome = stock.body.find((item) => item.sku === 'DOME-200');
    const panel = stock.body.find((item) => item.sku === 'PANEL-4');
    expect(dome).toMatchObject({ currentStock: 2, lastPrice: 95 });
    expect(panel).toMatchObject({ currentStock: 1, lastPrice: 210 });

    const scheduled = await request(app())
      .put(`/api/customers/${customerId}/service-jobs/${jobId}`)
      .set(auth())
      .send({
        name: 'Clubhouse cameras',
        siteName: 'Maple Ridge Clubhouse',
        siteAddress: '400 Clubhouse Lane',
        siteCity: 'Franklin',
        workType: 'installation',
        status: 'scheduled',
        scheduledDate: '2026-11-02',
        planId,
        bidId,
        taxRate: 9.25,
        hoursWorked: 3.5,
        hourlyRate: 85,
        travelPay: 35,
        chargeLines: [
          {
            description: 'Dome camera',
            sku: 'DOME-200',
            quantity: 2,
            price: 180,
            paid: 95,
            inventoryDisposition: 'draw',
            supplierId: supplier._id,
          },
          {
            description: 'Alarm panel',
            sku: 'PANEL-4',
            quantity: 1,
            price: 420,
            paid: 210,
            inventoryDisposition: 'draw',
            supplierId: supplier._id,
          },
          { description: 'County permit', quantity: 1, price: 25, taxable: false },
        ],
      });
    expect(scheduled.status).toBe(200);
    expect(scheduled.body).toMatchObject({
      status: 'scheduled',
      laborPay: 297.5,
      travelPay: 35,
      linesTotal: 805,
      tax: 102.91,
      amountDue: 1240.41,
    });
    expect(scheduled.body.chargeLines.find((line) => line.description === 'County permit').taxable).toBe(false);

    const afterDraw = await request(app()).get('/api/inventory').set(auth());
    expect(afterDraw.body.find((item) => item.sku === 'DOME-200').currentStock).toBe(0);
    expect(afterDraw.body.find((item) => item.sku === 'PANEL-4').currentStock).toBe(0);

    const wire = await request(app())
      .post('/api/inventory')
      .set(auth())
      .send({
        name: 'Wire connectors',
        sku: 'WIRE-12',
        currentStock: 5,
        lastPrice: 4.5,
        unit: 'pack',
        parLevel: 2,
      });
    expect(wire.status).toBe(201);

    const added = await request(app())
      .post(`/api/inventory/${wire.body._id}/add-to-job`)
      .set(auth())
      .send({ customerId, jobId, quantity: 1, price: 12 });
    expect(added.status).toBe(201);
    expect(added.body.item.currentStock).toBe(4);
    expect(added.body.job).toMatchObject({
      linesTotal: 817,
      tax: 104.02,
      laborPay: 297.5,
      travelPay: 35,
      amountDue: 1253.52,
    });

    const note = await request(app())
      .post(`/api/customers/${customerId}/service-jobs/${jobId}/notes`)
      .set(auth())
      .send({ text: 'Gate code 1942' });
    expect(note.status).toBe(201);
    expect(note.body.map((entry) => entry.text)).toContain('Gate code 1942');

    const inProgress = await request(app()).get('/api/accounting/summary').set(auth());
    const partial = inProgress.body.jobs.find((job) => job.jobNumber === 'A-1001-J0001');
    expect(partial).toMatchObject({
      status: 'Pending',
      quoted: 780,
      billed: 792,
      paid: 0,
      materialCost: 404.5,
      laborCost: 0,
      directExpenseCost: 0,
      profit: 387.5,
      contribution: 387.5,
      tax: 0,
    });
    expect(inProgress.body.ar.balance).toBe(0);
    expect(inProgress.body.taxCollected).toBe(0);

    const completed = await request(app())
      .put(`/api/customers/${customerId}/service-jobs/${jobId}`)
      .set(auth())
      .send({
        name: 'Clubhouse cameras',
        siteName: 'Maple Ridge Clubhouse',
        siteAddress: '400 Clubhouse Lane',
        siteCity: 'Franklin',
        workType: 'installation',
        status: 'completed',
        scheduledDate: '2026-11-02',
        completedDate: '2026-11-04',
        planId,
        bidId,
        taxRate: 9.25,
        hoursWorked: 3.5,
        hourlyRate: 85,
        travelPay: 35,
        chargeLines: linesFrom(added.body.job),
      });
    expect(completed.status).toBe(200);
    expect(completed.body).toMatchObject({
      status: 'completed',
      amountDue: 1253.52,
      tax: 104.02,
      paidAmount: null,
      variance: null,
    });

    const history = await request(app())
      .get(`/api/customers/${customerId}/history`)
      .set(auth());
    expect(history.status).toBe(200);
    expect(history.body).toHaveLength(1);
    expect(history.body[0]).toMatchObject({
      customerName: 'Maple Ridge HOA',
      customerPhone: '615-555-0142',
      customerAddress: '400 Clubhouse Lane, Franklin, TN',
      projectName: 'Clubhouse cameras',
      type: 'installation',
      summary: 'Maple Ridge Clubhouse, 400 Clubhouse Lane, Franklin',
      details: 'Job A-1001-J0001',
    });
    expect(history.body[0].completedAt).toBeTruthy();

    const historyList = await request(app())
      .get(`/api/installation-history?customerId=${customerId}`)
      .set(auth());
    expect(historyList.body).toHaveLength(1);

    const fuel = await request(app())
      .post('/api/expenses')
      .set(auth())
      .send({
        date: '2026-11-04',
        amount: 28.4,
        payee: 'Pilot',
        description: 'Fuel for the clubhouse trip',
        costCenterCode: 'FUEL',
        customerId,
        projectId: jobId,
      });
    expect(fuel.status).toBe(201);
    const consumables = await request(app())
      .post('/api/expenses')
      .set(auth())
      .send({
        date: '2026-11-04',
        amount: 6.75,
        payee: 'Home Depot',
        description: 'Tape and anchors',
        costCenterCode: 'CONSUMABLES',
        customerId,
        projectId: jobId,
      });
    expect(consumables.status).toBe(201);

    const stillDue = await request(app())
      .get(`/api/customers/${customerId}`)
      .set(auth());
    const finishedTicket = stillDue.body.serviceJobs.find((job) => String(job._id) === String(jobId));
    expect(finishedTicket.amountDue).toBe(1253.52);
    expect(stillDue.body.people).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Ruth Hale', role: 'Manager' })])
    );

    const paidPo = await request(app())
      .post(`/api/purchase-orders/${po.body._id}/pay`)
      .set(auth())
      .send({ note: 'Harbor Electric' });
    expect(paidPo.status).toBe(200);
    expect(paidPo.body.payment.amount).toBe(450);
    expect(paidPo.body.po.status).toBe('Paid');

    const supplierHistory = await request(app())
      .get(`/api/suppliers/${supplier._id}`)
      .set(auth());
    expect(supplierHistory.body.supplier.totalSpent).toBe(450);
    expect(supplierHistory.body.supplier.lastOrderDate).toBeTruthy();
    expect(supplierHistory.body.orders).toHaveLength(1);
    expect(supplierHistory.body.orders[0]).toMatchObject({
      poNumber: po.body.poNumber,
      status: 'Paid',
      total: 450,
    });

    const domeMoves = await request(app())
      .get(`/api/inventory/${dome._id}/movements`)
      .set(auth());
    expect(domeMoves.body.map((move) => move.type).sort()).toEqual(['receive', 'use']);
    expect(domeMoves.body.find((move) => move.type === 'receive').source.kind).toBe('purchase-order');
    expect(domeMoves.body.find((move) => move.type === 'use').source.kind).toBe('service-job');

    const payDay = String(paidPo.body.payment.paidAt).slice(0, 10);
    const csv = [
      'Date,Description,Amount,Check',
      '2026-11-04,PILOT TRAVEL CENTER fuel,-28.40,1201',
      '2026-11-04,HOME DEPOT consumables,-6.75,1202',
      `${payDay},HARBOR ELECTRIC payment,-450.00,1203`,
      '2026-11-10,MAPLE RIDGE HOA payment,1253.52,1204',
      '2026-11-05,SHELL shop fuel,-15.00,1205',
    ].join('\n');
    const imported = await request(app())
      .post('/api/accounting/checking-import')
      .set(auth())
      .send({ csv });
    expect(imported.status).toBe(201);
    expect(imported.body).toMatchObject({ imported: 5, suggested: 3 });

    const lines = await request(app()).get('/api/accounting/checking-lines').set(auth());
    const byDescription = (text) => lines.body.find((line) => line.description.includes(text));
    for (const text of ['PILOT', 'HOME DEPOT', 'HARBOR ELECTRIC']) {
      const matched = await request(app())
        .put(`/api/accounting/checking-lines/${byDescription(text)._id}`)
        .set(auth())
        .send({ confirmMatch: true });
      expect(matched.status).toBe(200);
      expect(matched.body.status).toBe('matched');
    }

    const shopFuel = await request(app())
      .put(`/api/accounting/checking-lines/${byDescription('SHELL')._id}`)
      .set(auth())
      .send({ categoryCode: 'FUEL' });
    expect(shopFuel.status).toBe(200);
    expect(shopFuel.body).toMatchObject({ status: 'categorized', categoryCode: 'FUEL' });

    const deposit = await request(app())
      .put(`/api/accounting/checking-lines/${byDescription('MAPLE RIDGE')._id}`)
      .set(auth())
      .send({
        categoryCode: 'JOB_PAYMENT',
        customerId,
        projectId: jobId,
        note: 'Payment for clubhouse cameras',
      });
    expect(deposit.status).toBe(200);
    expect(deposit.body).toMatchObject({
      status: 'excluded',
      categoryCode: 'JOB_PAYMENT',
      customerId,
      projectId: jobId,
    });

    const collected = await request(app())
      .put(`/api/customers/${customerId}/service-jobs/${jobId}`)
      .set(auth())
      .send({
        name: 'Clubhouse cameras',
        siteName: 'Maple Ridge Clubhouse',
        siteAddress: '400 Clubhouse Lane',
        siteCity: 'Franklin',
        workType: 'installation',
        status: 'paid',
        scheduledDate: '2026-11-02',
        completedDate: '2026-11-04',
        paidDate: '2026-11-10',
        paidAmount: 1253.52,
        planId,
        bidId,
        taxRate: 9.25,
        hoursWorked: 3.5,
        hourlyRate: 85,
        travelPay: 35,
        chargeLines: linesFrom(completed.body),
      });
    expect(collected.status).toBe(200);
    expect(collected.body).toMatchObject({
      status: 'paid',
      amountDue: 1253.52,
      paidAmount: 1253.52,
      variance: 0,
      tax: 104.02,
    });
    expect(serviceJobFieldTones(collected.body, { timeEntryCount: 0 })).toEqual({
      name: 'done',
      laborRate: 'done',
      scheduledDate: 'done',
      completedDate: 'done',
      received: 'done',
      paidDate: 'done',
      taxRate: 'done',
      siteName: 'done',
      siteAddress: 'done',
      siteCity: 'done',
      time: 'missing',
      travel: 'done',
    });

    const historyAfterPay = await request(app())
      .get(`/api/customers/${customerId}/history`)
      .set(auth());
    expect(historyAfterPay.body).toHaveLength(1);

    const books = await request(app()).get('/api/accounting/summary').set(auth());
    expect(books.status).toBe(200);
    expect(books.body.jobs.find((job) => job.jobNumber === 'A-1001-J0001')).toMatchObject({
      customerName: 'Maple Ridge HOA',
      accountNumber: 'A-1001',
      status: 'Billed',
      workType: 'installation',
      quoted: 780,
      billed: 1253.52,
      paid: 1253.52,
      balance: 0,
      partsSold: 792,
      materialCost: 404.5,
      laborCost: 0,
      directExpenseCost: 35.15,
      jobCost: 439.65,
      profit: 849.02,
      contribution: 813.87,
      tax: 104.02,
    });
    expect(books.body.ar).toEqual({ billed: 1253.52, paid: 1253.52, balance: 0 });
    expect(books.body.ap).toEqual({ receivedUnpaid: 0, paid: 450, balance: 0 });
    expect(books.body.taxCollected).toBe(104.02);
    expect(books.body.direct).toMatchObject({
      materials: 404.5,
      labor: 0,
      expenses: 35.15,
      laborHours: 0,
      total: 439.65,
    });
    expect(books.body.indirect.byCostCenter).toEqual([
      expect.objectContaining({ code: 'FUEL', expenses: 15, total: 15 }),
    ]);
    expect(books.body.period).toMatchObject({
      revenue: 1253.52,
      otherIncome: 0,
      subcontractorIncome: 0,
      sales: 0,
      cogs: 0,
      contribution: 813.87,
      overheadRateOnCost: 0.03,
    });
    expect(books.body.checking).toEqual({ uncategorized: 0, suggested: 0 });
  });
});

async function addHarborElectric() {
  const created = await request(app())
    .post('/api/suppliers')
    .set(auth())
    .send({
      name: 'Harbor Electric',
      contactName: 'Ned Harbor',
      phone: '615-555-0177',
      email: 'orders@harborelectric.example',
      address: {
        street: '12 Dock Street',
        city: 'Nashville',
        state: 'TN',
        zip: '37201',
      },
      categories: ['Electrical'],
      leadTimeDays: 3,
      paymentTerms: 'Net 15',
      isActive: true,
    });
  expect(created.status).toBe(201);

  const detail = await request(app())
    .get(`/api/suppliers/${created.body._id}`)
    .set(auth());
  expect(detail.status).toBe(200);
  expect(detail.body.supplier).toMatchObject({
    name: 'Harbor Electric',
    contactName: 'Ned Harbor',
    phone: '615-555-0177',
    email: 'orders@harborelectric.example',
    paymentTerms: 'Net 15',
    leadTimeDays: 3,
    totalSpent: 0,
  });
  expect(detail.body.supplier.address).toMatchObject({
    street: '12 Dock Street',
    city: 'Nashville',
    state: 'TN',
    zip: '37201',
  });
  expect(detail.body.orders).toEqual([]);

  const found = await request(app())
    .get('/api/suppliers')
    .query({ search: 'Harbor' })
    .set(auth());
  expect(found.body.suppliers.map((row) => row.name)).toEqual(['Harbor Electric']);
  return created.body;
}
