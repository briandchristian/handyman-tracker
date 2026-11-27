/**
 * Shop-week workflow, separate from the feature unit tests.
 *
 * Parts can sit on the shelf across purchases before a later job uses some of them.
 * An accepted quote stays put when a camera is added on site.
 * An unused part goes back to the shelf and off the job cost.
 * Two tickets can share one plan.
 * A no-charge warranty visit still carries part cost.
 * Cancelling a purchase order reverses the supplier total.
 * A tax-exempt customer is billed with no sales tax.
 * A deposit leaves the job open. Accounting still counts the full bill.
 * Supplier tax and shipping can be spread onto part cost without changing the bill.
 * Changing how many of a part are on a bid updates that quote and leaves the job ticket alone.
 */

import request from 'supertest';
import { chargeLineTones, serviceJobFieldTones } from '../server/lib/jobFields.js';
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

async function createCustomer(name, extra = {}) {
  const created = await request(app())
    .post('/api/customers')
    .set(auth())
    .send({ name, kind: 'business', ...extra });
  expect(created.status).toBe(200);
  return created.body;
}

async function createSupplier(name) {
  const created = await request(app())
    .post('/api/suppliers')
    .set(auth())
    .send({ name, isActive: true });
  expect(created.status).toBe(201);
  return created.body;
}

async function createPurchaseOrder(supplierId, items, extra = {}) {
  const created = await request(app())
    .post('/api/purchase-orders')
    .set(auth())
    .send({ supplier: supplierId, items, ...extra });
  expect(created.status).toBe(201);
  return created.body;
}

function jobLine(line) {
  return {
    description: line.description,
    sku: line.sku || '',
    quantity: line.quantity,
    price: line.price,
    ...(line.paid != null ? { paid: line.paid } : {}),
    ...(line.inventoryDisposition ? { inventoryDisposition: line.inventoryDisposition } : {}),
    ...(line.supplierId ? { supplierId: line.supplierId } : {}),
    ...(line.inventoryItemId ? { inventoryItemId: line.inventoryItemId } : {}),
  };
}

