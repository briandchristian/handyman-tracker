/**
 * Subcontractor workflow, separate from the feature unit tests.
 *
 * A Brinks ticket is followed from assignment through the schedule,
 * reimbursable and non-reimbursable equipment, inventory history,
 * completion, a fuel expense on that ticket, the short payment,
 * and the checking deposit.
 *
 * Worksheet:
 *   Labor        4 h × $65 = $260
 *   Travel       $40
 *   Keypad       cost $80, billed $120, reimbursable
 *   Cable        cost $15, not reimbursable, so Brinks is not charged
 *   Amount due   $420
 *   Brinks paid  $400, variance -$20
 *   Fuel on the ticket $22
 * Job profit bills the ticket: labor at the principal rate, travel, and
 * parts. The worker's pay rate on this login is $45, so labor cost is
 * 4 × $45 = $180 and labor variance is $260 − $180 = $80. Subcontractor
 * income is the $400 recorded on the ticket. The checking deposit is filed
 * as Brinks and stays off that total. The $20 short stays a balance.
 */

import request from 'supertest';
import { equipmentLineTones, subcontractorFieldTones } from '../server/lib/jobFields.js';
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

describe('subcontractor ticket from assignment through the Brinks check', () => {
  test('keeps the work order, the shelf, and the books on the same dollars', async () => {
    const assigned = await request(app())
      .post('/api/subcontractor-work-orders')
      .set(auth())
      .send({
        principal: 'Brinks',
        workOrderNumber: 'BR-4401',
        siteName: 'West Clinic',
        siteAddress: '80 West Ave',
        siteCity: 'Nashville',
        jobType: 'service',
        status: 'assigned',
        hoursWorked: 0,
        hourlyRate: 65,
        travelPay: 0,
        notes: 'Panel takeover',
      });
    expect(assigned.status).toBe(201);
    expect(assigned.body).toMatchObject({
      principal: 'Brinks',
      workOrderNumber: 'BR-4401',
      status: 'assigned',
      amountDue: 0,
      variance: null,
    });
    expect(subcontractorFieldTones(assigned.body)).toEqual({
      principal: 'done',
      workOrderNumber: 'done',
      completionNumber: 'incomplete',
      siteName: 'done',
      siteAddress: 'done',
      siteCity: 'done',
      scheduledDate: 'incomplete',
      completedDate: 'incomplete',
      hours: 'incomplete',
      hourlyRate: 'done',
      travel: 'done',
      paidAmount: 'incomplete',
      paidDate: 'incomplete',
      lines: [],
    });
    const orderId = assigned.body._id;

    const blocked = await request(app())
      .put(`/api/subcontractor-work-orders/${orderId}`)
      .set(auth())
      .send({
        ...assigned.body,
        status: 'completed',
        completionNumber: '',
      });
    expect(blocked.status).toBe(400);
    expect(blocked.body.msg).toMatch(/completion/i);

    const scheduled = await request(app())
      .put(`/api/subcontractor-work-orders/${orderId}`)
      .set(auth())
      .send({
        principal: 'Brinks',
        workOrderNumber: 'BR-4401',
        siteName: 'West Clinic',
        siteAddress: '80 West Ave',
        siteCity: 'Nashville',
        jobType: 'service',
        status: 'scheduled',
        scheduledDate: '2026-11-06',
        hoursWorked: 4,
        hourlyRate: 65,
        travelPay: 40,
        notes: 'Panel takeover',
        equipmentLines: [
          {
            description: 'Keypad',
            sku: 'KP-9',
            quantity: 1,
            cost: 80,
            sold: 120,
            reimbursable: true,
          },
          {
            description: 'Cable',
            sku: 'CBL-3',
            quantity: 1,
            cost: 15,
            sold: 15,
            reimbursable: false,
          },
        ],
      });
    expect(scheduled.status).toBe(200);
    expect(scheduled.body).toMatchObject({
      status: 'scheduled',
      laborPay: 260,
      travelPay: 40,
      equipmentTotal: 120,
      amountDue: 420,
      variance: null,
    });
    expect(subcontractorFieldTones(scheduled.body)).toMatchObject({
      scheduledDate: 'done',
      hours: 'done',
      travel: 'done',
      completionNumber: 'incomplete',
      paidAmount: 'incomplete',
      lines: [
        { description: 'done', sku: 'done', quantity: 'done', cost: 'done', sold: 'done' },
        { description: 'done', sku: 'done', quantity: 'done', cost: 'done', sold: 'done' },
      ],
    });
    expect(scheduled.body.equipmentLines.map(equipmentLineTones)).toEqual([
      { description: 'done', sku: 'done', quantity: 'done', cost: 'done', sold: 'done' },
      { description: 'done', sku: 'done', quantity: 'done', cost: 'done', sold: 'done' },
    ]);

    const stock = await request(app()).get('/api/inventory').set(auth());
    const keypad = stock.body.find((item) => item.sku === 'KP-9');
    const cable = stock.body.find((item) => item.sku === 'CBL-3');
    expect(keypad.currentStock).toBe(0);
    expect(cable.currentStock).toBe(0);

    const keypadMoves = await request(app())
      .get(`/api/inventory/${keypad._id}/movements`)
      .set(auth());
    expect(keypadMoves.body.map((move) => move.type).sort()).toEqual(['receive', 'use']);
    expect(keypadMoves.body.every((move) => move.source.kind === 'subcontractor')).toBe(true);
    expect(keypadMoves.body.every((move) => move.reason.includes('BR-4401'))).toBe(true);

    const cableMoves = await request(app())
      .get(`/api/inventory/${cable._id}/movements`)
      .set(auth());
    expect(cableMoves.body.map((move) => move.type).sort()).toEqual(['receive', 'use']);

    const completed = await request(app())
      .put(`/api/subcontractor-work-orders/${orderId}`)
      .set(auth())
      .send({
        principal: 'Brinks',
        workOrderNumber: 'BR-4401',
        completionNumber: 'CL-8821',
        siteName: 'West Clinic',
        siteAddress: '80 West Ave',
        siteCity: 'Nashville',
        jobType: 'service',
        status: 'completed',
        scheduledDate: '2026-11-06',
        completedDate: '2026-11-06',
        hoursWorked: 4,
        hourlyRate: 65,
        travelPay: 40,
        notes: 'Panel takeover',
        equipmentLines: scheduled.body.equipmentLines,
      });
    expect(completed.status).toBe(200);
    expect(completed.body).toMatchObject({
      status: 'completed',
      completionNumber: 'CL-8821',
      amountDue: 420,
      laborPay: 260,
    });

    const fuel = await request(app())
      .post('/api/expenses')
      .set(auth())
      .send({
        date: '2026-11-06',
        amount: 22,
        payee: 'Pilot',
        description: 'Fuel for the West Clinic ticket',
        costCenterCode: 'FUEL',
        subcontractorWorkOrderId: orderId,
      });
    expect(fuel.status).toBe(201);

    const beforeCheck = await request(app()).get('/api/accounting/summary').set(auth());
    expect(beforeCheck.body.jobs.find((job) => job.jobNumber === 'BR-4401')).toMatchObject({
      customerName: 'Brinks',
      billed: 420,
      materialCost: 95,
      laborCost: 180,
      laborVariance: 80,
      directExpenseCost: 22,
      profit: 325,
      contribution: 123,
      partsSold: 120,
    });
    expect(beforeCheck.body.period.subcontractorIncome).toBe(0);
    expect(beforeCheck.body.period.revenue).toBe(420);
    expect(beforeCheck.body.direct.labor).toBe(180);

    const reconciled = await request(app())
      .put(`/api/subcontractor-work-orders/${orderId}`)
      .set(auth())
      .send({
        principal: 'Brinks',
        workOrderNumber: 'BR-4401',
        completionNumber: 'CL-8821',
        siteName: 'West Clinic',
        siteAddress: '80 West Ave',
        siteCity: 'Nashville',
        jobType: 'service',
        status: 'paid',
        scheduledDate: '2026-11-06',
        completedDate: '2026-11-06',
        paidDate: '2026-11-18',
        paidAmount: 400,
        reconciliationNotes: 'Short the trip fee',
        hoursWorked: 4,
        hourlyRate: 65,
        travelPay: 40,
        notes: 'Panel takeover',
        equipmentLines: scheduled.body.equipmentLines,
      });
    expect(reconciled.status).toBe(200);
    expect(reconciled.body).toMatchObject({
      status: 'paid',
      amountDue: 420,
      paidAmount: 400,
      variance: -20,
      reconciliationNotes: 'Short the trip fee',
    });
    expect(subcontractorFieldTones(reconciled.body)).toMatchObject({
      completionNumber: 'done',
      scheduledDate: 'done',
      completedDate: 'done',
      hours: 'done',
      paidAmount: 'done',
      paidDate: 'done',
      siteName: 'done',
      siteAddress: 'done',
      siteCity: 'done',
    });

    const listed = await request(app())
      .get('/api/subcontractor-work-orders')
      .query({ status: 'paid' })
      .set(auth());
    expect(listed.body.map((order) => order.workOrderNumber)).toEqual(['BR-4401']);

    const deposit = await request(app())
      .post('/api/accounting/checking-import')
      .set(auth())
      .send({
        csv: 'Date,Description,Amount\n2026-11-18,BRINKS WEST CLINIC,400.00\n',
      });
    expect(deposit.status).toBe(201);
    expect(deposit.body.imported).toBe(1);

    const [bankLine] = (await request(app()).get('/api/accounting/checking-lines').set(auth())).body;
    const filed = await request(app())
      .put(`/api/accounting/checking-lines/${bankLine._id}`)
      .set(auth())
      .send({
        categoryCode: 'BRINKS',
        note: 'Brinks payment BR-4401',
      });
    expect(filed.status).toBe(200);
    expect(filed.body).toMatchObject({
      status: 'excluded',
      categoryCode: 'BRINKS',
      amount: 400,
    });
    expect(filed.body.subcontractorWorkOrderId).toBeFalsy();

    const books = await request(app()).get('/api/accounting/summary').set(auth());
    expect(books.body.jobs.find((job) => job.jobNumber === 'BR-4401')).toMatchObject({
      billed: 420,
      paid: 400,
      balance: 20,
      materialCost: 95,
      laborCost: 180,
      laborVariance: 80,
      directExpenseCost: 22,
      jobCost: 297,
      contribution: 123,
    });
    expect(books.body.period).toMatchObject({
      subcontractorIncome: 400,
      revenue: 420,
      contribution: 123,
    });
    expect(books.body.direct).toMatchObject({
      materials: 95,
      labor: 180,
      expenses: 22,
      total: 297,
    });
    expect(books.body.ar.balance).toBe(0);
  });
});
