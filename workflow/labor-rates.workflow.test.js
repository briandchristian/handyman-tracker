/**
 * Company labor rate and a person's pay rate stay on different sides of the books.
 * A church job can use half the company rate. Warranty and overhead are not billed.
 * The person who records an expense is named in activity.
 */

import request from 'supertest';
import { serviceJobFieldTones } from '../server/lib/jobFields.js';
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

describe('labor rates through a church job', () => {
  test('charges the customer the job rate and the company the pay rate', async () => {
    const me = await request(app()).get('/api/me').set(auth());
    expect(me.status).toBe(200);

    const pay = await request(app())
      .put(`/api/admin/users/${me.body.id}/labor-rate`)
      .set(auth())
      .send({ laborRate: 35 });
    expect(pay.status).toBe(200);

    const company = await request(app())
      .put('/api/settings/company-labor')
      .set(auth())
      .send({ customerLaborRate: 120 });
    expect(company.status).toBe(200);

    const customer = await request(app())
      .post('/api/customers')
      .set(auth())
      .send({ name: 'Grace Church', email: 'grace@example.com', phone: '555' });
    expect(customer.status).toBe(200);
    const customerId = customer.body._id;

    const created = await request(app())
      .post(`/api/customers/${customerId}/service-jobs`)
      .set(auth())
      .send({ name: 'Church cameras' });
    expect(created.status).toBe(201);
    expect(created.body.hourlyRate).toBe(120);
    const jobId = created.body._id;

    const halved = await request(app())
      .put(`/api/customers/${customerId}/service-jobs/${jobId}`)
      .set(auth())
      .send({
        name: 'Church cameras',
        status: 'invoiced',
        hourlyRate: 60,
        travelPay: 0,
        chargeLines: [],
      });
    expect(halved.status).toBe(200);
    expect(halved.body.hourlyRate).toBe(60);

    const install = await request(app())
      .post('/api/labor-entries')
      .set(auth())
      .send({
        date: '2026-11-24',
        hours: 2,
        hourlyCost: 120,
        workType: 'install',
        customerId,
        projectId: jobId,
      });
    expect(install.status).toBe(201);
    expect(install.body.hourlyCost).toBe(35);

    const warranty = await request(app())
      .post('/api/labor-entries')
      .set(auth())
      .send({
        date: '2026-11-24',
        hours: 1,
        workType: 'warranty',
        customerId,
        projectId: jobId,
      });
    expect(warranty.status).toBe(201);

    const overhead = await request(app())
      .post('/api/labor-entries')
      .set(auth())
      .send({ date: '2026-11-24', hours: 1, workType: 'bidding' });
    expect(overhead.status).toBe(201);
    expect(overhead.body.hourlyCost).toBe(35);

    const ticket = await request(app()).get(`/api/customers/${customerId}`).set(auth());
    const job = ticket.body.serviceJobs.find((item) => String(item._id) === String(jobId));
    expect(job.hoursWorked).toBe(2);
    expect(job.laborPay).toBe(120);
    expect(job.amountDue).toBe(120);
    expect(serviceJobFieldTones(job, { timeEntryCount: 2 })).toEqual({
      name: 'done',
      laborRate: 'done',
      scheduledDate: 'missing',
      completedDate: 'missing',
      received: 'missing',
      paidDate: 'incomplete',
      taxRate: 'missing',
      siteName: 'missing',
      siteAddress: 'missing',
      siteCity: 'missing',
      time: 'done',
      travel: 'done',
    });

    const expense = await request(app())
      .post('/api/expenses')
      .set(auth())
      .send({
        date: '2026-11-24',
        amount: 18,
        costCenterCode: 'FUEL',
        payee: 'Shell',
        customerId,
        projectId: jobId,
      });
    expect(expense.status).toBe(201);
    expect(expense.body.createdBy.username).toBe('workflowadmin');

    const books = await request(app()).get('/api/accounting/summary').set(auth());
    expect(books.body.jobs.find((item) => item.projectName === 'Church cameras')).toMatchObject({
      billed: 120,
      laborCost: 105,
      directExpenseCost: 18,
    });
    expect(books.body.indirect.labor).toBe(35);
    expect(books.body.direct.labor).toBe(105);

    const activity = await request(app()).get('/api/activity').set(auth());
    const lines = activity.body.map((row) => row.summary);
    expect(lines).toEqual(expect.arrayContaining([
      'workflowadmin changed the customer labor rate from $120 to $60 on Church cameras',
      'workflowadmin logged 2 hours of install',
      'workflowadmin added a $18 expense',
    ]));
    expect(lines.join('\n')).not.toMatch(/\$35/);
  });
});
