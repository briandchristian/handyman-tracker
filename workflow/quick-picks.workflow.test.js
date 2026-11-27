/**
 * Quick pick workflow, separate from the feature unit tests.
 *
 * A part is saved, then adjusted on the shared list. The bid uses the new
 * price as its estimate. The job uses the new description, SKU, price, and
 * paid amount. The work order uses paid as the cost and price as the amount
 * sold. The same list is what each of those pages reads.
 */

import request from 'supertest';
import { inventoryRecordFromQuickPick, quickPickFromInventory } from '../src/utils/quickPicks.js';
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

describe('quick pick list shared by bids, jobs, and work orders', () => {
  test('an adjustment on the shared list is the part each workflow uses', async () => {
    const contact = await request(app())
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Door contact', sku: 'DC-1', price: 32.5, paid: 13.92 });
    const keypad = await request(app())
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Keypad', sku: 'KP-9', price: 120, paid: 80 });
    expect(contact.status).toBe(201);
    expect(keypad.status).toBe(201);

    const adjusted = await request(app())
      .put(`/api/quick-picks/${contact.body._id}`)
      .set(auth())
      .send({ description: 'Recessed contact', sku: 'DC-2', price: 36, paid: 14 });
    expect(adjusted.status).toBe(200);

    const listed = await request(app()).get('/api/quick-picks').set(auth());
    expect(listed.status).toBe(200);
    const shared = listed.body.quickPicks.find((pick) => pick._id === contact.body._id);
    expect(shared).toEqual(expect.objectContaining({
      description: 'Recessed contact',
      sku: 'DC-2',
      price: 36,
      paid: 14,
    }));

    const ordered = await request(app())
      .put('/api/quick-picks/order')
      .set(auth())
      .send({ ids: [keypad.body._id, contact.body._id] });
    expect(ordered.status).toBe(200);
    expect(ordered.body.quickPicks.map((pick) => pick.description)).toEqual([
      'Keypad',
      'Recessed contact',
    ]);

    const customer = await request(app())
      .post('/api/customers')
      .set(auth())
      .send({ name: 'Maple Ridge HOA', kind: 'business' });
    expect(customer.status).toBe(200);
    const customerId = customer.body._id;

    const bid = await request(app())
      .post(`/api/customers/${customerId}/bids`)
      .set(auth())
      .send({
        name: 'Front door',
        description: 'Replace the contact',
        status: 'sent',
        lines: [{ description: shared.description, quantity: 2, estimate: shared.price }],
      });
    expect(bid.status).toBe(201);
    expect(bid.body.lines[0]).toMatchObject({
      description: 'Recessed contact',
      quantity: 2,
      estimate: 36,
    });
    expect(bid.body.lines[0].paid).toBeUndefined();
    expect(bid.body.quotedAmount).toBe(72);

    const job = await request(app())
      .post(`/api/customers/${customerId}/service-jobs`)
      .set(auth())
      .send({
        name: 'Front door',
        chargeLines: [{
          description: shared.description,
          sku: shared.sku,
          quantity: 1,
          price: shared.price,
          paid: shared.paid,
        }],
      });
    expect(job.status).toBe(201);
    expect(job.body.chargeLines[0]).toMatchObject({
      description: 'Recessed contact',
      sku: 'DC-2',
      quantity: 1,
      price: 36,
      paid: 14,
    });

    const order = await request(app())
      .post('/api/subcontractor-work-orders')
      .set(auth())
      .send({
        principal: 'Brinks',
        workOrderNumber: 'BR-4402',
        siteName: 'West Clinic',
        siteAddress: '80 West Ave',
        siteCity: 'Nashville',
        jobType: 'service',
        status: 'assigned',
        equipmentLines: [{
          description: shared.description,
          sku: shared.sku,
          quantity: 1,
          cost: shared.paid,
          sold: shared.price,
          reimbursable: true,
        }],
      });
    expect(order.status).toBe(201);
    expect(order.body.equipmentLines[0]).toMatchObject({
      description: 'Recessed contact',
      sku: 'DC-2',
      cost: 14,
      sold: 36,
    });

    const removed = await request(app())
      .delete(`/api/quick-picks/${keypad.body._id}`)
      .set(auth());
    expect(removed.status).toBe(200);
    const remaining = await request(app()).get('/api/quick-picks').set(auth());
    expect(remaining.body.quickPicks.map((pick) => pick.sku)).toEqual(['DC-2']);
  });

  test('copies a shelf item onto the shared list and imports a quick pick onto the shelf', async () => {
    const stocked = await request(app())
      .post('/api/inventory')
      .set(auth())
      .send({ name: 'Door contact', sku: 'DC-1', currentStock: 4, lastPrice: 13.92, unit: 'each' });
    expect(stocked.status).toBe(201);

    const fromShelf = quickPickFromInventory(stocked.body);
    const listed = await request(app())
      .post('/api/quick-picks')
      .set(auth())
      .send(fromShelf);
    expect(listed.status).toBe(201);
    expect(listed.body).toEqual(expect.objectContaining({
      description: 'Door contact',
      sku: 'DC-1',
      price: 18.1,
      paid: 13.92,
    }));

    const keypad = await request(app())
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Keypad', sku: 'KP-9', price: 120, paid: 80 });
    expect(keypad.status).toBe(201);

    const imported = await request(app())
      .post('/api/inventory')
      .set(auth())
      .send(inventoryRecordFromQuickPick(keypad.body));
    expect(imported.status).toBe(201);
    expect(imported.body).toEqual(expect.objectContaining({
      name: 'Keypad',
      sku: 'KP-9',
      currentStock: 0,
      lastPrice: 80,
      unit: 'each',
    }));

    const shelf = await request(app()).get('/api/inventory').set(auth());
    expect(shelf.body.map((item) => item.sku).sort()).toEqual(['DC-1', 'KP-9']);
    const picks = await request(app()).get('/api/quick-picks').set(auth());
    expect(picks.body.quickPicks.map((pick) => pick.sku).sort()).toEqual(['DC-1', 'KP-9']);
  });
});
