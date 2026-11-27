/**
 * Brinks price list stays separate from quick picks.
 * Import replaces the catalog. Delete clears it.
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

const auth = () => ({ Authorization: `Bearer ${authToken}` });

const SAMPLE_CSV = [
  'Pricing Effective 07/10/2026',
  'Manufacturer,Manufacturer SKU,Part_Type,Description,BHS Dealer Price',
  '2GIG,2GIG-AC1,PWSUPPLY,2GIG Replacement Power Supply,13.84',
  '2GIG,2GIG-ANT2X,ANTENNA,Antenna,35.14',
].join('\n');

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
  const adminId = new mongoose.Types.ObjectId();
  await User.create({
    _id: adminId,
    username: 'brinksadmin',
    email: 'brinksadmin@example.com',
    password: 'hashedpassword',
    role: 'admin',
    status: 'approved',
  });
  authToken = jwt.sign({ id: adminId.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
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

afterEach(async () => {
  assertInMemoryMongoUri(mongoose.connection.client?.s?.url || process.env.MONGO_URI || '');
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    if (key !== 'users') await collections[key].deleteMany({});
  }
});

describe('Brinks price list API', () => {
  test('import replaces the catalog and does not create quick picks', async () => {
    const first = await request(app)
      .post('/api/brinks-price-list/import')
      .set(auth())
      .send({ csv: SAMPLE_CSV });
    expect(first.status).toBe(200);
    expect(first.body.count).toBe(2);
    expect(first.body.items.map((item) => item.sku)).toEqual(['2GIG-AC1', '2GIG-ANT2X']);

    const second = await request(app)
      .post('/api/brinks-price-list/import')
      .set(auth())
      .send({
        csv: [
          'Manufacturer,Manufacturer SKU,Part_Type,Description,BHS Dealer Price',
          'DSC,DSC-1,SENSOR,One part,9.00',
        ].join('\n'),
      });
    expect(second.status).toBe(200);
    expect(second.body.count).toBe(1);
    expect(second.body.items[0].sku).toBe('DSC-1');

    const listed = await request(app).get('/api/brinks-price-list').set(auth());
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);

    const picks = await request(app).get('/api/quick-picks').set(auth());
    expect(picks.body.quickPicks || picks.body).toEqual([]);
  });

  test('search filters by sku or description', async () => {
    await request(app).post('/api/brinks-price-list/import').set(auth()).send({ csv: SAMPLE_CSV });
    const res = await request(app).get('/api/brinks-price-list?q=antenna').set(auth());
    expect(res.status).toBe(200);
    expect(res.body.items.map((item) => item.sku)).toEqual(['2GIG-ANT2X']);
  });

  test('delete clears the whole Brinks list', async () => {
    await request(app).post('/api/brinks-price-list/import').set(auth()).send({ csv: SAMPLE_CSV });
    const deleted = await request(app).delete('/api/brinks-price-list').set(auth());
    expect(deleted.status).toBe(200);
    expect(deleted.body.count).toBe(0);
    const listed = await request(app).get('/api/brinks-price-list').set(auth());
    expect(listed.body.items).toEqual([]);
  });

  test('imports the real Excel Save-As CSV with dollar prices', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const fixture = path.join(
      process.cwd(),
      'server',
      '__tests__',
      'fixtures',
      'brinks-price-list-us-sor.csv'
    );
    const csv = fs.readFileSync(fixture, 'latin1');
    const res = await request(app)
      .post('/api/brinks-price-list/import')
      .set(auth())
      .send({ csv });
    expect(res.status).toBe(200);
    expect(res.body.count).toBeGreaterThanOrEqual(300);
    expect(res.body.items.some((item) => item.sku === '2GIG-AC1')).toBe(true);
    expect(res.body.items.find((item) => item.sku === '2GIG-DWR100-345')?.bhsPrice).toBe(14.13);
  });
});
