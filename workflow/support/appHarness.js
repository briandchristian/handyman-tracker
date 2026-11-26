/**
 * In-memory API for workflow tests.
 * These journeys are not part of the feature unit suite.
 */

import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { assertInMemoryMongoUri } from '../../server/lib/mongoTestSafety.js';

process.env.JWT_SECRET = 'test-secret-key';
process.env.VERCEL = '1';

const originalMongoUri = process.env.MONGO_URI;
const originalMongoDatabase = process.env.MONGO_DATABASE;
const originalMongoDbName = process.env.MONGO_DB_NAME;

let mongoServer;
let app;
let authToken;

export function workflowAuth() {
  return { Authorization: `Bearer ${authToken}` };
}

export function workflowApp() {
  return app;
}

export async function startWorkflowApp() {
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
    username: 'workflowadmin',
    email: 'workflowadmin@example.com',
    password: 'hashedpassword',
    role: 'admin',
    status: 'approved',
    laborRate: 45,
  });
  authToken = jwt.sign({ id: adminId.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
  return app;
}

export async function resetWorkflowData() {
  assertInMemoryMongoUri(mongoose.connection.client?.s?.url || process.env.MONGO_URI || '');
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    if (key !== 'users') await collections[key].deleteMany({});
  }
}

export async function stopWorkflowApp() {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
  mongoServer = null;
  if (originalMongoUri) process.env.MONGO_URI = originalMongoUri;
  else delete process.env.MONGO_URI;
  if (originalMongoDatabase) process.env.MONGO_DATABASE = originalMongoDatabase;
  else delete process.env.MONGO_DATABASE;
  if (originalMongoDbName) process.env.MONGO_DB_NAME = originalMongoDbName;
  else delete process.env.MONGO_DB_NAME;
}
