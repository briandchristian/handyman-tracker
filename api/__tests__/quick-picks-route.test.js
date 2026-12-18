/**
 * Company-wide quick picks. Saving the same SKU updates that part
 * instead of adding a second copy.
 */

import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { assertInMemoryMongoUri } from '../../server/lib/mongoTestSafety.js';
import { priceFromPaid } from '../../src/utils/linePrice.js';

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
  assertInMemoryMongoUri(mongoose.connection.client?.s?.url || '');

  const appModule = await import('../../server/app.js');
  app = appModule.default;

  const User = mongoose.model('User');
  testUserId = new mongoose.Types.ObjectId();
  await User.create({
    _id: testUserId,
    username: 'pickuser',
    email: 'pick@example.com',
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
      username: 'pickuser',
      email: 'pick@example.com',
      password: 'hashedpassword',
      role: 'admin',
      status: 'approved',
    });
  }
});

afterEach(async () => {
  const currentUri = mongoose.connection.client?.s?.url || process.env.MONGO_URI || '';
  assertInMemoryMongoUri(currentUri);
  if (mongoose.connection.collections.quickpicks) {
    await mongoose.connection.collections.quickpicks.deleteMany({});
  }
  if (mongoose.connection.collections.buildbidsteps) {
    await mongoose.connection.collections.buildbidsteps.deleteMany({});
  }
  if (mongoose.connection.collections.buildbidsettings) {
    await mongoose.connection.collections.buildbidsettings.deleteMany({});
  }
  if (mongoose.connection.collections.buildbidfinishes) {
    await mongoose.connection.collections.buildbidfinishes.deleteMany({});
  }
});

describe('quick pick routes', () => {
  test('requires a signed-in user', async () => {
    const res = await request(app).get('/api/quick-picks');
    expect(res.status).toBe(401);
  });

  test('saves a part, updates it when the SKU is entered again, and removes it', async () => {
    const created = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Door contact', sku: 'DC-1', price: 32.5, paid: 13.92 });
    expect(created.status).toBe(201);
    expect(created.body).toEqual(expect.objectContaining({
      description: 'Door contact',
      sku: 'DC-1',
      price: 32.5,
      paid: 13.92,
      laborHours: 0,
    }));

    const updated = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Recessed contact', sku: 'dc-1', price: 36, paid: '', laborHours: 1.5 });
    expect(updated.status).toBe(200);
    expect(updated.body).toEqual(expect.objectContaining({
      _id: created.body._id,
      description: 'Recessed contact',
      sku: 'DC-1',
      price: 36,
      paid: null,
      laborHours: 1.5,
    }));

    const listed = await request(app).get('/api/quick-picks').set(auth());
    expect(listed.status).toBe(200);
    expect(listed.body.quickPicks).toHaveLength(1);
    expect(listed.body.quickPicks[0].description).toBe('Recessed contact');

    const removed = await request(app).delete(`/api/quick-picks/${created.body._id}`).set(auth());
    expect(removed.status).toBe(200);

    const empty = await request(app).get('/api/quick-picks').set(auth());
    expect(empty.body.quickPicks).toEqual([]);
  });

  test('saves a dragged quick pick order and lists that order next time', async () => {
    const first = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Switch', sku: 'SW-1', price: 10, paid: 4 });
    const second = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Relay', sku: 'RL-1', price: 8, paid: 3 });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const named = await request(app).get('/api/quick-picks').set(auth());
    expect(named.body.quickPicks.map((pick) => pick.description)).toEqual(['Relay', 'Switch']);

    const moved = await request(app)
      .put('/api/quick-picks/order')
      .set(auth())
      .send({ ids: [first.body._id, second.body._id] });
    expect(moved.status).toBe(200);
    expect(moved.body.quickPicks.map((pick) => pick.description)).toEqual(['Switch', 'Relay']);

    const listed = await request(app).get('/api/quick-picks').set(auth());
    expect(listed.body.quickPicks.map((pick) => pick.description)).toEqual(['Switch', 'Relay']);

    const partial = await request(app)
      .put('/api/quick-picks/order')
      .set(auth())
      .send({ ids: [first.body._id] });
    expect(partial.status).toBe(400);
  });

  test('rejects a part with no description and no SKU', async () => {
    const res = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: ' ', price: 10 });
    expect(res.status).toBe(400);
    expect(res.body.msg).toMatch(/description or SKU/i);
  });

  test('adjusts one saved part by id so every page reads the new values', async () => {
    const contact = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Door contact', sku: 'DC-1', price: 32.5, paid: 13.92 });
    const relay = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Relay', sku: 'RL-1', price: 8, paid: 3 });
    expect(contact.status).toBe(201);

    const adjusted = await request(app)
      .put(`/api/quick-picks/${contact.body._id}`)
      .set(auth())
      .send({ description: 'Recessed contact', sku: 'DC-2', price: 36, paid: 14 });
    expect(adjusted.status).toBe(200);
    expect(adjusted.body).toEqual(expect.objectContaining({
      _id: contact.body._id,
      description: 'Recessed contact',
      sku: 'DC-2',
      price: 36,
      paid: 14,
    }));

    const listed = await request(app).get('/api/quick-picks').set(auth());
    expect(listed.body.quickPicks).toEqual(expect.arrayContaining([
      expect.objectContaining({ _id: contact.body._id, sku: 'DC-2', price: 36, paid: 14 }),
      expect.objectContaining({ _id: relay.body._id, sku: 'RL-1' }),
    ]));
    expect(listed.body.quickPicks).toHaveLength(2);

    const clash = await request(app)
      .put(`/api/quick-picks/${relay.body._id}`)
      .set(auth())
      .send({ description: 'Other relay', sku: 'dc-2', price: 9, paid: 4 });
    expect(clash.status).toBe(400);
    expect(clash.body.msg).toMatch(/another quick pick/i);

    const missing = await request(app)
      .put('/api/quick-picks/507f1f77bcf86cd799439011')
      .set(auth())
      .send({ description: 'Gone', sku: 'NO-1', price: 1, paid: 1 });
    expect(missing.status).toBe(404);

    const blank = await request(app)
      .put(`/api/quick-picks/${contact.body._id}`)
      .set(auth())
      .send({ description: ' ', sku: ' ', price: 1 });
    expect(blank.status).toBe(400);
  });
});

