/**
 * Staff can read and save the wording printed on every generated bid.
 * A new company starts from the standard wording. Customers cannot change it.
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

let mongoServer;
let app;
let staffToken;
let customerToken;

const asStaff = () => ({ Authorization: `Bearer ${staffToken}` });
const asCustomer = () => ({ Authorization: `Bearer ${customerToken}` });

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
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
  const staffId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  await User.create({
    _id: staffId,
    username: 'helper',
    email: 'helper-template@example.com',
    password: 'hashedpassword',
    role: 'staff',
    status: 'approved',
  });
  await User.create({
    _id: customerId,
    username: 'homeowner',
    email: 'homeowner-template@example.com',
    password: 'hashedpassword',
    role: 'customer',
    status: 'approved',
  });
  staffToken = jwt.sign({ id: staffId.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
  customerToken = jwt.sign({ id: customerId.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
  if (originalMongoUri) process.env.MONGO_URI = originalMongoUri;
  else delete process.env.MONGO_URI;
});

describe('bid template settings', () => {
  test('starts from the standard wording and saves an edit', async () => {
    const first = await request(app).get('/api/settings/bid-template').set(asStaff());
    expect(first.status).toBe(200);
    expect(first.body.template.descriptionLabel).toBe('Description');
    expect(first.body.template.includedItems[0]).toBe('- All equipment and materials');
    expect(first.body.template.validFor).toBe('Valid for 30 days');

    const saved = await request(app)
      .put('/api/settings/bid-template')
      .set(asStaff())
      .send({
        template: {
          descriptionLabel: 'Scope',
          includedItems: ['- Cameras only'],
        },
      });
    expect(saved.status).toBe(200);
    expect(saved.body.msg).toBe('Bid template saved.');
    expect(saved.body.template.descriptionLabel).toBe('Scope');
    expect(saved.body.template.includedItems).toEqual(['- Cameras only']);
    expect(saved.body.template.companyNameLine1).toBe('CHRISTIAN');

    const again = await request(app).get('/api/settings/bid-template').set(asStaff());
    expect(again.body.template.descriptionLabel).toBe('Scope');
    expect(again.body.template.includedItems).toEqual(['- Cameras only']);
  });

  test('keeps the template away from a customer and a signed-out visitor', async () => {
    const customer = await request(app).get('/api/settings/bid-template').set(asCustomer());
    expect(customer.status).toBe(403);

    const signedOut = await request(app).put('/api/settings/bid-template').send({ template: {} });
    expect(signedOut.status).toBe(401);
  });
});
