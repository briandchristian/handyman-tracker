/**
 * A checking-account import is one bank statement.
 * Its date range is the earliest and latest posted date in the file.
 * The next file archives that range into History and becomes the range
 * returned for display. A file that cannot be read does not archive anything.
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
let authToken;
let testUserId;

const auth = () => ({ Authorization: `Bearer ${authToken}` });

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
  await request(app).get('/api/inventory');

  const User = mongoose.model('User');
  testUserId = new mongoose.Types.ObjectId();
  await User.create({
    _id: testUserId,
    username: 'stmtacct',
    email: 'stmtacct@example.com',
    password: 'hashedpassword',
    role: 'admin',
    status: 'approved',
  });
  authToken = jwt.sign({ id: testUserId.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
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

beforeEach(async () => {
  const User = mongoose.model('User');
  const existing = await User.findById(testUserId);
  if (!existing) {
    await User.create({
      _id: testUserId,
      username: 'stmtacct',
      email: 'stmtacct@example.com',
      password: 'hashedpassword',
      role: 'admin',
      status: 'approved',
    });
  }
});

afterEach(async () => {
  assertInMemoryMongoUri(mongoose.connection.client?.s?.url || process.env.MONGO_URI || '');
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    if (key !== 'users') await collections[key].deleteMany({});
  }
});

describe('checking statement history', () => {
  test('archives the previous date range and returns the new one', async () => {
    const first = await request(app)
      .post('/api/accounting/checking-import')
      .set(auth())
      .send({
        csv: 'Date,Description,Amount\n01/31/2024,PAYROLL,-200.00\n01/01/2024,RENT,-500.00\n',
      });
    expect(first.status).toBe(201);
    expect(first.body.imported).toBe(2);
    expect(first.body.statement.current).toMatchObject({ from: '2024-01-01', to: '2024-01-31' });
    expect(first.body.statement.history).toEqual([]);

    const second = await request(app)
      .post('/api/accounting/checking-import')
      .set(auth())
      .send({
        csv: 'Date,Description,Amount\n01/31/2024,PAYROLL,-200.00\n02/15/2024,SHELL,-40.00\n',
      });
    expect(second.status).toBe(201);
    expect(second.body.imported).toBe(1);
    expect(second.body.duplicates).toBe(1);
    expect(second.body.statement.current).toMatchObject({ from: '2024-01-31', to: '2024-02-15' });
    expect(second.body.statement.history).toEqual([
      expect.objectContaining({ from: '2024-01-01', to: '2024-01-31' }),
    ]);

    const listed = await request(app).get('/api/accounting/checking-statements').set(auth());
    expect(listed.status).toBe(200);
    expect(listed.body.current).toMatchObject({ from: '2024-01-31', to: '2024-02-15' });
    expect(listed.body.history.map((item) => item.from)).toEqual(['2024-01-01']);
  });

  test('transactions saved before statement dates were recorded still show that range', async () => {
    const CheckingLine = mongoose.model('CheckingLine');
    await CheckingLine.create([
      {
        fingerprint: 'stored-shell#1',
        postedDate: new Date('2024-03-02T12:00:00.000Z'),
        description: 'SHELL',
        amount: -10,
        createdAt: new Date('2024-03-05T15:00:00.000Z'),
      },
      {
        fingerprint: 'stored-rent#1',
        postedDate: new Date('2024-02-01T12:00:00.000Z'),
        description: 'RENT',
        amount: -500,
        createdAt: new Date('2024-03-04T15:00:00.000Z'),
      },
    ]);

    const listed = await request(app).get('/api/accounting/checking-statements').set(auth());
    expect(listed.status).toBe(200);
    expect(listed.body.current).toMatchObject({
      from: '2024-02-01',
      to: '2024-03-02',
      enteredAt: '2024-03-05T15:00:00.000Z',
    });
    expect(listed.body.history).toEqual([]);

    const next = await request(app)
      .post('/api/accounting/checking-import')
      .set(auth())
      .send({
        csv: 'Date,Description,Amount\n03/02/2024,SHELL,-10.00\n04/01/2024,HOME DEPOT,-20.00\n',
      });
    expect(next.status).toBe(201);
    expect(next.body.statement.current).toMatchObject({ from: '2024-03-02', to: '2024-04-01' });
    expect(next.body.statement.history).toEqual([
      expect.objectContaining({ from: '2024-02-01', to: '2024-03-02' }),
    ]);
  });

  test('a file that cannot be read leaves the current statement in place', async () => {
    const first = await request(app)
      .post('/api/accounting/checking-import')
      .set(auth())
      .send({ csv: 'Date,Description,Amount\n01/01/2024,RENT,-500.00\n' });
    expect(first.status).toBe(201);

    const bad = await request(app)
      .post('/api/accounting/checking-import')
      .set(auth())
      .send({ csv: 'Note,Balance\nhello,10\n' });
    expect(bad.status).toBe(400);

    const listed = await request(app).get('/api/accounting/checking-statements').set(auth());
    expect(listed.status).toBe(200);
    expect(listed.body.current).toMatchObject({ from: '2024-01-01', to: '2024-01-01' });
    expect(listed.body.history).toEqual([]);
  });
});
