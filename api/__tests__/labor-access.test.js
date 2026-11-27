/**
 * Staff can log their own time and expenses and change a job's customer rate.
 * They cannot open the books, users, or another person's pay rate.
 * Activity names who acted and leaves pay rates out of the sentence.
 * In-memory Mongo only.
 */

import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { assertInMemoryMongoUri } from '../../server/lib/mongoTestSafety.js';

jest.setTimeout(30000);

process.env.JWT_SECRET = 'test-secret-key';
process.env.VERCEL = '1';

const originalMongoUri = process.env.MONGO_URI;
const originalMongoDatabase = process.env.MONGO_DATABASE;
const originalMongoDbName = process.env.MONGO_DB_NAME;

let mongoServer;
let app;
let adminToken;
let staffToken;
let adminId;
let staffId;

const asAdmin = () => ({ Authorization: `Bearer ${adminToken}` });
const asStaff = () => ({ Authorization: `Bearer ${staffToken}` });

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  delete process.env.MONGO_DATABASE;
  delete process.env.MONGO_DB_NAME;
  mongoServer = await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  assertInMemoryMongoUri(mongoUri);
  process.env.MONGO_URI = mongoUri;
  await mongoose.disconnect();
  await mongoose.connect(mongoUri);
  const appModule = await import('../../server/app.js');
  app = appModule.default;
  await request(app).get('/api/health');

  const User = mongoose.model('User');
  adminId = new mongoose.Types.ObjectId();
  staffId = new mongoose.Types.ObjectId();
  await User.create({
    _id: adminId,
    username: 'owner',
    email: 'owner@example.com',
    password: 'hashedpassword',
    role: 'admin',
    status: 'approved',
    laborRate: 35,
  });
  await User.create({
    _id: staffId,
    username: 'helper',
    email: 'helper@example.com',
    password: 'hashedpassword',
    role: 'staff',
    status: 'approved',
    laborRate: 0,
  });
  adminToken = jwt.sign({ id: adminId.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
  staffToken = jwt.sign({ id: staffId.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
  if (originalMongoUri) process.env.MONGO_URI = originalMongoUri;
  else delete process.env.MONGO_URI;
  if (originalMongoDatabase) process.env.MONGO_DATABASE = originalMongoDatabase;
  else delete process.env.MONGO_DATABASE;
  if (originalMongoDbName) process.env.MONGO_DB_NAME = originalMongoDbName;
  else delete process.env.MONGO_DB_NAME;
});

describe('staff labor access', () => {
  test('church job uses the job rate for the customer and each person pay rate for company cost', async () => {
    const company = await request(app).get('/api/settings/company-labor').set(asStaff());
    expect(company.status).toBe(200);
    expect(company.body.customerLaborRate).toBe(120);

    const deniedRate = await request(app)
      .put('/api/settings/company-labor')
      .set(asStaff())
      .send({ customerLaborRate: 50 });
    expect(deniedRate.status).toBe(403);

    const deniedBooks = await request(app).get('/api/accounting/summary').set(asStaff());
    expect(deniedBooks.status).toBe(403);
    const deniedUsers = await request(app).get('/api/admin/users').set(asStaff());
    expect(deniedUsers.status).toBe(403);

    const pay = await request(app)
      .put(`/api/admin/users/${staffId}/labor-rate`)
      .set(asAdmin())
      .send({ laborRate: 20 });
    expect(pay.status).toBe(200);
    expect(pay.body.laborRate).toBe(20);

    const customer = await request(app)
      .post('/api/customers')
      .set(asStaff())
      .send({ name: 'Grace Church', email: 'church@example.com', phone: '555' });
    expect(customer.status).toBe(200);
    const customerId = customer.body._id;

    const created = await request(app)
      .post(`/api/customers/${customerId}/service-jobs`)
      .set(asStaff())
      .send({ name: 'Church cameras', hourlyRate: '' });
    expect(created.status).toBe(201);
    expect(created.body.hourlyRate).toBe(120);
    const jobId = created.body._id;

    const halved = await request(app)
      .put(`/api/customers/${customerId}/service-jobs/${jobId}`)
      .set(asStaff())
      .send({ ...created.body, hourlyRate: 60, chargeLines: [], status: 'invoiced' });
    expect(halved.status).toBe(200);
    expect(halved.body.hourlyRate).toBe(60);

    const install = await request(app)
      .post('/api/labor-entries')
      .set(asStaff())
      .send({
        date: '2026-11-24',
        hours: 2,
        hourlyCost: 999,
        workType: 'install',
        customerId,
        projectId: jobId,
        userId: adminId.toString(),
      });
    expect(install.status).toBe(201);
    expect(install.body.hourlyCost).toBe(20);
    expect(String(install.body.userId)).toBe(staffId.toString());

    const warranty = await request(app)
      .post('/api/labor-entries')
      .set(asStaff())
      .send({
        date: '2026-11-24',
        hours: 1,
        workType: 'warranty',
        customerId,
        projectId: jobId,
      });
    expect(warranty.status).toBe(201);
    expect(warranty.body.hourlyCost).toBe(20);

    const overhead = await request(app)
      .post('/api/labor-entries')
      .set(asStaff())
      .send({ date: '2026-11-24', hours: 1, workType: 'bidding' });
    expect(overhead.status).toBe(201);

    const job = await request(app).get(`/api/customers/${customerId}`).set(asStaff());
    const ticket = job.body.serviceJobs.find((item) => String(item._id) === String(jobId));
    expect(ticket.hoursWorked).toBe(2);
    expect(ticket.laborPay).toBe(120);

    const expense = await request(app)
      .post('/api/expenses')
      .set(asStaff())
      .send({
        date: '2026-11-24',
        amount: 18,
        costCenterCode: 'FUEL',
        customerId,
        projectId: jobId,
        payee: 'Shell',
      });
    expect(expense.status).toBe(201);
    expect(expense.body.createdBy.username).toBe('helper');

    const editExpense = await request(app)
      .put(`/api/expenses/${expense.body._id}`)
      .set(asStaff())
      .send({ amount: 19 });
    expect(editExpense.status).toBe(403);

    const editTime = await request(app)
      .put(`/api/labor-entries/${install.body._id}`)
      .set(asStaff())
      .send({ hours: 4 });
    expect(editTime.status).toBe(200);
    expect(editTime.body.hours).toBe(4);

    const afterEdit = await request(app).get(`/api/customers/${customerId}`).set(asStaff());
    const editedTicket = afterEdit.body.serviceJobs.find((item) => String(item._id) === String(jobId));
    expect(editedTicket.hoursWorked).toBe(4);
    expect(editedTicket.laborPay).toBe(240);

    const deleteTime = await request(app)
      .delete(`/api/labor-entries/${warranty.body._id}`)
      .set(asStaff());
    expect(deleteTime.status).toBe(200);

    const ownExpenses = await request(app).get('/api/expenses').set(asStaff());
    expect(ownExpenses.body).toHaveLength(1);
    expect(ownExpenses.body[0].createdBy.username).toBe('helper');

    const adminView = await request(app)
      .get(`/api/labor-entries?customerId=${customerId}&projectId=${jobId}`)
      .set(asAdmin());
    expect(adminView.body.map((entry) => entry.hourlyCost)).toEqual([20]);

    const day = await request(app)
      .get('/api/labor-entries?from=2026-11-24&to=2026-11-24&day=1')
      .set(asStaff());
    expect(day.body.day).toEqual({ hours: 5, amount: 100 });

    const activity = await request(app).get('/api/activity').set(asStaff());
    const lines = activity.body.map((row) => row.summary);
    expect(lines).toEqual(expect.arrayContaining([
      'helper changed the customer labor rate from $120 to $60 on Church cameras',
      'helper logged 2 hours of install',
      'helper logged 1 hours of warranty',
      'helper updated 4 hours of install',
      'helper deleted 1 hours of warranty',
      'helper added a $18 expense',
    ]));
    expect(lines.join('\n')).not.toMatch(/\$20/);

    const books = await request(app).get('/api/accounting/summary').set(asAdmin());
    const row = books.body.jobs.find((item) => item.projectName === 'Church cameras');
    expect(row).toMatchObject({
      laborCost: 80,
      billed: 240,
    });
    expect(books.body.indirect.labor).toBe(20);
  });
});