describe('shop week', () => {
  test('buys four, buys two later, then uses three on a job', async () => {
    const supplier = await createSupplier('Shelf Electric');
    const first = await createPurchaseOrder(supplier._id, [
      { sku: 'HOLD-1', description: 'Dome camera', quantity: 4, unitPrice: 10 },
    ]);
    const receivedFirst = await request(app())
      .post(`/api/purchase-orders/${first._id}/receive`)
      .set(auth());
    expect(receivedFirst.status).toBe(200);

    const second = await createPurchaseOrder(supplier._id, [
      { sku: 'HOLD-1', description: 'Dome camera', quantity: 2, unitPrice: 12 },
    ]);
    const receivedSecond = await request(app())
      .post(`/api/purchase-orders/${second._id}/receive`)
      .set(auth());
    expect(receivedSecond.status).toBe(200);

    const stocked = await request(app()).get('/api/inventory').set(auth());
    const camera = stocked.body.find((item) => item.sku === 'HOLD-1');
    expect(camera.currentStock).toBe(6);

    const customer = await createCustomer('Later Job HOA');
    const job = await request(app())
      .post(`/api/customers/${customer._id}/service-jobs`)
      .set(auth())
      .send({
        name: 'Gate camera',
        workType: 'installation',
        status: 'scheduled',
        chargeLines: [jobLine({
          description: 'Dome camera',
          sku: 'HOLD-1',
          quantity: 3,
          price: 40,
          paid: 10,
          inventoryDisposition: 'draw',
          inventoryItemId: camera._id,
        })],
      });
    expect(job.status).toBe(201);
    expect(serviceJobFieldTones(job.body, { timeEntryCount: 0 })).toEqual({
      name: 'done',
      laborRate: 'done',
      scheduledDate: 'missing',
      completedDate: 'incomplete',
      received: 'incomplete',
      paidDate: 'incomplete',
      taxRate: 'incomplete',
      siteName: 'missing',
      siteAddress: 'missing',
      siteCity: 'missing',
      time: 'incomplete',
      travel: 'done',
    });
    expect(job.body.chargeLines.map(chargeLineTones)).toEqual([
      { description: 'done', quantity: 'done', price: 'done', paid: 'done', supplier: 'neutral', sku: 'done' },
    ]);

    const after = await request(app()).get('/api/inventory').set(auth());
    expect(after.body.find((item) => item.sku === 'HOLD-1').currentStock).toBe(3);

    const moves = await request(app())
      .get(`/api/inventory/${camera._id}/movements`)
      .set(auth());
    expect(moves.status).toBe(200);
    expect(moves.body.map((move) => ({
      type: move.type,
      quantity: move.quantity,
      previousStock: move.previousStock,
      newStock: move.newStock,
    }))).toEqual([
      { type: 'use', quantity: 3, previousStock: 6, newStock: 3 },
      { type: 'receive', quantity: 2, previousStock: 4, newStock: 6 },
      { type: 'receive', quantity: 4, previousStock: 0, newStock: 4 },
    ]);
  });

  test('keeps the accepted quote when a camera is added on site', async () => {
    const customer = await createCustomer('Change Order HOA');
    const bid = await request(app())
      .post(`/api/customers/${customer._id}/bids`)
      .set(auth())
      .send({
        name: 'Lobby camera',
        status: 'accepted',
        lines: [{ description: 'Dome camera', quantity: 1, estimate: 180 }],
      });
    expect(bid.status).toBe(201);
    expect(bid.body.quotedAmount).toBe(180);

    const job = await request(app())
      .post(`/api/customers/${customer._id}/service-jobs`)
      .set(auth())
      .send({
        name: 'Lobby camera',
        workType: 'installation',
        status: 'scheduled',
        bidId: bid.body._id,
        taxRate: 0,
        chargeLines: [jobLine({ description: 'Dome camera', quantity: 1, price: 180 })],
      });
    expect(job.status).toBe(201);
    expect(job.body.amountDue).toBe(180);

    const changed = await request(app())
      .put(`/api/customers/${customer._id}/service-jobs/${job.body._id}`)
      .set(auth())
      .send({
        name: 'Lobby camera',
        workType: 'installation',
        status: 'scheduled',
        bidId: bid.body._id,
        taxRate: 0,
        chargeLines: [
          jobLine({ description: 'Dome camera', quantity: 1, price: 180 }),
          jobLine({ description: 'Extra camera', quantity: 1, price: 90 }),
        ],
      });
    expect(changed.status).toBe(200);
    expect(changed.body.amountDue).toBe(270);

    const still = await request(app()).get(`/api/customers/${customer._id}`).set(auth());
    expect(still.body.bids[0].quotedAmount).toBe(180);
    expect(still.body.bids[0].status).toBe('accepted');
  });

  test('returns an unused part to the shelf and drops it from job cost', async () => {
    const supplier = await createSupplier('Return Electric');
    const po = await createPurchaseOrder(supplier._id, [
      { sku: 'RET-1', description: 'Sensor', quantity: 4, unitPrice: 10 },
    ]);
    expect((await request(app()).post(`/api/purchase-orders/${po._id}/receive`).set(auth())).status).toBe(200);
    const stocked = await request(app()).get('/api/inventory').set(auth());
    const sensor = stocked.body.find((item) => item.sku === 'RET-1');

    const customer = await createCustomer('Return Visit');
    const job = await request(app())
      .post(`/api/customers/${customer._id}/service-jobs`)
      .set(auth())
      .send({
        name: 'Sensor try',
        workType: 'service',
        status: 'scheduled',
        taxRate: 0,
        chargeLines: [jobLine({
          description: 'Sensor',
          sku: 'RET-1',
          quantity: 2,
          price: 25,
          paid: 10,
          inventoryDisposition: 'draw',
          inventoryItemId: sensor._id,
        })],
      });
    expect(job.status).toBe(201);
    const drawn = await request(app()).get('/api/inventory').set(auth());
    expect(drawn.body.find((item) => item.sku === 'RET-1').currentStock).toBe(2);

    const returned = await request(app())
      .put(`/api/customers/${customer._id}/service-jobs/${job.body._id}`)
      .set(auth())
      .send({
        name: 'Sensor try',
        workType: 'service',
        status: 'scheduled',
        taxRate: 0,
        chargeLines: [jobLine({ description: 'No parts used', quantity: 1, price: 0 })],
      });
    expect(returned.status).toBe(200);

    const shelf = await request(app()).get('/api/inventory').set(auth());
    expect(shelf.body.find((item) => item.sku === 'RET-1').currentStock).toBe(4);
    const books = await request(app()).get('/api/accounting/summary').set(auth());
    expect(books.body.jobs.find((row) => row.jobNumber === job.body.jobNumber)).toBeUndefined();
  });

  test('rolls two tickets into one plan total', async () => {
    const customer = await createCustomer('Two Sites HOA');
    const plan = await request(app())
      .post(`/api/customers/${customer._id}/plans`)
      .set(auth())
      .send({ name: 'Clubhouse and gate' });
    expect(plan.status).toBe(201);

    const bid = await request(app())
      .post(`/api/customers/${customer._id}/bids`)
      .set(auth())
      .send({
        name: 'Clubhouse and gate',
        status: 'accepted',
        planId: plan.body._id,
        lines: [{ description: 'Plan', quantity: 1, estimate: 500 }],
      });
    expect(bid.body.quotedAmount).toBe(500);

    for (const ticket of [
      { name: 'Clubhouse', price: 200 },
      { name: 'Gate', price: 300 },
    ]) {
      const job = await request(app())
        .post(`/api/customers/${customer._id}/service-jobs`)
        .set(auth())
        .send({
          name: ticket.name,
          workType: 'installation',
          status: 'scheduled',
          planId: plan.body._id,
          taxRate: 0,
          chargeLines: [jobLine({ description: ticket.name, quantity: 1, price: ticket.price })],
        });
      expect(job.status).toBe(201);
      expect(job.body.amountDue).toBe(ticket.price);
    }

    const loaded = await request(app()).get(`/api/customers/${customer._id}`).set(auth());
    const onPlan = loaded.body.serviceJobs.filter((job) => String(job.planId) === String(plan.body._id));
    expect(onPlan).toHaveLength(2);
    expect(onPlan.reduce((sum, job) => sum + job.amountDue, 0)).toBe(500);
    expect(loaded.body.bids[0].quotedAmount).toBe(500);
  });

  test('posts part cost on a no-charge warranty visit', async () => {
    const supplier = await createSupplier('Warranty Electric');
    const customer = await createCustomer('Warranty Church');
    const job = await request(app())
      .post(`/api/customers/${customer._id}/service-jobs`)
      .set(auth())
      .send({
        name: 'Warranty sensor',
        workType: 'service',
        status: 'completed',
        completedDate: '2026-11-20',
        taxRate: 0,
        chargeLines: [jobLine({
          description: 'Sensor',
          sku: 'WAR-1',
          quantity: 1,
          price: 0,
          paid: 40,
          inventoryDisposition: 'used',
          supplierId: supplier._id,
        })],
      });
    expect(job.status).toBe(201);
    expect(job.body.amountDue).toBe(0);

    const books = await request(app()).get('/api/accounting/summary').set(auth());
    const row = books.body.jobs.find((entry) => entry.jobNumber === job.body.jobNumber);
    expect(row).toMatchObject({ billed: 0, materialCost: 40, contribution: -40 });
  });

  test('cancels a purchase order and brings supplier spend back down', async () => {
    const supplier = await createSupplier('Cancel Supply');
    const po = await createPurchaseOrder(supplier._id, [
      { sku: 'CAN-1', description: 'Bracket', quantity: 1, unitPrice: 80 },
    ]);
    expect(po.total).toBe(80);

    const open = await request(app()).get('/api/suppliers').set(auth());
    expect(open.body.stats.openPOs).toBe(1);
    const before = await request(app()).get(`/api/suppliers/${supplier._id}`).set(auth());
    expect(before.body.supplier.totalSpent).toBe(80);

    const cancelled = await request(app())
      .put(`/api/purchase-orders/${po._id}`)
      .set(auth())
      .send({ status: 'Cancelled' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('Cancelled');

    const again = await request(app())
      .put(`/api/purchase-orders/${po._id}`)
      .set(auth())
      .send({ status: 'Cancelled' });
    expect(again.status).toBe(200);

    const after = await request(app()).get(`/api/suppliers/${supplier._id}`).set(auth());
    expect(after.body.supplier.totalSpent).toBe(0);
    const closed = await request(app()).get('/api/suppliers').set(auth());
    expect(closed.body.stats.openPOs).toBe(0);

    const receive = await request(app()).post(`/api/purchase-orders/${po._id}/receive`).set(auth());
    expect(receive.status).toBe(400);
  });

  test('forces tax to zero for a tax-exempt customer', async () => {
    const customer = await createCustomer('First Church');
    const marked = await request(app())
      .put(`/api/customers/${customer._id}`)
      .set(auth())
      .send({ name: 'First Church', taxExempt: true });
    expect(marked.status).toBe(200);
    expect(marked.body.taxExempt).toBe(true);

    const job = await request(app())
      .post(`/api/customers/${customer._id}/service-jobs`)
      .set(auth())
      .send({
        name: 'Sanctuary camera',
        workType: 'installation',
        status: 'scheduled',
        taxRate: 9.25,
        chargeLines: [jobLine({ description: 'Camera', quantity: 1, price: 100 })],
      });
    expect(job.status).toBe(201);
    expect(job.body).toMatchObject({ taxRate: 0, tax: 0, amountDue: 100 });
  });

  test('records a deposit without closing the job', async () => {
    const customer = await createCustomer('Deposit HOA');
    const job = await request(app())
      .post(`/api/customers/${customer._id}/service-jobs`)
      .set(auth())
      .send({
        name: 'Deposit camera',
        workType: 'installation',
        status: 'scheduled',
        taxRate: 0,
        hoursWorked: 0,
        hourlyRate: 0,
        travelPay: 0,
        paidAmount: 40,
        chargeLines: [jobLine({ description: 'Camera', quantity: 1, price: 100 })],
      });
    expect(job.status).toBe(201);
    expect(job.body).toMatchObject({
      status: 'scheduled',
      amountDue: 100,
      paidAmount: 40,
      variance: -60,
    });

    const books = await request(app()).get('/api/accounting/summary').set(auth());
    const row = books.body.jobs.find((entry) => entry.jobNumber === job.body.jobNumber);
    expect(row).toMatchObject({ billed: 100, paid: 40, balance: 60 });
  });

  test('spreads supplier tax and shipping onto part cost without changing the bill', async () => {
    const supplier = await createSupplier('Harbor Electric');
    const po = await createPurchaseOrder(supplier._id, [
      { sku: 'DOME-200', description: 'Dome camera', quantity: 2, unitPrice: 95 },
    ], { tax: 32, shipping: 18 });
    expect(po.total).toBe(240);

    const received = await request(app()).post(`/api/purchase-orders/${po._id}/receive`).set(auth());
    expect(received.status).toBe(200);

    const customer = await createCustomer('Landed Cost HOA');
    const job = await request(app())
      .post(`/api/customers/${customer._id}/service-jobs`)
      .set(auth())
      .send({
        name: 'Dome install',
        workType: 'installation',
        status: 'scheduled',
        taxRate: 0,
        chargeLines: [jobLine({
          description: 'Dome camera',
          sku: 'DOME-200',
          quantity: 2,
          price: 180,
          paid: 95,
          inventoryDisposition: 'draw',
        })],
      });
    expect(job.status).toBe(201);
    expect(job.body.amountDue).toBe(360);

    const spread = await request(app())
      .post(`/api/purchase-orders/${po._id}/spread-landed-cost`)
      .set(auth());
    expect(spread.status).toBe(200);
    expect(spread.body.po).toMatchObject({ total: 240, landedCostApplied: true });
    expect(spread.body.jobsUpdated).toBe(1);

    const again = await request(app())
      .post(`/api/purchase-orders/${po._id}/spread-landed-cost`)
      .set(auth());
    expect(again.status).toBe(400);

    const loaded = await request(app()).get(`/api/customers/${customer._id}`).set(auth());
    const line = loaded.body.serviceJobs[0].chargeLines[0];
    expect(line.paid).toBe(120);
    expect(loaded.body.serviceJobs[0].amountDue).toBe(360);

    const stock = await request(app()).get('/api/inventory').set(auth());
    expect(stock.body.find((item) => item.sku === 'DOME-200')).toMatchObject({
      currentStock: 0,
      lastPrice: 120,
    });

    const books = await request(app()).get('/api/accounting/summary').set(auth());
    const row = books.body.jobs.find((entry) => entry.jobNumber === job.body.jobNumber);
    expect(row.materialCost).toBe(240);
  });

  test('updates the quote when the bid quantity changes and leaves the job ticket alone', async () => {
    const customer = await createCustomer('Quantity HOA');
    const bid = await request(app())
      .post(`/api/customers/${customer._id}/bids`)
      .set(auth())
      .send({
        name: 'Switch quote',
        status: 'accepted',
        lines: [{ description: 'Switch', quantity: 1, estimate: 500 }],
      });
    expect(bid.status).toBe(201);
    expect(bid.body).toMatchObject({ quotedAmount: 500, linesTotal: 500 });
    expect(bid.body.lines).toHaveLength(1);

    const job = await request(app())
      .post(`/api/customers/${customer._id}/service-jobs`)
      .set(auth())
      .send({
        name: 'Switch install',
        workType: 'installation',
        status: 'completed',
        bidId: bid.body._id,
        taxRate: 0,
        chargeLines: [jobLine({ description: 'Switch', quantity: 1, price: 500 })],
      });
    expect(job.status).toBe(201);
    expect(job.body.amountDue).toBe(500);
    expect(job.body.chargeLines).toHaveLength(1);

    const revised = await request(app())
      .put(`/api/customers/${customer._id}/bids/${bid.body._id}`)
      .set(auth())
      .send({
        name: 'Switch quote',
        status: 'accepted',
        lines: [{ description: 'Switch', quantity: 3, estimate: 500 }],
      });
    expect(revised.status).toBe(200);
    expect(revised.body.lines).toEqual([
      expect.objectContaining({ description: 'Switch', quantity: 3, estimate: 500 }),
    ]);
    expect(revised.body).toMatchObject({ quotedAmount: 1500, linesTotal: 1500 });

    const loaded = await request(app()).get(`/api/customers/${customer._id}`).set(auth());
    const ticket = loaded.body.serviceJobs[0];
    expect(ticket.chargeLines).toHaveLength(1);
    expect(ticket.chargeLines[0]).toMatchObject({ description: 'Switch', quantity: 1, price: 500 });
    expect(ticket.amountDue).toBe(500);

    const books = await request(app()).get('/api/accounting/summary').set(auth());
    const row = books.body.jobs.find((entry) => entry.jobNumber === job.body.jobNumber);
    expect(row).toMatchObject({ quoted: 1500, billed: 500 });
  });
});