describe('build a bid steps', () => {
  test('requires a signed-in user', async () => {
    const res = await request(app).get('/api/build-bid-steps');
    expect(res.status).toBe(401);
  });

  test('seeds the starter questions once, then saves, prices, and removes one', async () => {
    const first = await request(app).get('/api/build-bid-steps').set(auth());
    expect(first.status).toBe(200);
    expect(first.body.steps.map((step) => step.question)).toEqual([
      'How many Keypads do you want?',
      'How many doors do you have?',
      'How many motion detectors do you need?',
      'How many smoke detectors do you need?',
      expect.stringMatching(/glassbreak/i),
      'Do you need a thermostat?',
      'How many cameras do you need?',
    ]);
    expect(first.body.steps.every((step) => step.quickPickId === '')).toBe(true);
    expect(first.body.systems).toEqual(['burglar', 'cameras', 'access']);

    const savedSystems = await request(app)
      .put('/api/build-bid-steps/systems')
      .set(auth())
      .send({ systems: ['cameras', 'burglar'] });
    expect(savedSystems.status).toBe(200);
    expect(savedSystems.body.systems).toEqual(['burglar', 'cameras']);
    const withSystems = await request(app).get('/api/build-bid-steps').set(auth());
    expect(withSystems.body.systems).toEqual(['burglar', 'cameras']);
    expect(withSystems.body.categories.map((category) => category.label)).toEqual([
      'Burglar alarm',
      'Cameras',
      'Access Control',
    ]);

    const renamed = await request(app)
      .put('/api/build-bid-steps/systems')
      .set(auth())
      .send({
        systems: ['burglar', 'fire-alarm'],
        categories: [
          { id: 'burglar', label: 'Intrusion' },
          { id: 'fire-alarm', label: 'Fire alarm' },
        ],
      });
    expect(renamed.status).toBe(400);
    expect(renamed.body.msg).toMatch(/Cameras/);

    const added = await request(app)
      .put('/api/build-bid-steps/systems')
      .set(auth())
      .send({
        systems: ['burglar', 'cameras', 'fire-alarm'],
        categories: [
          { id: 'burglar', label: 'Intrusion' },
          { id: 'cameras', label: 'Cameras' },
          { label: 'Fire alarm' },
        ],
      });
    expect(added.status).toBe(200);
    expect(added.body.categories).toEqual([
      { id: 'burglar', label: 'Intrusion' },
      { id: 'cameras', label: 'Cameras' },
      { id: 'fire-alarm', label: 'Fire alarm' },
    ]);
    expect(added.body.systems).toEqual(['burglar', 'cameras', 'fire-alarm']);
    const cameras = first.body.steps[6];
    expect(cameras.cameras).toBe(true);
    expect(cameras.max).toBe(4);
    expect(first.body.steps[5].answer).toBe('yes-no');

    const again = await request(app).get('/api/build-bid-steps').set(auth());
    expect(again.body.steps).toHaveLength(7);
    expect(again.body.steps.map((step) => step._id)).toEqual(first.body.steps.map((step) => step._id));

    const created = await request(app)
      .post('/api/build-bid-steps')
      .set(auth())
      .send({
        question: 'How many keypads do you need?',
        explanation: 'One keypad by the door you use most.',
        line: 'Keypad by the main door.',
        answer: 'count',
      });
    expect(created.status).toBe(201);
    expect(created.body.question).toBe('How many keypads do you need?');
    expect(created.body.quickPickId).toBe('');

    const pick = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Door contact', sku: 'DC-1', price: 32.5, paid: 13 });
    expect(pick.status).toBe(201);

    const door = first.body.steps.find((step) => step.question === 'How many doors do you have?');
    const priced = await request(app)
      .put(`/api/build-bid-steps/${door._id}`)
      .set(auth())
      .send({ ...door, quickPickId: pick.body._id });
    expect(priced.status).toBe(200);
    expect(priced.body.quickPickId).toBe(pick.body._id);

    const motion = first.body.steps.find((step) => step.question.startsWith('How many motion'));
    const missingPick = await request(app)
      .put(`/api/build-bid-steps/${motion._id}`)
      .set(auth())
      .send({ ...motion, quickPickId: '507f1f77bcf86cd799439011' });
    expect(missingPick.status).toBe(400);

    const unpriced = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Unpriced contact', sku: 'UP-1' });
    const smoke = first.body.steps.find((step) => step.question.startsWith('How many smoke'));
    const refused = await request(app)
      .put(`/api/build-bid-steps/${smoke._id}`)
      .set(auth())
      .send({ ...smoke, quickPickId: unpriced.body._id });
    expect(refused.status).toBe(400);
    expect(refused.body.msg).toMatch(/no price/i);

    const removed = await request(app)
      .delete(`/api/build-bid-steps/${created.body._id}`)
      .set(auth());
    expect(removed.status).toBe(200);

    const listed = await request(app).get('/api/build-bid-steps').set(auth());
    expect(listed.body.steps).toHaveLength(7);
    expect(listed.body.steps.some((step) => step.question === 'How many keypads do you need?')).toBe(false);
    const pricedDoor = listed.body.steps.find((step) => step.question === 'How many doors do you have?');
    expect(pricedDoor.quickPickId).toBe(pick.body._id);

    const cleared = await request(app)
      .put(`/api/build-bid-steps/${pricedDoor._id}`)
      .set(auth())
      .send({ ...pricedDoor, quickPickId: '', quickPickIds: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.quickPickId).toBe('');
  });

  test('puts the keypad question first when a saved catalog is missing it', async () => {
    const seeded = await request(app).get('/api/build-bid-steps').set(auth());
    const keypad = seeded.body.steps.find((step) => step.question === 'How many Keypads do you want?');
    const door = seeded.body.steps.find((step) => step.question === 'How many doors do you have?');
    const removed = await request(app).delete(`/api/build-bid-steps/${keypad._id}`).set(auth());
    expect(removed.status).toBe(200);

    const restored = await request(app).get('/api/build-bid-steps').set(auth());
    expect(restored.status).toBe(200);
    expect(restored.body.steps[0].question).toBe('How many Keypads do you want?');
    expect(restored.body.steps[0].line).toBe('Keypad in the kitchen, or living room.');
    expect(restored.body.steps[0].explanation).toMatch(/master bedroom/i);
    expect(restored.body.steps.some((step) => step._id === door._id)).toBe(true);

    const again = await request(app).get('/api/build-bid-steps').set(auth());
    expect(again.body.steps.filter((step) => /keypad/i.test(step.question))).toHaveLength(1);
    expect(again.body.steps[0]._id).toBe(restored.body.steps[0]._id);
  });
});

describe('public build a bid', () => {
  test('offers priced questions and returns only the total', async () => {
    const seeded = await request(app).get('/api/build-bid-steps').set(auth());
    expect(seeded.status).toBe(200);

    const before = await request(app).get('/api/build-bid');
    expect(before.status).toBe(200);
    expect(before.body.steps).toEqual([]);

    const door = seeded.body.steps.find((step) => step.question === 'How many doors do you have?');
    const cameras = seeded.body.steps.find((step) => step.question === 'How many cameras do you need?');
    const doorPick = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Door contact', sku: 'DC-9', price: 32.5, paid: 13, laborHours: 0.5 });
    const cameraPick = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Dome camera', sku: 'CAM-9', price: 180, paid: 90 });
    expect(doorPick.status).toBe(201);
    expect(cameraPick.status).toBe(201);

    await request(app)
      .put(`/api/build-bid-steps/${door._id}`)
      .set(auth())
      .send({ ...door, quickPickId: doorPick.body._id });
    await request(app)
      .put(`/api/build-bid-steps/${cameras._id}`)
      .set(auth())
      .send({ ...cameras, quickPickId: cameraPick.body._id });

    const published = await request(app).get('/api/build-bid');
    expect(published.status).toBe(200);
    expect(published.body.steps.map((step) => step.question)).toEqual([
      'How many doors do you have?',
      'How many cameras do you need?',
    ]);
    expect(published.body.steps[1]).toEqual(expect.objectContaining({ max: 4, cameras: true }));
    const publishedJson = JSON.stringify(published.body);
    expect(publishedJson).not.toContain('32.5');
    expect(publishedJson).not.toContain('DC-9');
    expect(publishedJson).not.toContain('CAM-9');
    expect(publishedJson).not.toContain('"price"');
    expect(publishedJson).not.toContain('"line"');
    expect(publishedJson).not.toContain('quickPickId');

    const doorId = published.body.steps[0].id;
    const cameraId = published.body.steps[1].id;
    const quote = await request(app)
      .post('/api/build-bid/total')
      .send({ answers: { [doorId]: 2, [cameraId]: 1 } });
    expect(quote.status).toBe(200);
    expect(quote.body).toEqual({ total: 2 * (priceFromPaid(13) + 60) + priceFromPaid(90) });
    expect(JSON.stringify(quote.body)).not.toContain('"price"');
    expect(JSON.stringify(quote.body)).not.toContain('13');
    expect(JSON.stringify(quote.body)).not.toContain('90');

    const custom = await request(app)
      .post('/api/build-bid/total')
      .send({ answers: { [doorId]: 2, [cameraId]: 5 } });
    expect(custom.status).toBe(200);
    expect(custom.body).toEqual({
      total: 2 * (priceFromPaid(13) + 60),
      error: 'A custom bid needs to be performed.',
    });

    const bundled = await request(app)
      .put(`/api/build-bid-steps/${door._id}`)
      .set(auth())
      .send({ ...door, quickPickIds: [doorPick.body._id, cameraPick.body._id] });
    expect(bundled.status).toBe(200);
    expect(bundled.body.quickPickIds).toEqual([doorPick.body._id, cameraPick.body._id]);

    const unit = await request(app)
      .post('/api/build-bid/total')
      .send({ answers: { [doorId]: 2 } });
    expect(unit.status).toBe(200);
    expect(unit.body).toEqual({ total: 2 * (priceFromPaid(13) + 60 + priceFromPaid(90)) });
    expect(JSON.stringify(unit.body)).not.toContain('"price"');
  });

  test('a count of zero returns the package and one finish is counted per cookie', async () => {
    const seeded = await request(app).get('/api/build-bid-steps').set(auth());
    const door = seeded.body.steps.find((step) => step.question === 'How many doors do you have?');
    const doorPick = await request(app)
      .post('/api/quick-picks')
      .set(auth())
      .send({ description: 'Door contact', sku: 'DC-9', price: 32.5, paid: 13, laborHours: 0.5 });
    await request(app)
      .put(`/api/build-bid-steps/${door._id}`)
      .set(auth())
      .send({ ...door, quickPickId: doorPick.body._id });

    const none = await request(app)
      .post('/api/build-bid/offer')
      .send({ answers: { [door._id]: 0 } });
    expect(none.status).toBe(200);
    expect(none.body.lines).toEqual([]);
    expect(none.body.total).toBe(0);
    expect(none.body.license).toMatch(/2622/);
    expect(none.body.includedItems.length).toBeGreaterThan(0);
    const noneJson = JSON.stringify(none.body);
    expect(noneJson).not.toContain('"price"');
    expect(noneJson).not.toContain('DC-9');
    expect(noneJson).not.toContain('32.5');

    const kept = await request(app)
      .post('/api/build-bid/offer')
      .send({ answers: { [door._id]: 2 } });
    expect(kept.status).toBe(200);
    expect(kept.body.lines).toEqual([
      { text: 'Door contacts on the egress doors.', quantity: 2 },
    ]);
    expect(kept.body.total).toBe(2 * (priceFromPaid(13) + 60));
    expect(JSON.stringify(kept.body.lines)).not.toContain('"price"');

    const visitor = 'visitor-1234';
    const firstFinish = await request(app).post('/api/build-bid/finish').send({ visitor });
    expect(firstFinish.status).toBe(200);
    expect(firstFinish.body).toEqual({ counted: true });
    const again = await request(app).post('/api/build-bid/finish').send({ visitor });
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ counted: false });

    const hidden = await request(app).get('/api/build-bid/finishes');
    expect(hidden.status).toBe(401);
    const listed = await request(app).get('/api/build-bid/finishes').set(auth());
    expect(listed.status).toBe(200);
    expect(listed.body.total).toBe(1);
    expect(listed.body.days).toEqual([{ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), count: 1 }]);
  });
});
